attribute vec2 reference;
attribute vec2 a_corner;

uniform vec2 resolution;
uniform vec2 u_resolution;
uniform mat4 modelViewMatrix;
uniform mat4 viewMatrix;
uniform mat4 modelMatrix;
uniform mat4 projectionMatrix;

uniform sampler2D u_particles;
uniform sampler2D u_particles_next;

uniform float u_particleSize;
uniform float u_particleShape;
uniform float u_particlesRes;

varying vec2 v_particle_pos;
varying float v_age;
varying vec2 v_corner;
varying float v_discard;

void main() {
    vec4 currState = texture2D(u_particles, reference);
    vec4 prevState = texture2D(u_particles_next, reference);

    v_particle_pos = currState.rg;
    v_age = currState.b;
    v_corner = a_corner;
    v_discard = 0.0;

    mat4 mvp = projectionMatrix * modelViewMatrix;
    vec4 currClip = mvp * vec4(currState.rg, 0.0, 1.0);
    vec4 prevClip = mvp * vec4(prevState.rg, 0.0, 1.0);

    vec2 res = max(u_resolution, vec2(1.0));
    vec2 currPx = (currClip.xy / currClip.w) * 0.5 * res;
    vec2 prevPx = (prevClip.xy / prevClip.w) * 0.5 * res;
    float segLen = length(currPx - prevPx);

    if (u_particleShape > 0.5) {
        // Wave dash capsule centered at currPos
        v_corner = vec2(a_corner.x * 2.0 - 1.0, a_corner.y);
        float halfSize = max(u_particleSize * 0.5, 2.0);
        vec2 offsetClip = (v_corner * halfSize / (0.5 * res)) * currClip.w;
        gl_Position = vec4(currClip.xy + offsetClip, currClip.z, currClip.w);
        return;
    }

    // Collapse quad if particle just respawned or jumped across wrap/viewport
    if (currState.b < prevState.b || currState.b < 0.015 || segLen > max(res.x, res.y) * 0.12) {
        v_discard = 1.0;
        gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
        return;
    }

    vec2 dir = segLen > 0.001 ? (currPx - prevPx) / segLen : vec2(1.0, 0.0);
    vec2 normal = vec2(-dir.y, dir.x);
    float halfWidth = max(u_particleSize * 0.5, 0.9);

    vec4 baseClip = mix(prevClip, currClip, a_corner.x);
    vec2 capExtend = dir * (a_corner.x > 0.5 ? 0.5 : -0.5) * halfWidth;
    vec2 screenOffset = normal * (a_corner.y * halfWidth) + capExtend;
    vec2 offsetClip = (screenOffset / (0.5 * res)) * baseClip.w;

    gl_Position = vec4(baseClip.xy + offsetClip, baseClip.z, baseClip.w);
}

