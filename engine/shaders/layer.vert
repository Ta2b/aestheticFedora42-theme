#version 450
// Cut-out layer vertical grid (50 vertices, triangle strip) so ground slides faster than horizon.
layout(location = 0) out vec2 uv;
layout(std140, set = 0, binding = 0) uniform U {
    vec4 rv;
    vec4 uBox;
    vec4 uQuad;
    vec4 uOff;
    vec4 m1;
    vec4 m2;
    vec4 invBox;
    vec4 fxA[12];
    vec4 fxR[12];
    vec4 fxB[12];
};
#define uYr m1.xy
#define uZoom m1.z
void main() {
    int r = int(gl_VertexIndex) / 2;
    vec2 q = vec2(int(gl_VertexIndex) % 2, float(r) / 24.0);
    uv = uQuad.xy + q * uQuad.zw;
    vec2 o = mix(uOff.xy, uOff.zw, clamp((uv.y - uYr.x) / max(uYr.y - uYr.x, 1e-3), 0.0, 1.0));
    vec2 p = (uv - 0.5) * uZoom + o;
    gl_Position = vec4(p.x * 2.0, -p.y * 2.0, 0.0, 1.0);
}
