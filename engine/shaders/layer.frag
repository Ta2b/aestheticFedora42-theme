#version 450
// Single precompiled SPIR-V uber-shader with 6 Vulkan specialization constants so the driver
// dead-code-eliminates every unused branch per layer without naga or runtime GLSL compilation.
layout(constant_id = 0) const bool SPEC_CLIPPED = false;
layout(constant_id = 1) const bool SPEC_HAS_MOTION = false;
layout(constant_id = 2) const bool SPEC_HAS_FLOW = false;
layout(constant_id = 3) const int SPEC_SAMPLING = 0; // 0=normal, 1=grid, 2=ribs
layout(constant_id = 4) const bool SPEC_HAS_LIGHT = false;
layout(constant_id = 5) const bool SPEC_HAS_AROUND = false;

layout(location = 0) in vec2 uv;
layout(location = 0) out vec4 o;
layout(set = 0, binding = 1) uniform sampler2D tex;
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

#define t m1.w
#define uT m2.x
#define uFade m2.y
#define uLod m2.z
#define nfx int(m2.w)

const vec2 AS = vec2(1.0, 0.5625);
const float PX = 1.0 / 1920.0;

float h1(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return s;
}
float reg(vec4 r, vec2 p) {
    if (r.z < 0.0) {
        vec2 d = abs(p - r.xy) / vec2(-r.z, r.w);
        vec2 e = smoothstep(1.0, 0.72, d);
        return e.x * e.y;
    }
    float d = length((p - r.xy) / r.zw);
    return smoothstep(1.0, 0.35, d);
}

vec2 gx, gy;
vec4 S(vec2 p) { return textureGrad(tex, (p - uBox.xy) * invBox.xy, gx, gy); }
vec4 SC(vec2 p) {
    vec2 q = (p - uBox.xy) * invBox.xy;
    vec4 c = textureGrad(tex, q, gx, gy);
    vec2 s = step(vec2(0.0), q) * step(q, vec2(1.0));
    return c * s.x * s.y;
}
vec4 sampleImg(vec2 p) { return SPEC_CLIPPED ? SC(p) : S(p); }
float lum(vec4 c) { return dot(c.rgb / max(c.a, 1e-3), vec3(0.3, 0.55, 0.15)); }
float threshold(float x, float l) { return smoothstep(x - 0.12, x + 0.12, l); }
float around(vec2 p) { return lum(textureLod(tex, (p - uBox.xy) * invBox.xy, uLod)); }

