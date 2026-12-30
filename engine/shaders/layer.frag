#version 440
// Effects toolbox for one cut-out layer. `scene.rs` appends the main() of each layer, with only its own effects
// and their values as constants: the graphics card has no loop or test left to run for nothing.
layout(location = 0) in vec2 uv;
layout(location = 0) out vec4 o;
layout(set = 0, binding = 1) uniform texture2D tx;
layout(set = 0, binding = 2) uniform sampler smp;
#define tex sampler2D(tx, smp)
layout(std140, set = 0, binding = 0) uniform U { vec4 rv; vec4 uBox, uQuad, uOff, m1, m2; };
#define t m1.w
#define uT m2.x
#define uFade m2.y
#define uLod m2.z
const vec2 AS=vec2(1.,.5625);const float PX=1./1920.;
float h1(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+17.1;a*=.5;}return s;}
float reg(vec4 r,vec2 p){if(r.z<0.){vec2 d=abs(p-r.xy)/vec2(-r.z,r.w);vec2 e=smoothstep(1.,.72,d);return e.x*e.y;}
 float d=length((p-r.xy)/r.zw);return smoothstep(1.,.35,d);}
vec2 gx,gy;
vec4 S(vec2 p){return textureGrad(tex,(p-uBox.xy)/uBox.zw,gx,gy);}
// same thing, empty outside the frame
vec4 SC(vec2 p){vec2 q=(p-uBox.xy)/uBox.zw;vec4 c=textureGrad(tex,q,gx,gy);vec2 s=step(vec2(0),q)*step(q,vec2(1));return c*s.x*s.y;}
float lum(vec4 c){return dot(c.rgb/max(c.a,1e-3),vec3(.3,.55,.15));}
float threshold(float x,float l){return smoothstep(x-.12,x+.12,l);}
// local contrast: keeps only small dots brighter than their surroundings
float around(vec2 p){return lum(textureLod(tex,(p-uBox.xy)/uBox.zw,uLod));}

// ---- effects that move the image: a = settings, r = area, b = extras ----
void rot(vec4 a,vec4 r,vec4 b,inout vec2 p){vec2 c=r.xy;vec2 q=(p-c)*AS;float s=sin(b.x),co=cos(b.x);mat2 M=mat2(co,s,-s,co);vec2 e=M*q;e.y/=b.y;float g=t*a.y+a.z*sin(t*.37);mat2 G=mat2(cos(g),sin(g),-sin(g),cos(g));e=G*e;e.y*=b.y;q=transpose(M)*e;p=c+q/AS;}
void sway(vec4 a,vec4 r,vec4 b,inout vec2 d){float m=reg(r,uv);if(m<=0.)return;vec2 l=(uv-b.xy)*AS;float L=length(l);float w=pow(min(L/b.z,1.6),1.4)*m;vec2 nr=vec2(-l.y,l.x)/max(L,1e-4);float ph=L*22.;
 float s=sin(t*a.z-ph)*.62+sin(t*a.z*.57-ph*1.7+2.)*.38+(vn(vec2(t*.35,uv.y*3.))-.5)*.7;d+=nr/AS*s*a.y*PX*w;}
void rip(vec4 a,vec4 r,vec4 b,inout vec2 d){float m=reg(r,uv);if(m<=0.)return;float y=uv.y*a.w;d.x+=m*a.y*PX*(sin(y*6.283+t*a.z+vn(uv*vec2(9.,30.))*4.)+.6*sin(y*11.+t*a.z*1.6+uv.x*9.));d.y+=m*a.y*PX*.35*sin(uv.x*40.+t*a.z*1.2+y*3.);}
void flow(vec4 a,vec4 r,vec4 b,inout vec2 V){float m=reg(r,uv);if(m<=0.)return;float q=.65+.7*vn(uv*vec2(5.,9.)+3.);vec2 tb=vec2(vn(uv*6.+t*.03),vn(uv*6.+9.7-t*.03))-.5;V+=m*(a.yz*q+tb*a.w);}
void rad(vec4 a,vec4 r,vec4 b,inout vec2 V){float m=reg(r,uv);if(m<=0.)return;vec2 l=(uv-b.xy);V+=m*l*a.y*(.7+.6*vn(vec2(atan(l.y*.5625,l.x)*9.,1.)));}
void swirl(vec4 a,vec4 r,vec4 b,inout vec2 V){float m=reg(r,uv);if(m<=0.)return;vec2 l=(uv-b.xy)*AS;V+=m*vec2(-l.y,l.x)/AS*a.y;}
void br(vec4 a,vec4 r,vec4 b,inout vec2 d){float m=reg(r,uv);if(m<=0.)return;vec2 l=uv-vec2(r.x,r.y+r.w);float s=.5+.5*sin(t*a.z);d-=l*m*s*a.y*.001;}
void vib(vec4 a,vec4 r,vec4 b,inout vec2 d){float m=reg(r,uv);if(m<=0.)return;float s=floor(t*a.z);d+=m*a.y*PX*(vec2(h1(vec2(s,1.)),h1(vec2(s,7.)))-.5)*2./AS;}
void grass(vec4 a,vec4 r,vec4 b,inout vec2 d){float m=reg(r,uv);if(m<=0.)return;float base=r.y+r.w;float w=clamp((base-uv.y)/(2.*r.w),0.,1.);float g=sin(t*a.z+uv.x*30.+vn(vec2(uv.x*60.,0.))*2.)*.6+(vn(vec2(uv.x*5.-t*.45,3.))-.4)*1.6;d.x-=w*a.y*PX*g*smoothstep(1.,.9,abs(uv.x-r.x)/abs(r.z));}
void mv(vec4 a,vec4 r,vec4 b,inout vec2 d){float m=reg(r,uv);if(m<=0.)return;d-=m*a.yz*PX/AS*vec2(sin(t*a.w),sin(t*a.w*1.31+1.));}

