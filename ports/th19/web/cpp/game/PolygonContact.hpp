#pragma once
#include <cmath>
#include <algorithm>
namespace th19 {
// 0x4d3ae0: finite segment intersection, with SSE single-precision stores.
inline bool nativePolygonEdgeCrosses(float ax,float ay,float bx,float by,
                                     float px,float py,float cx,float cy){
 const float first=(ax-bx)*(py-ay)+(ay-by)*(ax-px);
 const float second=(ax-bx)*(cy-ay)+(ay-by)*(ax-cx);
 if(first*second>0.f)return false;
 if(first==0.f&&second==0.f){
  if(ax>bx){std::swap(ax,bx);std::swap(ay,by);}
  if(px>cx){std::swap(px,cx);std::swap(py,cy);}
  return !(cx<ax||cy<ay||bx<px||by<py);
 }
 const float third=(px-ax)*(py-cy)+(ay-py)*(px-cx);
 const float fourth=(px-bx)*(py-cy)+(by-py)*(px-cx);
 return third*fourth<=0.f;
}
// 0x4d26a0 -> 0x4d2a10 uses absolute coordinates. Repeated angle
// increments and translated f32 vertices preserve retail's vertex seams.
inline bool nativePolygonContactAt(float px,float py,float cx,float cy,
                                   float radius,float angle,int sides,float hitRadius=0){
 float dx=cx-px,dy=cy-py;
 const float squared=dx*dx+dy*dy;
 if(hitRadius*hitRadius>=squared)return true;
 const float distance=std::sqrt(squared);
 if(distance>=.01f){dx/=distance;dy/=distance;}
 px+=dx*hitRadius;py+=dy*hitRadius;
 constexpr float pi=3.1415927410125732f,tau=2.f*pi;
 const float step=tau/sides;
 for(int i=0;i<sides;++i){
  const float ax=float(std::cos(double(angle)))*radius+cx;
  const float ay=float(std::sin(double(angle)))*radius+cy;
  angle+=step;
  for(int j=0;j<34&&angle>pi;++j)angle-=tau;
  for(int j=0;j<34&&angle< -pi;++j)angle+=tau;
  const float bx=float(std::cos(double(angle)))*radius+cx;
  const float by=float(std::sin(double(angle)))*radius+cy;
  if(nativePolygonEdgeCrosses(ax,ay,bx,by,px,py,cx,cy))return false;
 }
 return true;
}
inline bool nativePolygonContact(float dx,float dy,float radius,float angle,int sides,float hitRadius=0){
 return nativePolygonContactAt(dx,dy,0.f,0.f,radius,angle,sides,hitRadius);
}
// 4d1cc0 / 4d2070: radial contact point and alternating star vertices.
inline bool nativeStarContact(float dx,float dy,float outer,float inner,float angle,float hitRadius=0){
 float d=std::hypot(dx,dy);if(d<=hitRadius)return true;dx*=1-hitRadius/d;dy*=1-hitRadius/d;
 // 4d2070 rejects on the first edge-side failure, even for a concave star.
 for(int i=0;i<10;++i){int j=(i+1)%10;
  float ai=angle+i*.628318530718f,aj=angle+j*.628318530718f;
  float ri=i%2?inner:outer,rj=j%2?inner:outer;
  float ix=std::cos(ai)*ri,iy=std::sin(ai)*ri,jx=std::cos(aj)*rj,jy=std::sin(aj)*rj;
  if((jx-ix)*(dy-iy)-(jy-iy)*(dx-ix)<0)return false;
 }return true;
}
// 4d4020: eroded-ellipse early acceptance, then native discrete contact samples.
inline bool nativeEllipseContact(float dx,float dy,float major,float minor,float angle,float hitRadius=0){
 const float c=std::cos(angle),s=std::sin(angle),u=dx*c+dy*s,v=-dx*s+dy*c;
 const float a=minor,b=major,r=hitRadius;
 if(r<std::min(a,b)&&u*u/((a-r)*(a-r))+v*v/((b-r)*(b-r))<=1)return true;
 const float big=std::max(a,b);
 if(r>big&&(r-big)*(r-big)>=u*u+v*v)return true;
 if(r<1||big<1)return false;
 const int n=std::max(8,int(r<=big?r/4:(a+b)/4));
 for(int i=0;i<n;++i){float t=-3.141592654f+i*6.28318530718f/n;
  if(r<=big){float x=u+r*std::cos(t),y=v+r*std::sin(t);if(x*x/(a*a)+y*y/(b*b)<=1)return true;}
  else{float x=u-a*std::cos(t),y=v-b*std::sin(t);if(x*x+y*y<=r*r)return true;}
 }return false;
}

}