// ---- motion effects ----
void fx_rot(vec4 a, vec4 r, vec4 b, inout vec2 p) {
    vec2 c = r.xy; vec2 q = (p - c) * AS;
    float s = sin(b.x), co = cos(b.x); mat2 M = mat2(co, s, -s, co);
    vec2 e = M * q; e.y /= b.y;
    float g = t * a.y + a.z * sin(t * 0.37); mat2 G = mat2(cos(g), sin(g), -sin(g), cos(g));
    e = G * e; e.y *= b.y; q = transpose(M) * e; p = c + q / AS;
}
void fx_sway(vec4 a, vec4 r, vec4 b, inout vec2 d) {
    float m = reg(r, uv); if (m <= 0.0) return;
    vec2 l = (uv - b.xy) * AS; float L = length(l);
    float w = pow(min(L / b.z, 1.6), 1.4) * m;
    vec2 nr = vec2(-l.y, l.x) / max(L, 1e-4); float ph = L * 22.0;
    float s = sin(t * a.z - ph) * 0.62 + sin(t * a.z * 0.57 - ph * 1.7 + 2.0) * 0.38 + (vn(vec2(t * 0.35, uv.y * 3.0)) - 0.5) * 0.7;
    d += nr / AS * s * a.y * PX * w;
}
void fx_rip(vec4 a, vec4 r, inout vec2 d) {
    float m = reg(r, uv); if (m <= 0.0) return;
    float y = uv.y * a.w;
    d.x += m * a.y * PX * (sin(y * 6.283 + t * a.z + vn(uv * vec2(9.0, 30.0)) * 4.0) + 0.6 * sin(y * 11.0 + t * a.z * 1.6 + uv.x * 9.0));
    d.y += m * a.y * PX * 0.35 * sin(uv.x * 40.0 + t * a.z * 1.2 + y * 3.0);
}
void fx_flow(vec4 a, vec4 r, inout vec2 V) {
    float m = reg(r, uv); if (m <= 0.0) return;
    float q = 0.65 + 0.7 * vn(uv * vec2(5.0, 9.0) + 3.0);
    vec2 tb = vec2(vn(uv * 6.0 + t * 0.03), vn(uv * 6.0 + 9.7 - t * 0.03)) - 0.5;
    V += m * (a.yz * q + tb * a.w);
}
void fx_rad(vec4 a, vec4 r, vec4 b, inout vec2 V) {
    float m = reg(r, uv); if (m <= 0.0) return;
    vec2 l = uv - b.xy;
    V += m * l * a.y * (0.7 + 0.6 * vn(vec2(atan(l.y * 0.5625, l.x) * 9.0, 1.0)));
}
void fx_swirl(vec4 a, vec4 r, vec4 b, inout vec2 V) {
    float m = reg(r, uv); if (m <= 0.0) return;
    vec2 l = (uv - b.xy) * AS;
    V += m * vec2(-l.y, l.x) / AS * a.y;
}
void fx_br(vec4 a, vec4 r, inout vec2 d) {
    float m = reg(r, uv); if (m <= 0.0) return;
    vec2 l = uv - vec2(r.x, r.y + r.w);
    float s = 0.5 + 0.5 * sin(t * a.z);
    d -= l * m * s * a.y * 0.001;
}
void fx_vib(vec4 a, vec4 r, inout vec2 d) {
    float m = reg(r, uv); if (m <= 0.0) return;
    float s = floor(t * a.z);
    d += m * a.y * PX * (vec2(h1(vec2(s, 1.0)), h1(vec2(s, 7.0))) - 0.5) * 2.0 / AS;
}
void fx_grass(vec4 a, vec4 r, inout vec2 d) {
    float m = reg(r, uv); if (m <= 0.0) return;
    float base = r.y + r.w;
    float w = clamp((base - uv.y) / (2.0 * r.w), 0.0, 1.0);
    float g = sin(t * a.z + uv.x * 30.0 + vn(vec2(uv.x * 60.0, 0.0)) * 2.0) * 0.6 + (vn(vec2(uv.x * 5.0 - t * 0.45, 3.0)) - 0.4) * 1.6;
    d.x -= w * a.y * PX * g * smoothstep(1.0, 0.9, abs(uv.x - r.x) / abs(r.z));
}
void fx_mv(vec4 a, vec4 r, inout vec2 d) {
    float m = reg(r, uv); if (m <= 0.0) return;
    d -= m * a.yz * PX / AS * vec2(sin(t * a.w), sin(t * a.w * 1.31 + 1.0));
}

