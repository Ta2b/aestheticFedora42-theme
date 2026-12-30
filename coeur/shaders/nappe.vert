#version 440
// brume et rayons, plein écran
layout(location = 0) out vec2 uv;
layout(std140, set = 0, binding = 0) uniform U { vec4 rv; vec4 m1, m2, c1, a, b; };
#define uOff m1.xy
#define uZoom m1.z
#define t m1.w
#define uFade m2.x
#define add m2.y
#define kd int(m2.z)
void main(){vec2 c=vec2(int(gl_VertexIndex)%2,int(gl_VertexIndex)/2);uv=(c-.5-uOff)/uZoom+.5;gl_Position=vec4(c.x*2.-1.,1.-c.y*2.,0,1);}
