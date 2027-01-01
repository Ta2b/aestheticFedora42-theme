#version 450
// particles: position computed from time, no state on the CPU side
layout(location = 0) out vec2 q;
layout(location = 1) out float al;
layout(location = 2) out float hs;
layout(location = 3) flat out int ty;
layout(std140, set = 0, binding = 0) uniform U { vec4 rv; vec4 pBox, pVel, pSz, m1, m2, c1, c2; };
#define t m1.x
#define uAsp m1.y
#define pType int(m1.z)
#define uZoom m1.w
#define uOff m2.xy
float h(float n) { return fract(sin(n * 127.1 + pSz.w * 3.7) * 43758.5453); }
void main() {
    float id = float(int(gl_InstanceIndex));
    vec2 c = vec2(int(gl_VertexIndex) % 2, int(gl_VertexIndex) / 2) * 2.0 - 1.0;
    q = c; ty = pType; hs = h(id + 0.5);
    float r1 = h(id + 1.0), r2 = h(id + 2.3), r3 = h(id + 5.1), r4 = h(id + 8.7);
    float sz = mix(pSz.x, pSz.y, r3 * r3);
    vec2 s = vec2(sz, sz * uAsp);
    vec2 p; al = 1.0; float ang = 0.0;
    if (pType == 0) {
        float sp = 0.7 + 0.6 * r4;
        p = vec2(fract(r1 + t * pVel.x * sp / max(pBox.z, 0.01)), fract(r2 + t * pVel.y * sp / max(pBox.w, 0.01)));
        p = pBox.xy + p * pBox.zw;
        p += vec2(sin(t * (0.3 + r4) + r1 * 40.0), cos(t * (0.25 + r3) + r2 * 40.0)) * pVel.z;
        al = 0.35 + 0.65 * (0.5 + 0.5 * sin(t * (0.6 + r4 * 1.6) + r1 * 50.0));
        vec2 e = (p - pBox.xy) / pBox.zw;
        al *= smoothstep(0.0, 0.08, e.x) * smoothstep(1.0, 0.92, e.x) * smoothstep(0.0, 0.08, e.y) * smoothstep(1.0, 0.92, e.y);
    } else if (pType == 1) {
        float sp = 0.75 + 0.5 * r4;
        float k = fract(r2 + t * pVel.y * sp / 1.3);
        float cy = floor(r2 + t * pVel.y * sp / 1.3);
        p = vec2(h(id + cy * 3.1) * 1.5 - 0.25 + k * 1.3 * pVel.x / pVel.y, k * 1.3 - 0.15);
        p = pBox.xy + p * pBox.zw;
        ang = atan(pVel.x, pVel.y * 0.5625);
        s = vec2(pSz.x, pSz.y * (0.6 + 0.8 * r3) * uAsp);
    } else if (pType == 2) {
        float sp = 0.6 + 0.8 * r4;
        float k = t * sp / pVel.w + r2; float cy = floor(k); k = fract(k);
        p = pBox.xy + vec2(h(id + cy * 1.7), h(id * 1.3 + cy * 2.9)) * pBox.zw;
        p += pVel.xy * k * pVel.w + vec2(sin(k * 9.0 + r1 * 30.0) * pVel.z * k, 0.0);
        al = smoothstep(0.0, 0.12, k) * pow(1.0 - k, 1.3);
        s *= 1.0 - 0.5 * k;
    } else if (pType == 3) {
        float sp = 0.6 + 0.8 * r4;
        float k = t * sp / pVel.w + r2; float cy = floor(k); k = fract(k);
        p = pBox.xy + vec2(h(id + cy * 1.7), h(id * 1.3 + cy * 2.9)) * pBox.zw;
        p += pVel.xy * k * pVel.w + vec2(sin(t * 0.9 + r1 * 30.0) * pVel.z, cos(t * 0.7 + r2 * 30.0) * pVel.z * 1.5);
        al = smoothstep(0.0, 0.1, k) * smoothstep(1.0, 0.8, k);
        ang = t * (r3 - 0.5) * 3.0 + r1 * 6.3;
        s *= vec2(1.0, 0.35 + 0.65 * abs(sin(t * (1.0 + r4) + r2 * 9.0)));
    } else if (pType == 4) {
        float T = pVel.w * (0.7 + 0.6 * r4);
        float k = t / T + r2; float cy = floor(k); k = fract(k) * T / pVel.z;
        p = pBox.xy + vec2(h(id + cy * 1.7), h(id * 1.3 + cy * 2.9)) * pBox.zw;
        p += pVel.xy * k;
        al = k < 1.0 ? sin(k * 3.1416) : 0.0;
        ang = atan(pVel.x, pVel.y * 0.5625);
        s = vec2(pSz.x, pSz.y * (0.6 + 0.6 * r3) * uAsp);
    } else if (pType == 5) {
        float k = t / pVel.w + id / max(pSz.z, 1.0); k = fract(k);
        p = pBox.xy + pVel.xy * k * pVel.w + vec2(sin(k * 5.0 + t * 0.4 + r1 * 2.0) * pVel.z * k, 0.0) + (vec2(r1, r2) - 0.5) * pBox.zw;
        al = smoothstep(0.0, 0.15, k) * pow(1.0 - k, 1.6);
        s *= 0.35 + 1.6 * k;
    } else {
        float sp = 0.75 + 0.5 * r4;
        float k = fract(r2 + t * sp / pVel.w);
        p = pBox.xy + pVel.xy * k + vec2(0.0, (r1 - 0.5) * pVel.z);
        al = smoothstep(0.0, 0.06, k) * smoothstep(1.0, 0.94, k);
    }
    mat2 M = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
    vec2 k2 = c * vec2(s.x, s.y / uAsp);
    k2 = M * k2;
    vec2 P = (p - 0.5) * uZoom + uOff + k2 * vec2(1.0, uAsp);
    gl_Position = vec4(P.x * 2.0, -P.y * 2.0, 0.0, 1.0);
}
