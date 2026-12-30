#include "TouchController.hpp"
using namespace touhou::input;
int main(){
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
 // The movement finger stays down through death and respawn. Cancelling
 // the slow finger neither releases movement nor primes a double tap.
 TouchController drag;drag.two_finger=drag.double_tap=true;
 drag.pointer(0,1,.25f,.5f,0,live,false);
 drag.pointer(0,2,.75f,.5f,10,live,false);
 if(!drag.sample(live,11,false,false).keys[16])return 22;
 drag.pointer(1,1,.375f,.5f,20,hit,false);
 TouchState reborn=live;reborn.x=64;
 drag.sample(reborn,30,false,false);
 drag.cancel_pointer(2);
 drag.pointer(2,2,.75f,.5f,32,reborn,false);
 drag.pointer(1,1,.4375f,.5f,40,reborn,false);
 const auto continued=drag.sample(reborn,41,false,false);
 if(!continued.motion||continued.x!=104||continued.keys[16]||continued.keys[88])return 23;
 drag.pointer(0,2,.75f,.5f,50,reborn,false);
 if(drag.sample(reborn,51,false,false).keys[88])return 24;
 // A real tap followed by another down still bombs, even when the
 // primary is cancelled just before the game samples that edge.
 drag.pointer(2,2,.75f,.5f,60,reborn,false);
 drag.pointer(0,3,.75f,.5f,70,reborn,false);
 drag.cancel_pointer(1);
 const auto bomb=drag.sample(reborn,71,false,false);
 if(bomb.motion||!bomb.keys[88])return 25;

 TouchController menu;TouchState title;
 menu.pointer(0,1,.5f,.5f,0,title,false);
 menu.pointer(0,2,.6f,.5f,10,title,false);
 menu.cancel_pointer(2);
 menu.pointer(2,1,.5f,.5f,20,title,false);
 const auto cancelled=menu.sample(title,21,false,false);
 if(cancelled.keys[90]||cancelled.keys[27])return 26;
 menu.pointer(0,1,.5f,.5f,30,title,false);
 menu.pointer(2,1,.5f,.5f,40,title,false);
 menu.cancel_pointer(2);
 if(!menu.sample(title,41,false,false).keys[90])return 27;
 talk.reset();talk.pointer(0,1,.5f,.5f,0,dialog,false);
 talk.cancel_pointer(1);
 talk.pointer(2,1,.5f,.5f,30,dialog,false);
 if(talk.sample(dialog,31,false,false).keys[90])return 28;
 return 0;
}
