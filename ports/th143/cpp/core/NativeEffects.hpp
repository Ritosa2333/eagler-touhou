// EXE effect-table slot 7 (004dddc0 + 7*28): 004075e0 / 00407670 / 00408230.
// Four particles/frame for 50 frames; two native Hermite legs. The scripts and
// colors remain effect.anm 143/144, selected by effect.anm 145..153.
#pragma once
namespace native_effect {
struct V {float x=0,y=0,z=0;V operator+(V b)const{return{x+b.x,y+b.y,z+b.z};}V operator-(V b)const{return{x-b.x,y-b.y,z-b.z};}V operator*(float f)const{return{x*f,y*f,z*f};}};
static float unit(){return float(random32())*(1.f/4294967296.f);}
static V polar(float angle,float radius){return{std::cos(angle)*radius,std::sin(angle)*radius,0};}
static V scatter(float radius){float a=(unit()*2-1)*3.141592654f;return polar(a,unit()*radius);}
static V normal(V v){float n=std::sqrt(v.x*v.x+v.y*v.y+v.z*v.z);return n>0?v*(1/n):V{};}
static V origin(VM&v){return{v.offsetX,v.offsetY,0};}
static void curve(VM&v,V a,V ta,V b,V tb,int duration){v.curve.active=true;v.curve.age=0;v.curve.elapsed=0;v.curve.duration=std::max(1,duration);std::memcpy(v.curve.a,&a,12);std::memcpy(v.curve.b,&b,12);std::memcpy(v.curve.ta,&ta,12);std::memcpy(v.curve.tb,&tb,12);v.x=a.x;v.y=a.y;v.z=a.z;}
}
static void nativeEffectInit(int index,int effect){auto&v=vms[index];v.nativeEffect=effect;v.nativeAge=0;v.nativePreviousAge=-1;v.nativeElapsed=0;if(effect==5){native_effect::unit();v.nativeAge=1;v.nativeElapsed=1;v.trail.resize(48);for(int i=0;i<16;i++){v.trail[3*i]=3;v.trail[3*i+1]=0;v.trail[3*i+2]=-16;}v.layer=15;}}
static void nativeEffectTick(int index,float dt=nativeTimerDelta()){using namespace native_effect;auto&v=vms[index];if(!v.alive)return;
 if(v.nativeEffect==5){if(v.nativeAge%4==0){for(int i=15;i>0;i--)for(int k=0;k<3;k++)v.trail[3*i+k]=v.trail[3*(i-1)+k];float&x=v.trail[0];x+=x>=3?-unit()*.1f:x>0?(unit()*2-1)*.1f:unit()*.1f;}v.nativePreviousAge=v.nativeAge;v.nativeElapsed+=dt;v.nativeAge=int(v.nativeElapsed);}
 if(v.nativeEffect==7&&v.nativeAge!=v.nativePreviousAge&&v.nativeAge<50){V center=origin(v),start=center+polar(v.rot,300),middle=center+polar(v.rot+v.extra[2],150);
  for(int j=0;j<4;j++){int n=spawn(v.bank,j==3?144:143);if(n<0)continue;auto&p=vms[n];p.nativeOwner=index;p.ivars[0]=v.ivars[0];p.r=j==3?((300-int(v.r))&255):v.r;p.g=j==3?((300-int(v.g))&255):v.g;p.b=j==3?((300-int(v.b))&255):v.b;
   V a=start+scatter(150),b=middle+scatter(50),tb=normal(normal(b-a)+normal(center-b))*(200+unit()*200),ta=normal(b-a)*(100+unit()*100);curve(p,a,ta,b,tb,v.ivars[0]);p.curveStage=1;
  }
 }
 if(v.nativeEffect==7){v.nativePreviousAge=v.nativeAge;v.nativeElapsed+=dt;v.nativeAge=int(v.nativeElapsed);}
 if(v.nativeOwner>=0){auto&o=vms[v.nativeOwner];if(!o.alive){v.alive=false;return;}v.visible=o.visible;
  if(v.curve.active){auto&c=v.curve;c.elapsed=std::min(float(c.duration),c.elapsed+dt);c.age=int(c.elapsed);float t=c.elapsed/c.duration,t2=t*t,t3=t2*t,out[3];for(int j=0;j<3;j++)out[j]=(2*t3-3*t2+1)*c.a[j]+(t3-2*t2+t)*c.ta[j]+(-2*t3+3*t2)*c.b[j]+(t3-t2)*c.tb[j];v.x=out[0];v.y=out[1];v.z=out[2];
   if(c.age>=c.duration){if(v.curveStage==1){V a,ta;std::memcpy(&a,c.b,12);std::memcpy(&ta,c.tb,12);curve(v,a,ta,origin(o)+scatter(20),scatter(20),o.ivars[0]);v.curveStage=2;}else c.active=false;}
  }
 }
}
