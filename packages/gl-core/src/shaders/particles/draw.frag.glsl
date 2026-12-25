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

    // Smooth birth and fade-out envelope
    float lifeAlpha = smoothstep(0.0, 0.18, v_age) * smoothstep(1.0, 0.72, v_age);

    if (u_particleShape > 0.5) {
        // --- Windy-style dash: thin capsule oriented along wave direction ---
        vec2 pc = v_corner * 0.5;

        // Rotate to wave direction
        float angle = atan(velocity.y, velocity.x);
        float cosA = cos(angle);
        float sinA = sin(angle);
        float lx =  cosA * pc.x + sinA * pc.y;  // along wave
        float ly = -sinA * pc.x + cosA * pc.y;  // perpendicular

        // Capsule: segment from (-halfLen,0) to (halfLen,0) with given radius
        float halfLen = 0.35;
        float radius  = 0.10;

        float cx = clamp(lx, -halfLen, halfLen);
        float dist = length(vec2(lx - cx, ly));

        if (dist > radius) {
            discard;
        }

        // Fade alpha at both ends
        float t = abs(lx) / (halfLen + radius);
        float capAlpha = 1.0 - smoothstep(0.70, 1.0, t);
        float alpha = color.a * capAlpha * lifeAlpha;
        gl_FragColor = vec4(color.rgb, alpha);
    } else {
        // --- Soft Gaussian-like feather streamline (matching Windy soft glow) ---
        float edgeAlpha = 1.0 - smoothstep(0.15, 1.0, abs(v_corner.y));
        // Hide truly calm areas (< 0.8 m/s), ramp smoothly into strong wind
        float speedAlpha = smoothstep(0.8, 10.0, value);
        float alpha = color.a * edgeAlpha * lifeAlpha * speedAlpha;
        gl_FragColor = vec4(color.rgb, alpha);
    }
}
