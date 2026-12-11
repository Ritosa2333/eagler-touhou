#pragma once
// Optional Launcher controls. With no host gesture these fields are inert and
// the original keyboard/replay movement path runs without modification.
static bool hostAlwaysHitbox=false,hostMotionPending=false;
static int hostMotionMode=0;
static float hostMotionX=0,hostMotionY=0,hostApplied[3]{};
static void hostMove(bool focus,int& direction){
 if(!hostMotionPending)return;
 float dx=hostMotionMode==2?hostMotionX-status.px:hostMotionX;
 float dy=hostMotionMode==2?hostMotionY-status.py:hostMotionY;
 if(hostMotionMode==0){
  float limit=(focus?stage_data::focusSpeed:stage_data::playerSpeed)*gameTimeScale;
  if(skillSecondaryEnabled(1))limit=(focus?2.f:6.f)*gameTimeScale;
  float length=std::hypot(dx,dy);if(length>limit&&length>0){dx*=limit/length;dy*=limit/length;}
 }
 int px=int(status.px*128.f)+int(dx*128.f),py=int(status.py*128.f)+int(dy*128.f);
 status.px=std::clamp(px,-23552,23552)/128.f;status.py=std::clamp(py,4096,55296)/128.f;
 direction=dx<0?-1:dx>0?1:0;
 hostApplied[0]=1;hostApplied[1]=status.px;hostApplied[2]=status.py;
}
