#defines
precision highp float;

uniform sampler2D u_texture;
uniform sampler2D u_textureNext;
uniform sampler2D colorRampTexture;
uniform float u_fade_t;

uniform vec2 u_image_res;
uniform vec2 colorRange;
uniform bool useDisplayRange;
uniform vec2 displayRange;
uniform float opacity;

varying vec2 vUv;

#include <decodeFloat>
#include <random>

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

#if RENDER_TYPE == 1
float getValue(const vec2 uv) {
    vec2 rg = decodeValue(uv);
    return length(rg);
}
#else
// float
float getValue(const vec2 uv) {
    return decodeValue(uv);
}
#endif

void main () {
    vec2 uv = vUv;
    if(calcTexture(uv).a == 0.0) {
        discard;
    }
    float value = getValue(uv);
    float value_t = (value - colorRange.x) / (colorRange.y - colorRange.x);
    vec2 ramp_pos = vec2(clamp(value_t, 0.0005, 0.9995), 0.5);

    vec4 color = texture2D(colorRampTexture, ramp_pos);

    bool display = true;

    if (useDisplayRange) {
        display = value <= displayRange.y && value >= displayRange.x;
    }

    if (display) {
        float dither = (rand(gl_FragCoord.xy) - 0.5) / 255.0;
        vec4 finalColor = color * opacity;
        finalColor.rgb = clamp(finalColor.rgb + dither, 0.0, 1.0);
        gl_FragColor = finalColor;
    } else {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
    }
}