// ---- light effects ----
void fx_glow(vec4 a, vec4 r, vec4 b, vec2 p, float l, inout float mul) {
    float m = reg(r, p); if (m <= 0.0) return;
    float gt = b.x <= 0.0 ? 1.0 : threshold(b.x, l);
    float s;
    if (a.w < 0.5) s = sin(t * a.z) * 0.5 + 0.5;
    else if (a.w < 1.5) s = vn(vec2(t * a.z, b.y)) * 0.6 + vn(vec2(t * a.z * 2.7, b.y + 5.0)) * 0.4;
    else if (a.w < 2.5) { float e = vn(vec2(t * 0.45, b.y)); s = e > 0.72 ? step(0.45, vn(vec2(t * 19.0, b.y))) : 1.0; }
    else s = step(0.5, fract(t * a.z + b.y));
    if (a.y > 0.0) mul += a.y * (s - 0.5) * 2.0 * m * gt * (a.w > 1.5 ? 0.5 : 1.0);
    else mul *= mix(1.0, mix(1.0 + a.y, 1.0, s), m * gt);
}
void fx_win(vec4 a, vec4 r, vec4 b, vec2 p, float l, float lb, float pt, inout float mul) {
    float m = reg(r, p); if (m <= 0.0) return;
    float gt = b.x <= 0.0 ? 1.0 : threshold(b.x, l);
    vec2 cl = floor(p * vec2(1.0, 0.5625) * a.z);
    float h = h1(cl + 3.0), s = vn(vec2(t * a.w * (0.4 + h), h * 91.0));
    float on = smoothstep(0.38, 0.46, s);
    mul *= mix(1.0, mix(1.0 - a.y, 1.0 + a.y * 0.35, on), m * gt * step(0.35, h) * pt * smoothstep(0.46, 0.26, lb));
}
void fx_tw(vec4 a, vec4 r, vec4 b, vec2 p, float l, float lb, float pt, inout float mul) {
    float m = reg(r, p); if (m <= 0.0) return;
    float gt = b.x <= 0.0 ? 1.0 : threshold(b.x, l);
    vec2 cl = p * vec2(1.0, 0.5625) * a.z;
    float s = sin(t * a.w + vn(cl) * 8.0) * 0.6 + sin(t * a.w * 1.73 + vn(cl + 31.0) * 7.0) * 0.4;
    mul *= 1.0 + a.y * s * m * gt * pt * smoothstep(0.38, 0.2, lb);
}
void fx_sheen(vec4 a, vec4 r, vec4 b, vec2 p, vec3 q, float l, inout vec3 add) {
    float m = reg(r, p); if (m <= 0.0) return;
    float gt = b.x <= 0.0 ? 1.0 : threshold(b.x, l);
    vec2 dr = vec2(cos(b.y), sin(b.y));
    vec2 cc = (p - r.xy) * AS;
    float L = length(vec2(r.z, r.w * 0.5625)), x = dot(cc, dr) / max(L, 1e-3);
    float ph = fract(t / a.z) * b.z - 1.4;
    float s = exp(-pow((x - ph) / a.w, 2.0));
    add += q * s * a.y * m * gt + s * a.y * 0.18 * m * gt * vec3(1.0);
}
void fx_flash(vec4 a, vec4 r, vec2 p, vec3 q, inout vec3 add) {
    float m = reg(r, p); if (m <= 0.0) return;
    float s = floor(t * a.z); float e = fract(t * a.z);
    float hit = step(1.0 - a.w, h1(vec2(s, 4.0)));
    float f = hit * (exp(-e * 9.0) + 0.7 * exp(-pow((e - 0.17) * 22.0, 2.0)));
    add += (q * 0.9 + 0.10) * f * a.y * m;
}

// ---- sampling modes ----
vec4 fx_grid(vec4 a, vec4 r, vec2 p) {
    float y0 = a.y, C = a.z, ph = fract(t * a.w), y = p.y * 100.0;
    float m = smoothstep(r.y - 0.15, r.y + 0.15, y);
    if (m <= 0.0) return sampleImg(p);
    float z = 1.0 / max(y - y0, 1.0);
    float ya = y0 + 1.0 / (z + C * ph);
    float yb = y0 + 1.0 / max(z + C * (ph - 1.0), 0.0166);
    vec2 pa = vec2(0.5 + (p.x - 0.5) * (ya - y0) / (y - y0), ya * 0.01);
    vec2 pb = vec2(0.5 + (p.x - 0.5) * (yb - y0) / (y - y0), yb * 0.01);
    vec4 ca = sampleImg(pa), cb = sampleImg(pb);
    float w = ph;
    if (yb > 100.0) w = 0.0;
    if (ya < r.y + 0.3) w = 1.0;
    vec4 g = mix(ca, cb, w);
    return m >= 1.0 ? g : mix(sampleImg(p), g, m);
}
vec4 fx_ribs(vec4 a, vec2 p) {
    float N = a.y, ix = floor(p.x * N);
    float s = (fbm(vec2(ix * 0.055 + t * 0.05, t * 0.06)) - 0.47) * a.z + sin(ix * 0.09 - t * 0.25) * a.z * 0.18;
    float s2 = (fbm(vec2(ix * 0.055 + 4.0 + t * 0.05, t * 0.06 + 8.0)) - 0.47) * a.w;
    float jx = floor(s2 * N) / N;
    vec4 c = S(vec2(1.0 - abs(1.0 - abs(p.x + jx)), 1.0 - abs(1.0 - abs(p.y + s))));
    c.rgb *= 1.0 + 0.10 * sin(ix * 0.21 + t * 0.7);
    return c;
}

