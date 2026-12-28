#defines

precision highp float;

uniform sampler2D u_texture;
uniform sampler2D u_textureNext;
uniform sampler2D u_particles;

uniform float u_fade_t;
uniform vec2 u_image_res;

uniform vec4 u_bbox;      // current viewport world bbox [minX, minY, maxX, maxY]
uniform vec4 u_prev_bbox; // previous frame viewport world bbox
uniform vec4 u_data_bbox; // data texture world bbox
uniform float u_rand_seed;
uniform float u_drop_rate;
uniform float u_drop_rate_bump;
uniform float u_speed_factor;
uniform bool u_initialize;
uniform bool u_flip_y;
uniform float u_gl_scale;
uniform float u_dt;
uniform float u_reset_block;
uniform float u_blocks_count;
uniform float u_particle_shape;

varying vec2 vUv;

#include <random>

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec4 calcTexture(const vec2 puv) {
    vec4 color0 = texture2D(u_texture, puv);
    vec4 color1 = texture2D(u_textureNext, puv);
    return mix(color0, color1, u_fade_t);
}

vec2 decodeValue(const vec2 vc) {
    return calcTexture(vc).rg;
}

void main() {
    float blocks = max(u_blocks_count, 1.0);
    float blockIdx = floor(vUv.y * blocks);

    // Deterministic block reset (Windy gl-particles.js style) or initial scatter
    if (u_initialize || (u_reset_block >= 0.0 && abs(blockIdx - u_reset_block) < 0.5)) {
        vec2 seedA = vUv * 4096.0 + vec2(u_rand_seed * 73.1, 13.7);
        vec2 seedB = vUv * 4096.0 + vec2(u_rand_seed * 41.9, 59.3);
        gl_FragColor = vec4(hash12(seedA), hash12(seedB), 0.0, blockIdx);
        return;
    }

    vec4 state = texture2D(u_particles, vUv);

    // Pan/zoom wrap in normalized screen-space [0, 1] x [0, 1]
    vec2 prevWorld = mix(u_prev_bbox.xy, u_prev_bbox.zw, state.xy);
    vec2 currSpan = max(u_bbox.zw - u_bbox.xy, vec2(1e-6));
    vec2 screenPos = fract((prevWorld - u_bbox.xy) / currSpan);

    // Sample velocity at worldPos
    vec2 worldPos = mix(u_bbox.xy, u_bbox.zw, screenPos);
    vec2 dataSpan = max(u_data_bbox.zw - u_data_bbox.xy, vec2(1e-6));
    vec2 uv = (worldPos - u_data_bbox.xy) / dataSpan;
    if (u_flip_y) {
        uv.y = 1.0 - uv.y;
    }

    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || calcTexture(uv).a == 0.0) {
        // Off-data or masked area: mark invalid so draw pass skips it
        gl_FragColor = vec4(screenPos, 0.0, blockIdx);
        return;
    }

    vec2 velocity = decodeValue(uv);
    float speed = length(velocity);

    float visualSpeed = 0.0;
    if (u_particle_shape > 0.5) {
        // Waves: gentle crest propagation, calm sea (< 3.0 = 0.3m) stays hidden
        float normSpeed = speed > 0.5 ? clamp(speed / 100.0, 0.05, 1.0) : 0.0;
        visualSpeed = normSpeed * 12.0;
    } else {
        // Wind / Current: Windy gl-particles.js curve pow(speed / 30, 0.7) with calm floor 0.18
        float normSpeed = speed > 0.02 ? max(pow(speed / 30.0, 0.7), 0.18) : 0.0;
        visualSpeed = normSpeed * 22.0;
    }

    vec2 vv = speed > 0.001 ? velocity * (visualSpeed / speed) : vec2(0.0);
    vec2 v = u_flip_y ? vec2(vv.x, vv.y) : vec2(vv.x, -vv.y);

    // Advance in screen-space [0, 1] x [0, 1]
    vec2 dScreen = v * 0.000095 * u_speed_factor * u_dt;
    screenPos = fract(screenPos + dScreen);

    gl_FragColor = vec4(screenPos, 1.0, blockIdx);
}
