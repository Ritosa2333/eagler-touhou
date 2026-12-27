#pragma once
#include "../game/Types.hpp"
#include <cmath>
#include <cstring>
namespace th15::sdl {
inline bool present_rotating_quad(const u8* before,u8* now,u32 stride,Vec2 old_offset,Vec2 offset,float turn,float weight){
 const float angle=std::remainder(turn,6.283185307179586f);
 if(angle==0)return false;
 const auto point=[stride](const u8* vertices,u32 i){
  Vec2 p;std::memcpy(&p,vertices+i*stride,sizeof p);return p;
 };
 const auto rotate=[](float theta){return Vec2{std::cos(theta),std::sin(theta)};};
 const auto previous=rotate(angle*weight),current=rotate(angle*(weight-1));
 const auto center=[&](const u8* vertices){
  const auto corner=point(vertices,0),opposite=point(vertices,5);
  return Vec2{(corner.x+opposite.x)*.5f,(corner.y+opposite.y)*.5f};
 };
 const auto from=center(before),to=center(now);
 const auto align=[](Vec2 p,Vec2 c,Vec2 r){
  const float x=p.x-c.x,y=p.y-c.y;
  return Vec2{c.x+x*r.x-y*r.y,c.y+x*r.y+y*r.x};
 };
 for(u32 i=0;i<6;i++){
  const auto p=align(point(before,i),from,previous),q=align(point(now,i),to,current);
  const Vec2 result{q.x+(weight-1)*(q.x-offset.x-p.x+old_offset.x),
                    q.y+(weight-1)*(q.y-offset.y-p.y+old_offset.y)};
  std::memcpy(now+i*stride,&result,sizeof result);
 }
 return true;
}
}
