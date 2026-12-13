#include "TouchController.hpp"
using namespace touhou::input;
extern "C" __attribute__((export_name("verify"))) int verify(){
 TouchState live;live.context=1;live.instance=1;live.ready=true;live.x=192;live.y=384;live.fast=4;live.slow=2;
 TouchState hit=live;hit.ready=false;
 // Every Reisen shield layer has a one-tick hit state, not a respawn.
 TouchController shield;shield.pointer(0,20,.5f,.5f,0,live,false);
 TouchState absorbed=hit;
 for(int layer=0;layer<3;++layer){
  if(shield.sample(absorbed,20+layer*10,false,false).motion||!shield.active())return 10;
  shield.pointer(1,20,.55f+layer*.01f,.5f,21+layer*10,absorbed,false);
  if(!shield.active())return 11;
  shield.pointer(1,20,.56f+layer*.01f,.5f,22+layer*10,live,false);
  const auto resumed=shield.sample(live,23+layer*10,false,false);
  if(!resumed.motion||resumed.x<=live.x)return 12;
 }
 // Ordinary death also holds the contact. Release and pause retire it.
 shield.sample(hit,60,false,false);if(!shield.active())return 13;
 shield.pointer(2,20,.5f,.5f,61,absorbed,false);if(shield.active())return 14;
 shield.pointer(0,22,.5f,.5f,63,live,false);TouchState paused=absorbed;paused.context=0;
 shield.sample(paused,64,false,false);if(shield.active())return 15;
 TouchState dialog=live;dialog.context=2;TouchController talk;talk.fire=true;talk.double_tap=true;
 talk.pointer(0,30,.5f,.5f,100,dialog,false);talk.pointer(1,30,.6f,.5f,110,dialog,false);
 auto movement=talk.sample(dialog,700,false,false);if(!movement.motion||movement.keys[17]||movement.keys[90]||movement.keys[88])return 16;
 talk.pointer(2,30,.5f,.5f,710,dialog,false);if(talk.sample(dialog,711,false,false).keys[90])return 17;
 talk.pointer(0,31,.5f,.5f,800,dialog,false);talk.pointer(2,31,.5f,.5f,810,dialog,false);
 if(!talk.sample(dialog,811,false,false).keys[90])return 18;
 talk.reset();talk.pointer(0,32,.5f,.5f,900,dialog,false);if(!talk.sample(dialog,1400,false,false).keys[17])return 19;
 // A blur releases held controls but preserves auto-fire and serial baselines.
 TouchController held;held.mode=3;held.sample(live,0,false,false);
 held.controls(true,true,4,7,32767,-32767);held.reset();
 const auto reset=held.sample(live,1,false,false);
 if(reset.motion||reset.keys[16]||reset.keys[88]||reset.keys[27]||!reset.keys[90])return 20;
 held.controls(true,false,4,7,0,0);
 const auto resumed=held.sample(live,2,false,false);
 if(resumed.keys[88]||resumed.keys[27])return 21;
 return 0;
}
