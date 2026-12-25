#defines
precision highp float;

varying vec2 vUv;
uniform sampler2D u_image0;
uniform sampler2D u_image1;
uniform vec2 u_tex_size;
uniform bool u_use_bicubic;

#include <decodeFloat>

vec4 cubic(float v) {
    vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
    vec4 s = n * n * n;
    float x = s.x;
    float y = s.y - 4.0 * s.x;
    float z = s.z - 4.0 * s.y + 6.0 * s.x;
    float w = 6.0 - x - y - z;
    return vec4(x, y, z, w) * (1.0 / 6.0);
}

vec4 sampleData(sampler2D tex, vec2 uv) {
    if (!u_use_bicubic || u_tex_size.x <= 0.0 || u_tex_size.y <= 0.0) {
        return texture2D(tex, uv);
    }
    vec2 invTexSize = 1.0 / u_tex_size;
    // Align texel centers for 257x257 1px-overlapped tiles to avoid seams
    vec2 texCoords = uv * (u_tex_size - 1.0);
    vec2 fxy = fract(texCoords);
    texCoords -= fxy;

    vec4 xcubic = cubic(fxy.x);
    vec4 ycubic = cubic(fxy.y);

    vec4 c = texCoords.xxyy + vec2(-0.5, 1.5).xyxy;
    vec4 s = vec4(xcubic.xz + xcubic.yw, ycubic.xz + ycubic.yw);
    vec4 offset = c + vec4(xcubic.yw, ycubic.yw) / s;
    offset *= invTexSize.xxyy;

    vec2 minUV = 0.5 * invTexSize;
    vec2 maxUV = 1.0 - minUV;

    vec4 sample0 = texture2D(tex, clamp(offset.xz, minUV, maxUV));
    vec4 sample1 = texture2D(tex, clamp(offset.yz, minUV, maxUV));
    vec4 sample2 = texture2D(tex, clamp(offset.xw, minUV, maxUV));
    vec4 sample3 = texture2D(tex, clamp(offset.yw, minUV, maxUV));

    float sx = s.x / (s.x + s.y);
    float sy = s.z / (s.z + s.w);

    return mix(mix(sample3, sample2, sx), mix(sample1, sample0, sx), sy);
}

#if RENDER_TYPE == 1
uniform vec4 dataRange;

vec4 getColor(const vec2 uv) {
    vec2 rg = sampleData(u_image0, uv).rg;
    vec2 data = rg * (dataRange.yw - dataRange.xz) + dataRange.xz;
    return vec4(data.xy, 0.0, 1.0);
}

#elif RENDER_TYPE == 0
uniform vec2 dataRange;

vec4 getColor(const vec2 uv) {
    float r = sampleData(u_image0, uv).r;
    float rf = r * (dataRange.y - dataRange.x) + dataRange.x;
    return vec4(rf, 0.0, 0.0, 1.0);
}
#elif RENDER_TYPE == 2
vec4 getColor(const vec2 uv) {
    vec4 rgba = texture2D(u_image0, uv).rgba;
    float r = decode_float(rgba, LITTLE_ENDIAN);
    return vec4(r, 0.0, 0.0, 1.0);
}
#else
vec4 getColor(const vec2 uv) {
    return sampleData(u_image0, uv).rgba;
}
#endif

void main() {
    gl_FragColor = getColor(vUv);
}
