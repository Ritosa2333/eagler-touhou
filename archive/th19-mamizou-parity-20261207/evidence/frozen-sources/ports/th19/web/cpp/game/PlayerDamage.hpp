#pragma once
#include <algorithm>
#include <cmath>
#include <cstdio>
namespace th19 {
// Native player state transitions: 0x545e10, 0x546320, 0x549830.
// Timer checks precede the native timer increment. Character death-prevention
// callbacks and rescue are explicit inputs, never inferred from charge level.
struct PlayerDamage {
 enum State {Respawning=0,Playing=1,Dead=2,Finished=3,Pending=4,Repelled=5};
 enum Event {None,Death,Respawn,Recovered,Defeat};
 State state=Playing;int frame=0;float angle=0;
 // Player+20f4 is written by 42fce0 before field-edge clamping, in
 // 1/128-pixel movement units. Pending hit grace keeps the preceding vector.
 float movement_x=0;
 void record_normal_motion(float fixed_x){if(controllable())movement_x=fixed_x;}
 float respawn_origin_x=0,respawn_origin_y=480;
 bool respawn_damage_final_tick=false;float respawn_damage_final_x=0;
 bool respawnDamageActive()const{return (state==Respawning&&frame>=30)||respawn_damage_final_tick;}
 bool controllable()const{return state==Playing;}
 bool finishingRepel()const{return state==Repelled&&frame>=40;}
 // 0x5469e4 restores Playing before the shot manager, after movement.
 bool canUseWeapons()const{return controllable()||finishingRepel();}
 bool visible()const{return state!=Dead&&state!=Finished;}
 bool vulnerable(int invulnerable)const{return (state==Playing||state==Repelled||state==Respawning)&&invulnerable<=0;}
 void contact(bool barrier,float px,float py,float sx,float sy,int& invulnerable){
  state=barrier?Repelled:Pending;frame=0;angle=std::atan2(py-sy,px-sx);
  if(!barrier)invulnerable=6;
 }
 void rescue(){if(state==Pending){state=Playing;frame=60;}}
 Event die(int& lives,int& invulnerable){
  --lives;state=Dead;frame=0;invulnerable=180;return Death;
 }
 Event tick(int& lives,int& invulnerable,bool deathPrevented=false){
  // 0x5464c9 publishes the last area before recovery restores Playing.
  respawn_damage_final_tick=(state==Respawning&&frame>=60)||
      (respawn_damage_final_tick&&state==Playing&&frame==0);
  if(state==Pending&&frame>=8&&!deathPrevented){
   die(lives,invulnerable);
   // The player update advances the newly reset timer on the death tick.
   ++frame;
   return Death;
  }
  if(state==Dead&&frame==30){
   if(lives>0){state=Respawning;frame=0;movement_x=0;return Respawn;}
   state=Finished;return Defeat;
  }
  if((state==Respawning&&frame>=60)||finishingRepel()){
   state=Playing;frame=0;return Recovered;
  }
  ++frame;return None;
 }
 float respawnY()const{return 480.f-float(frame*10240/60)/128.f;}
 // 0x546880 moves on the pre-increment timer, using the 0x42fce0 grid.
 void moveRepelled(float& x,float& y){
  const float speed=std::max(0.f,2.f-frame*2.f/40.f);
  const float dx=std::cos(angle),dy=std::sin(angle);
  const float length=std::sqrt(dx*dx+dy*dy);
  extern bool traceOpeningRng;
  if(traceOpeningRng)std::printf("ENEMYDBG {\"event\":\"player-repel-motion\",\"timer\":%d,\"angle\":%.9g,\"speed\":%.9g,\"vector\":[%.9g,%.9g,%.9g],\"position\":[%.9g,%.9g]}\n",frame,angle,speed,dx,dy,length,x,y);
  movement_x=float(int(dx/length*speed*128.f));
  x+=movement_x/128.f;
  y+=int(dy/length*speed*128.f)/128.f;
 }
};
// 0x4f43a0 copies 0x5c6794 + type*0x158 into Bullet+0x674.
inline float nativeBulletContactRadius(int type){
 static constexpr float radii[]={2.4f,2.4f,2.4f,2.0f,4.0f,4.0f,4.0f,4.0f,2.4f,2.4f,2.4f,2.8f,2.4f,2.4f,2.4f,2.4f,4.0f,4.0f,8.5f,8.5f,7.0f,6.0f,7.0f,7.0f,7.0f,6.0f,6.0f,4.0f,4.0f,10.0f,7.0f,4.0f,14.0f,12.0f,2.4f,3.2f,3.2f,4.0f,4.0f,4.0f,4.0f,4.0f,4.0f,5.0f,10.0f,10.0f,28.0f,28.0f};
 return type>=0&&type<48?radii[type]:0;
}
// 549570 -> 4d44e0: rotate into the rectangle, then cross strips and rounded corners.
inline bool nativeEnemyRectangleContact(float dx,float dy,float angle,float width,float height,float radius){
 // 0x4d44e0 does not reject signed extents. Decelerated curve nodes can
 // retain a tiny negative length and still contact through their corners.
 if(radius<0)return false;
 const float c=std::cos(angle),s=std::sin(angle);
 const float x=std::abs(dx*c+dy*s),y=std::abs(dy*c-dx*s),hw=width*.5f,hh=height*.5f;
 if((x<=hw+radius&&y<=hh)||(x<=hw&&y<=hh+radius))return true;
 for(float ex:{x-hw,x+hw})for(float ey:{y-hh,y+hh})
  if(ex*ex+ey*ey<radius*radius)return true;
 return false;
}
// 0x549e00 uses squared radii separately, with a strict boundary.
inline bool nativeCircleContact(float dx,float dy,float playerRadius,float otherRadius){
 return otherRadius>0&&dx*dx+dy*dy<playerRadius*playerRadius+otherRadius*otherRadius;
}
}
