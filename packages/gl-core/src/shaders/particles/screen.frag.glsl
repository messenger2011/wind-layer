precision highp float;

uniform sampler2D u_screen;
uniform float u_opacity;
uniform float u_fade;

varying vec2 vUv;

void main() {
    vec4 color = texture2D(u_screen, vUv);
    float a = floor(255.0 * color.a * u_opacity * u_fade) / 255.0;
    if (a <= 0.0) {
        gl_FragColor = vec4(0.0);
    } else {
        gl_FragColor = vec4(color.rgb, a);
    }
}
