#version 450
layout(location = 0) in vec2 q;
layout(location = 1) in float al;
layout(location = 2) in float hs;
layout(location = 3) flat in int ty;
layout(location = 0) out vec4 o;
layout(std140, set = 0, binding = 0) uniform U { vec4 rv; vec4 pBox, pVel, pSz, m1, m2, c1, c2; };
#define add m2.z
#define uFade m2.w
void main() {
    float d = length(q), a;
    vec4 c = mix(c1, c2, hs);
    if (ty == 1) a = smoothstep(1.0, 0.2, abs(q.x)) * smoothstep(-1.0, 0.6, q.y) * smoothstep(1.0, 0.9, q.y);
    else if (ty == 4) a = smoothstep(1.0, 0.0, abs(q.x) / (0.15 + 0.85 * smoothstep(-1.0, 1.0, q.y))) * pow(smoothstep(-1.0, 1.0, q.y), 2.0) * smoothstep(1.0, 0.94, q.y);
    else if (ty == 3) a = smoothstep(1.0, 0.8, length(q * vec2(1.0, 1.5 + 0.9 * q.x)));
    else if (ty == 5) a = pow(max(1.0 - d, 0.0), 1.8);
    else if (ty == 6) a = smoothstep(1.0, 0.3, d);
    else a = pow(max(1.0 - d, 0.0), 1.5) + 0.6 * smoothstep(0.45, 0.2, d);
    a = min(a, 1.0) * al * c.a * uFade;
    o = vec4(c.rgb * a, a * (1.0 - add));
    o *= 1.0 - smoothstep(rv.z - 1.5, rv.z + 1.5, distance(gl_FragCoord.xy, rv.xy));
}
