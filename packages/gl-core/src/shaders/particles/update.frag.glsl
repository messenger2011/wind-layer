#defines

precision highp float;

uniform sampler2D u_texture;
uniform sampler2D u_textureNext;

uniform sampler2D u_particles;

uniform float u_fade_t;
uniform vec2 u_image_res;

uniform vec4 u_bbox; // 当前地图范围
uniform vec4 u_data_bbox; // 数据范围
uniform float u_rand_seed;
uniform float u_drop_rate;
uniform float u_drop_rate_bump;
uniform float u_speed_factor;
uniform bool u_initialize;
uniform bool u_flip_y;
uniform float u_gl_scale;
uniform float u_dt;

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
    vec4 rgba = calcTexture(vc);
    return rgba.rg;
}

// 根据随机的位置计算在地图视图范围内的位置，我们要根据这些位置从数据纹理取值
vec2 randomPosToGlobePos(vec2 pos) {
    vec2 min_bbox = u_bbox.xy;
    vec2 max_bbox = u_bbox.zw;
    return mix(min_bbox, max_bbox, pos);
}

bool containsXY(vec2 pos, vec4 bbox) {
    float x = pos.x;
    return (
    bbox.x <= x && x <= bbox.z &&
    bbox.y <= pos.y && pos.y <= bbox.w
    );
}

vec4 updateState(vec4 state) {
    vec2 pos = state.xy;
    float age = state.z;
    float lifeRate = state.w > 0.1 ? state.w : 1.0;

    // 1. xy 必定在 bbox 内
    vec2 uv = (pos.xy - u_data_bbox.xy) / (u_data_bbox.zw - u_data_bbox.xy); // 0-1

    if (u_flip_y) {
        uv = vec2(uv.x, 1.0 - uv.y);
    }

    vec2 velocity = decodeValue(uv);

    float speed = length(velocity);

    // Minimum visual speed: ensures calm-area particles glide gently to form a directional trail.
    // TRUE zero-wind (speed < 0.001) is kept at zero to avoid phantom motion.
    const float MIN_VISUAL_SPEED = 0.0;
    float visualSpeed = speed > 0.001 ? max(speed, MIN_VISUAL_SPEED) : 0.0;
    vec2 vv = speed > 0.001 ? velocity * (visualSpeed / speed) : velocity;

    vec2 v = vec2(vv.x, -vv.y);

    if (u_flip_y) {
        v = vec2(vv.x, vv.y);
    }

    // Zoom-invariant viewport-relative displacement normalized to 60fps via u_dt
    float bboxSpan = max(u_bbox.z - u_bbox.x, 1e-6);
    vec2 offset = v * 0.000095 * u_speed_factor * u_dt * bboxSpan;

    pos = pos + offset;

    // Advance particle age (~80-140 frames at 60fps, slightly shorter in strong wind)
    float ageStep = (0.009 + u_drop_rate + speed * u_drop_rate_bump * 0.15) * lifeRate * u_dt;
    age += ageStep;

    if (age >= 1.0 || !containsXY(pos.xy, u_data_bbox) || !containsXY(pos.xy, u_bbox) || calcTexture(uv).a == 0.0) {
        vec2 seedA = vUv * 4096.0 + vec2(u_rand_seed * 97.1, u_rand_seed * 53.7);
        vec2 seedB = vUv * 4096.0 + vec2(u_rand_seed * 31.3, u_rand_seed * 89.9);
        vec2 seedC = vUv * 4096.0 + vec2(u_rand_seed * 17.3, 11.7);
        pos = randomPosToGlobePos(vec2(hash12(seedA), hash12(seedB)));
        age = 0.0;
        lifeRate = 0.7 + 0.6 * hash12(seedC);
    }

    return vec4(pos.xy, age, lifeRate);
}

void main() {
    vec4 state = texture2D(u_particles, vUv);

    if (u_initialize) {
        vec2 seedA = vUv * 4096.0 + vec2(u_rand_seed * 73.1, 13.7);
        vec2 seedB = vUv * 4096.0 + vec2(u_rand_seed * 41.9, 59.3);
        vec2 seedC = vUv * 1024.0 + vec2(u_rand_seed * 19.7, 37.1);
        vec2 seedD = vUv * 2048.0 + vec2(u_rand_seed * 29.3, 71.9);
        state = vec4(
            randomPosToGlobePos(vec2(hash12(seedA), hash12(seedB))),
            hash12(seedC),
            0.7 + 0.6 * hash12(seedD)
        );
        for (int i = 0; i < 5; i++) {
            state = updateState(state);
        }
    } else {
        state = updateState(state);
    }

    gl_FragColor = state;
}
