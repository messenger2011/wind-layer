precision highp float;

uniform sampler2D u_screen;
uniform float u_opacity;
uniform float u_fade;
uniform float u_is_blit;

varying vec2 vUv;

void main() {
    vec4 color = texture2D(u_screen, vUv);
    if (u_is_blit > 0.5) {
        // Windy gl-particles.js blit noise-floor subtraction to eliminate ghosting
        float a = max(color.a * u_opacity - 0.05, 0.0);
        gl_FragColor = a <= 0.0 ? vec4(0.0) : vec4(color.rgb, a);
    } else {
        float a = color.a * u_opacity * u_fade;
        gl_FragColor = a <= 0.004 ? vec4(0.0) : vec4(color.rgb, a);
    }
}