// ---- effects that change the light: q = color, l = lightness, lb = lightness around, pt = small bright dot ----
void glow(vec4 a,vec4 r,vec4 b,vec2 p,float l,inout float mul){float m=reg(r,p);if(m<=0.)return;float gt=b.x<=0.?1.:threshold(b.x,l);float s;if(a.w<.5)s=sin(t*a.z)*.5+.5;else if(a.w<1.5)s=vn(vec2(t*a.z,b.y))*.6+vn(vec2(t*a.z*2.7,b.y+5.))*.4;else if(a.w<2.5){float e=vn(vec2(t*.45,b.y));s=e>.72?step(.45,vn(vec2(t*19.,b.y))):1.;}else s=step(.5,fract(t*a.z+b.y));
 if(a.y>0.)mul+=a.y*(s-.5)*2.*m*gt*(a.w>1.5?.5:1.);else{mul*=mix(1.,mix(1.+a.y,1.,s),m*gt);}}
void win(vec4 a,vec4 r,vec4 b,vec2 p,float l,float lb,float pt,inout float mul){float m=reg(r,p);if(m<=0.)return;float gt=b.x<=0.?1.:threshold(b.x,l);vec2 cl=floor(p*vec2(1.,.5625)*a.z);float h=h1(cl+3.),s=vn(vec2(t*a.w*(.4+h),h*91.));float on=smoothstep(.38,.46,s);mul*=mix(1.,mix(1.-a.y,1.+a.y*.35,on),m*gt*step(.35,h)*pt*smoothstep(.46,.26,lb));}
void tw(vec4 a,vec4 r,vec4 b,vec2 p,float l,float lb,float pt,inout float mul){float m=reg(r,p);if(m<=0.)return;float gt=b.x<=0.?1.:threshold(b.x,l);vec2 cl=p*vec2(1.,.5625)*a.z;float s=sin(t*a.w+vn(cl)*8.)*.6+sin(t*a.w*1.73+vn(cl+31.)*7.)*.4;mul*=1.+a.y*s*m*gt*pt*smoothstep(.38,.2,lb);}
void sheen(vec4 a,vec4 r,vec4 b,vec2 p,vec3 q,float l,inout vec3 add){float m=reg(r,p);if(m<=0.)return;float gt=b.x<=0.?1.:threshold(b.x,l);vec2 dr=vec2(cos(b.y),sin(b.y));vec2 cc=(p-r.xy)*AS;float L=length(vec2(r.z,r.w*.5625)),x=dot(cc,dr)/max(L,1e-3);float ph=fract(t/a.z)*b.z-1.4;float s=exp(-pow((x-ph)/a.w,2.));add+=q*s*a.y*m*gt+s*a.y*.18*m*gt*vec3(1.);}
void flash(vec4 a,vec4 r,vec4 b,vec2 p,vec3 q,inout vec3 add){float m=reg(r,p);if(m<=0.)return;float s=floor(t*a.z);float e=fract(t*a.z);float hit=step(1.-a.w,h1(vec2(s,4.)));float f=hit*(exp(-e*9.)+.7*exp(-pow((e-.17)*22.,2.)));add+=(q*.9+.10)*f*a.y*m;}

// ---- ways of reading the image ----
// grid in perspective: the lines move forward, the hue stays put
vec4 grid(vec4 a,vec4 r,vec2 p){float y0=a.y,C=a.z,ph=fract(t*a.w),y=p.y*100.,m=smoothstep(r.y-.15,r.y+.15,p.y*100.);float z=1./max(y-y0,1.);float ya=y0+1./(z+C*ph),yb=y0+1./max(z+C*(ph-1.),.0166);vec2 pa=vec2(.5+(p.x-.5)*(ya-y0)/(y-y0),ya*.01),pb=vec2(.5+(p.x-.5)*(yb-y0)/(y-y0),yb*.01);vec4 ca=S(pa),cb=S(pb);float w=ph;if(yb>100.)w=0.;if(ya<r.y+.3)w=1.;return mix(S(p),mix(ca,cb,w),m);}
vec4 gridC(vec4 a,vec4 r,vec2 p){float y0=a.y,C=a.z,ph=fract(t*a.w),y=p.y*100.,m=smoothstep(r.y-.15,r.y+.15,p.y*100.);float z=1./max(y-y0,1.);float ya=y0+1./(z+C*ph),yb=y0+1./max(z+C*(ph-1.),.0166);vec2 pa=vec2(.5+(p.x-.5)*(ya-y0)/(y-y0),ya*.01),pb=vec2(.5+(p.x-.5)*(yb-y0)/(y-y0),yb*.01);vec4 ca=SC(pa),cb=SC(pb);float w=ph;if(yb>100.)w=0.;if(ya<r.y+.3)w=1.;return mix(SC(p),mix(ca,cb,w),m);}
vec4 ribs(vec4 a,vec2 p){float N=a.y,ix=floor(p.x*N);float s=(fbm(vec2(ix*.055+t*.05,t*.06))-.47)*a.z+sin(ix*.09-t*.25)*a.z*.18;float s2=(fbm(vec2(ix*.055+4.+t*.05,t*.06+8.))-.47)*a.w;
 float jx=floor(s2*N)/N;vec4 c=S(vec2(1.-abs(1.-abs(p.x+jx)),1.-abs(1.-abs(p.y+s))));c.rgb*=1.+.10*sin(ix*.21+t*.7);return c;}
// the new wallpaper opens as a circle
vec4 finish(vec4 c){return c*uFade*(1.-smoothstep(rv.z-1.5,rv.z+1.5,distance(gl_FragCoord.xy,rv.xy)));}
