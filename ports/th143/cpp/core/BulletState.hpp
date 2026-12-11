#pragma once
struct BulletTransform {u32 kind=0;int async=0,p[4]{},sub=-1;float f[4]{};};
struct ShotConfig {int type=0,color=0,mode=0,way=1,layers=1,nextTransform=0,initialTransform=0;float angle=0,spread=0,speed1=2,speed2=0,x=0,y=0,originX=0,originY=0,radius=0;bool fixedOrigin=false,playShotSound=true;int shotSound=21,changeSound=38;float laser[4]{};int laserTime[5]{};std::array<BulletTransform,18> transforms;};
struct TransformState {u32 kind=0;int age=0,duration=0,p[4]{};float f[4]{},x=0,y=0;GameClock clock;void step(){clock.step();age=clock.current;}void reset(){clock.set();age=0;}};