void main() {
    gx = dFdx(uv) * invBox.xy;
    gy = dFdy(uv) * invBox.xy;
    vec2 p = uv, d = vec2(0.0), V = vec2(0.0);

    if (SPEC_HAS_MOTION) {
        for (int i = 0; i < nfx; i++) {
            int id = int(fxA[i].x);
            if (id == 1) fx_rot(fxA[i], fxR[i], fxB[i], p);
            else if (id == 2) fx_sway(fxA[i], fxR[i], fxB[i], d);
            else if (id == 3) fx_rip(fxA[i], fxR[i], d);
            else if (SPEC_HAS_FLOW && id == 4) fx_flow(fxA[i], fxR[i], V);
            else if (SPEC_HAS_FLOW && id == 5) fx_rad(fxA[i], fxR[i], fxB[i], V);
            else if (SPEC_HAS_FLOW && id == 6) fx_swirl(fxA[i], fxR[i], fxB[i], V);
            else if (id == 7) fx_br(fxA[i], fxR[i], d);
            else if (id == 8) fx_vib(fxA[i], fxR[i], d);
            else if (id == 9) fx_grass(fxA[i], fxR[i], d);
            else if (id == 10) fx_mv(fxA[i], fxR[i], d);
        }
        p += d;
    }

    vec4 c;
    if (SPEC_SAMPLING == 1) {
        bool hit = false;
        for (int i = 0; i < nfx; i++) {
            if (int(fxA[i].x) == 16) { c = fx_grid(fxA[i], fxR[i], p); hit = true; break; }
        }
        if (!hit) c = sampleImg(p);
    } else if (SPEC_SAMPLING == 2) {
        bool hit = false;
        for (int i = 0; i < nfx; i++) {
            if (int(fxA[i].x) == 17) { c = fx_ribs(fxA[i], p); hit = true; break; }
        }
        if (!hit) c = sampleImg(p);
    } else if (SPEC_HAS_FLOW) {
        if (dot(V, V) > 1e-9) {
            float f1 = fract(t / uT), f2 = fract(t / uT + 0.5);
            c = mix(sampleImg(p - V * (f1 - 0.5)), sampleImg(p - V * (f2 - 0.5)), smoothstep(0.0, 1.0, abs(1.0 - 2.0 * f1)));
        } else {
            c = sampleImg(p);
        }
    } else {
        c = sampleImg(p);
    }

    if (SPEC_HAS_LIGHT) {
        vec3 q = c.rgb / max(c.a, 1e-3), add = vec3(0.0);
        float l = lum(c), mul = 1.0;
        float lb = 0.0, pt = 0.0;
        if (SPEC_HAS_AROUND) {
            lb = around(p);
            pt = smoothstep(0.05, 0.16, l - lb);
        }
        for (int i = 0; i < nfx; i++) {
            int id = int(fxA[i].x);
            if (id == 11) fx_glow(fxA[i], fxR[i], fxB[i], p, l, mul);
            else if (SPEC_HAS_AROUND && id == 12) fx_win(fxA[i], fxR[i], fxB[i], p, l, lb, pt, mul);
            else if (SPEC_HAS_AROUND && id == 13) fx_tw(fxA[i], fxR[i], fxB[i], p, l, lb, pt, mul);
            else if (id == 14) fx_sheen(fxA[i], fxR[i], fxB[i], p, q, l, add);
            else if (id == 15) fx_flash(fxA[i], fxR[i], p, q, add);
        }
        c.rgb = clamp(q * mul + add, 0.0, 1.0) * c.a;
    }

    o = c * uFade * (1.0 - smoothstep(rv.z - 1.5, rv.z + 1.5, distance(gl_FragCoord.xy, rv.xy)));
}
