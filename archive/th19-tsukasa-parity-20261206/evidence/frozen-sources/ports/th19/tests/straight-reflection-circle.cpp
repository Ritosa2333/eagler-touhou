#include "GameWorld.hpp"
#include <cassert>
#include <iostream>
int main(){
 using namespace th19;
 GameWorld world;world.reward_mode=2;
 InfiniteLaser parent;parent.id=9000;parent.straight=true;parent.phase=2;
 parent.x=130.121536f;parent.y=407.468292f;parent.angle=1.11009753f;
 parent.length=48;parent.straight_target=48;parent.width=16;
 parent.source.x=parent.x;parent.source.y=parent.y;parent.source.angle=parent.angle;
 parent.source.length=24;parent.source.max_length=160;parent.source.width=16;parent.source.color=13;
 parent.source.changes[0].flags=0x40;parent.source.changes[0].integers[0]=1;
 parent.source.changes[0].integers[1]=8;parent.source.changes[0].floats[0]=1;
 world.lasers.push_back(parent);world.advance_vs_projectiles();
 assert(world.lasers.size()==2);
 const auto child=world.lasers.back();
 assert(child.age==0&&child.motion_frame<0&&!child.rectangle_clear_registered);
 // Original B5third12762: this newborn edge reflection contributes one
 // circle-clear sample in addition to the original controller's two.
 const int cuts=world.cancel_lasers_circle(-140,432,285.866669f,true,true);
 std::cout<<"original circle samples=3; current="<<cuts<<std::endl;
 assert(cuts==3&&world.bullet_cancels.size()==3);
 // A global rectangle still waits for the newborn's late registration.
 GameWorld rectangle;rectangle.reward_mode=2;rectangle.lasers.push_back(child);
 assert(rectangle.cancel_lasers_rect(0,300,1000,1000,0)==0);
 // Ordinary arrivals are still absent from this early registered-only query.
 GameWorld arrival;arrival.reward_mode=2;InfiniteLaser fresh;
 fresh.straight=true;fresh.phase=2;fresh.x=148;fresh.y=443.490387f;
 fresh.angle=2.03149509f;fresh.length=24;fresh.width=16;fresh.source.color=13;
 arrival.lasers.push_back(fresh);
 assert(arrival.cancel_lasers_circle(-140,432,285.866669f,true,true)==0);
 std::cout<<"straight reflection circle-clear cases PASS"<<std::endl;
}
