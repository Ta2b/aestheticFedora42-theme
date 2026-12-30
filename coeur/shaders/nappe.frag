#version 440
layout(location = 0) in vec2 uv;
layout(location = 0) out vec4 o;
layout(std140, set = 0, binding = 0) uniform U { vec4 rv; vec4 m1, m2, c1, a, b; };
#define uOff m1.xy
#define uZoom m1.z
#define t m1.w
#define uFade m2.x
#define add m2.y
#define kd int(m2.z)
float h1(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+17.1;a*=.5;}return s;}
void main(){float m;if(kd==0){float n=fbm(vec2(uv.x*a.z-t*b.x,uv.y*a.z*1.7+t*b.x*.3)),n2=fbm(vec2(uv.x*a.z*2.1+t*b.x*.6,uv.y*a.z*3.));m=smoothstep(.32,.82,n*.65+n2*.4)*smoothstep(a.x,a.x+a.w,uv.y)*smoothstep(a.y,a.y-a.w,uv.y);}
 else{vec2 l=(uv-a.xy)*vec2(1.,.5625);float r=length(l);vec2 g=l/max(r,1e-4)*b.x*.5;m=pow(vn(g*1.3+t*b.y+40.)*.6+vn(g*2.9-t*b.y*1.4+90.)*.4,2.2)*smoothstep(a.w,0.,r)*smoothstep(a.z*.85,a.z*1.15,r);}
 m*=c1.a*uFade;m+=(h1(gl_FragCoord.xy)-.5)/255.;m=max(m,0.);o=vec4(c1.rgb*m,m*(1.-add));
 // ouverture en cercle du nouveau fond
 o*=1.-smoothstep(rv.z-1.5,rv.z+1.5,distance(gl_FragCoord.xy,rv.xy));}
