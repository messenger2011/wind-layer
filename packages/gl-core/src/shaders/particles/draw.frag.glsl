#defines

precision highp float;

uniform sampler2D u_texture;
uniform sampler2D u_textureNext;
uniform vec2 u_colorRange;
uniform sampler2D u_colorRamp;

uniform vec4 u_bbox;
uniform vec4 u_data_bbox;
uniform float u_fade_t;
uniform vec2 u_image_res;

// 0 = streamline segment (wind/current), 1 = wave squiggle
uniform float u_particleShape;

varying vec2 v_particle_pos;
varying float v_age;
varying vec2 v_corner;
varying float v_discard;

vec4 calcTexture(const vec2 puv) {
    vec4 color0 = texture2D(u_texture, puv);
    vec4 color1 = texture2D(u_textureNext, puv);

    return mix(color0, color1, u_fade_t);
}

#if RENDER_TYPE == 1
// rg
vec2 decodeValue(const vec2 vc) {
    vec4 rgba = calcTexture(vc);
    return rgba.rg;
}
#else
float decodeValue(const vec2 vc) {
    return calcTexture(vc).r;
}
#endif

bool containsXY(vec2 pos, vec4 bbox) {
    float x = pos.x;
    return (
    bbox.x < x && x < bbox.z &&
    bbox.y < pos.y && pos.y < bbox.w
    );
}

void main() {
    if (v_discard > 0.5) {
        discard;
    }

    vec2 pos = v_particle_pos;

    if (!containsXY(pos.xy, u_data_bbox) || !containsXY(pos.xy, u_bbox)) {
        discard;
    }

    vec2 uv = (pos.xy - u_data_bbox.xy) / (u_data_bbox.zw - u_data_bbox.xy);

    if (calcTexture(uv).a == 0.0) {
        discard;
    }

    vec2 velocity = decodeValue(uv);

    float value = length(velocity);

    float value_t = (value - u_colorRange.x) / (u_colorRange.y - u_colorRange.x);
    vec2 ramp_pos = vec2(clamp(value_t, 0.0005, 0.9995), 0.5);

    vec4 color = texture2D(u_colorRamp, ramp_pos);

    // Windy gl-particles.js deterministic alphaLUT envelope
    float lifeAlpha = 1.0;
    if (u_particleShape > 0.5) {
        if (v_age < 0.70) {
            lifeAlpha = pow(v_age / 0.70, 1.2);
        } else {
            lifeAlpha = pow(max(1.0 - v_age, 0.0) / 0.30, 1.4);
        }
    } else {
        if (v_age < 0.20) {
            lifeAlpha = pow(v_age / 0.20, 0.9);
        } else if (v_age >= 0.70) {
            lifeAlpha = pow(max(1.0 - v_age, 0.0) / 0.30, 0.8);
        }
    }

    if (u_particleShape > 0.5) {
        // --- Windy-style wave crest: soft bar PERPENDICULAR to wave travel direction ---
        if (value < 3.0) {
            discard;
        }
        vec2 pc = v_corner * 0.5; // [-0.5, 0.5]

        // Rotate local frame so `along` points in wave travel direction and `perp` along the crest
        float angle = atan(velocity.y, velocity.x);
        float cosA = cos(angle);
        float sinA = sin(angle);
        float along =  cosA * pc.x + sinA * pc.y;
        float perp  = -sinA * pc.x + cosA * pc.y;

        // Slight forward bow along crest (parabolic arc)
        float curvedAlong = along - 0.25 * perp * perp;

        float halfCrestLen = 0.34;
        float halfThick    = 0.10;

        float cPerp = clamp(perp, -halfCrestLen, halfCrestLen);
        float dist = length(vec2(perp - cPerp, curvedAlong));
        if (dist > halfThick) {
            discard;
        }

        // Soft Gaussian-like cross-section + tapered crest ends
        float crossAlpha = 1.0 - smoothstep(0.02, halfThick, dist);
        float endT = abs(perp) / (halfCrestLen + halfThick);
        float endAlpha = 1.0 - smoothstep(0.55, 1.0, endT);
        // Smooth visibility ramp with wave height (0.3m -> 1.5m)
        float heightAlpha = smoothstep(3.0, 15.0, value);
        float alpha = color.a * crossAlpha * endAlpha * lifeAlpha * heightAlpha;
        gl_FragColor = vec4(color.rgb, alpha);
    } else {
        // --- Soft Gaussian-like feather streamline (matching Windy soft glow) ---
        float edgeAlpha = 1.0 - smoothstep(0.28, 1.0, abs(v_corner.y));
        // Keep calm/light-wind areas softly visible (short, slow comets like Windy), brighten smoothly into strong wind
        float speedAlpha = mix(0.35, 1.0, smoothstep(0.5, 12.0, value)) * smoothstep(0.02, 0.15, value);
        float alpha = color.a * edgeAlpha * lifeAlpha * speedAlpha;
        gl_FragColor = vec4(color.rgb, alpha);
    }
}
