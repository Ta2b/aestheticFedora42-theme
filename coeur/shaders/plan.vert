#version 440
// plan découpé : quadrillage vertical pour que le sol glisse plus que l'horizon
layout(location = 0) out vec2 uv;
layout(std140, set = 0, binding = 0) uniform U { vec4 rv; vec4 uBox, uQuad, uOff, m1, m2; };
#define uYr m1.xy
#define uZoom m1.z
#define t m1.w
#define uT m2.x
#define uFade m2.y
#define uLod m2.z
void main(){int r=int(gl_VertexIndex)/2;vec2 q=vec2(int(gl_VertexIndex)%2,float(r)/24.);uv=uQuad.xy+q*uQuad.zw;
 vec2 o=mix(uOff.xy,uOff.zw,clamp((uv.y-uYr.x)/max(uYr.y-uYr.x,1e-3),0.,1.));
 vec2 p=(uv-.5)*uZoom+o;gl_Position=vec4(p.x*2.,-p.y*2.,0,1);}
