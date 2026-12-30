#version 440
layout(location = 0) in vec2 q;
layout(location = 1) in float al;
layout(location = 2) in float hs;
layout(location = 3) flat in int ty;
layout(location = 0) out vec4 o;
layout(std140, set = 0, binding = 0) uniform U { vec4 rv; vec4 pBox, pVel, pSz, m1, m2, c1, c2; };
#define t m1.x
#define uAsp m1.y
#define pType int(m1.z)
#define uZoom m1.w
#define uOff m2.xy
#define add m2.z
#define uFade m2.w
void main(){float d=length(q),a;vec4 c=mix(c1,c2,hs);
 if(ty==1){a=smoothstep(1.,.2,abs(q.x))*smoothstep(-1.,.6,q.y)*smoothstep(1.,.9,q.y);}
 else if(ty==4){a=smoothstep(1.,0.,abs(q.x)/(.15+.85*smoothstep(-1.,1.,q.y)))*pow(smoothstep(-1.,1.,q.y),2.)*smoothstep(1.,.94,q.y);}
 else if(ty==3){a=smoothstep(1.,.8,length(q*vec2(1.,1.5+.9*q.x)));}
 else if(ty==5){a=pow(max(1.-d,0.),1.8);}
 else if(ty==6){a=smoothstep(1.,.3,d);}
 else a=pow(max(1.-d,0.),1.5)+.6*smoothstep(.45,.2,d);
 a=min(a,1.)*al*c.a*uFade;o=vec4(c.rgb*a,a*(1.-add));
 // ouverture en cercle du nouveau fond
 o*=1.-smoothstep(rv.z-1.5,rv.z+1.5,distance(gl_FragCoord.xy,rv.xy));}
