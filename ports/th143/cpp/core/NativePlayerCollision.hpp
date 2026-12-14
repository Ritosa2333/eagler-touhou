// Geometry from 0044e750 / 0044e880 / 0044e990 / 0044eb70 / 0044ed10.
// State, invulnerability, test-graze-only and death side effects stay at callers.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
namespace native_player_collision {
enum Contact {None=0,Hit=1,Graze=2};
// The orb secondary writes Player+648/+64c, not SHT+4. Normal bullets are
// circular (4142e8 OR0x10), so their radius does not change with that item.
inline float halfExtent(float shtHitRadius,bool orbSecondary){return orbSecondary?.7f:shtHitRadius*.5f;}
inline Contact circle(float dx,float dy,float radius,float playerRadius){
 float distance=dx*dx+dy*dy;if(distance<playerRadius*playerRadius+radius*radius)return Hit;
 float outer=std::max(radius/2.5f,40.f)+playerRadius;
 return distance<outer*outer+radius*radius?Graze:None;
}
// 0044e750: inclusive AABB overlap, then a fixed24 box around the bullet
// center. Graze width does not grow with the bullet's rectangular hitbox.
inline Contact rectangle(float dx,float dy,float width,float height,float playerHalfX,float playerHalfY){
 if(dx-playerHalfX<=width*.5f&&dy-playerHalfY<=height*.5f&&dx+playerHalfX>=-width*.5f&&dy+playerHalfY>=-height*.5f)return Hit;
 return dx-playerHalfX<=24&&dy-playerHalfY<=24&&dx+playerHalfX>=-24&&dy+playerHalfY>=-24?Graze:None;
}
// 0044e990 and pure-geometry twin 0044eb70: the beam starts at local X=0.
// Its graze area expands the player's half extents by16, including the ends.
inline Contact beamLocal(float along,float across,float length,float width,float playerHalfX,float playerHalfY){
 if(along-playerHalfX*16>length||across-playerHalfY*16>width*.5f||along+playerHalfX*16<0||across+playerHalfY*16<-width*.5f)return None;
 if(along-playerHalfX>length||across-playerHalfY>width*.5f||along+playerHalfX<0||across+playerHalfY<-width*.5f)return Graze;
 return Hit;
}
inline Contact beam(float dx,float dy,float angle,float length,float width,float playerHalfX,float playerHalfY){float co=std::cos(angle),si=std::sin(angle);return beamLocal(dx*co+dy*si,dy*co-dx*si,length,width,playerHalfX,playerHalfY);}
// 0044ed10 uses a centered rectangle with the same16x graze broad phase.
inline Contact rotatedRectangle(float dx,float dy,float angle,float width,float height,float playerHalfX,float playerHalfY){float co=std::cos(angle),si=std::sin(angle);return beamLocal(dx*co+dy*si+width*.5f,dy*co-dx*si,width,height,playerHalfX,playerHalfY);}
// 004131a0: bit2 enables collision, bit0x10 selects circle, bit0x40 enables
// the scale multiplier. +be0 means circle radius OR full rectangle width.
inline Contact bullet(uint32_t flags,float dx,float dy,float width,float height,float scale,float playerRadius,float playerHalfX,float playerHalfY){if(!(flags&2))return None;float factor=flags&0x40?scale:1.f;return flags&0x10?circle(dx,dy,width*factor,playerRadius):rectangle(dx,dy,width*factor,height*factor,playerHalfX,playerHalfY);}
}
