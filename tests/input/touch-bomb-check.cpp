#include "TouchController.hpp"
using namespace touhou::input;
int verify(){
 TouchState live;live.context=1;live.instance=1;live.ready=true;live.x=192;live.y=384;live.fast=4;live.slow=2;
 TouchState hit=live;hit.ready=false;
 // A deathbomb is an action during immobility, including the B button pulse.
 TouchController button;button.sample(live,0,false,false);button.controls(true,true,1,0,32767,0);button.mode=3;
 for(int n=0;n<3;n++){auto s=button.sample(hit,n,false,false);if(!s.keys[88]||!s.keys[16]||s.motion||s.keys[39])return 1;}
 if(button.sample(live,4,false,false).keys[88])return 2;
 // A tap made after the deadline must not be retained until respawn.
 button.controls(true,false,2,0,0,0);for(int n=0;n<40;n++)button.sample(hit,n,false,false);
 if(button.sample(live,41,false,false).keys[88])return 3;
 // A double tap can straddle the hit or start during the deathbomb window.
 for(bool firstBeforeHit:{false,true}){
  TouchController t;t.double_tap=true;const auto& first=firstBeforeHit?live:hit;
  t.pointer(0,1,.5f,.5f,0,first,false);t.pointer(2,1,.5f,.5f,40,first,false);
  t.sample(hit,50,false,false);t.pointer(0,2,.5f,.5f,80,hit,false);
  auto s=t.sample(hit,81,false,false);if(!s.keys[88]||s.motion)return 4;
 }
 // Paused/menu, dialogue and replay input cannot leak a bomb into gameplay.
 for(int context:{0,2,3}){TouchController t;TouchState blocked=hit;blocked.context=context;t.sample(blocked,0,false,false);t.controls(false,false,1,0,0,0);
  for(int n=0;n<10;n++)if(t.sample(blocked,n,false,false).keys[88])return 5;
  if(t.sample(live,11,false,false).keys[88])return 6;
 }
 // Deathbomb blocks movement output without dropping the held movement finger.
 TouchController drag;drag.pointer(0,1,.5f,.5f,0,live,false);drag.pointer(1,1,.6f,.5f,10,live,false);
 const auto before_hit=drag.sample(live,11,false,false);if(!before_hit.motion)return 7;
 if(drag.sample(hit,12,false,false).motion||!drag.active())return 8;
 drag.pointer(1,1,.7f,.5f,13,hit,false);
 const auto held=drag.sample(live,14,false,false);
 if(!drag.active()||!held.motion)return 9;
#ifdef TH_DELAYED_TOUCH
 if(!drag.active()||!held.motion||held.x!=before_hit.x||held.y!=before_hit.y)return 9;
 drag.reset();if(drag.sample(live,15,false,false).keys[88])return 10;
#ifdef TH_DELAYED_TOUCH_MULTIPLAYER
 // Delayed simulation must not turn one physical swipe into D copies of it.
 TouchController delayed;delayed.unlimited=true;delayed.sample(live,0,false,false);
 delayed.pointer(0,7,.5f,.5f,1,live,false);
 float dx=0,dy=0;bool begin=false;
 if(!delayed.sample(live,2,false,false).motion||
    !delayed.take_player_delta(live,dx,dy,begin)||!begin||dx||dy)return 11;
 delayed.pointer(1,7,.6f,.5f,3,live,false);
 if(!delayed.sample(live,4,false,false).motion||
    !delayed.take_player_delta(live,dx,dy,begin)||begin||dx<63||dx>65||dy)return 12;
 for(int n=0;n<8;n++){
    delayed.sample(live,5+n,false,false);
    if(!delayed.take_player_delta(live,dx,dy,begin)||begin||dx||dy)return 13;
 }
 delayed.sample(hit,14,false,false);delayed.sample(live,15,false,false);
 if(!delayed.take_player_delta(live,dx,dy,begin)||!begin||dx||dy)return 14;
#endif
#else
 // A new player must rebase even when the original finger stays down.
 ++live.instance;live.x=112;live.y=300;
 drag.sample(hit,15,false,false);
 const auto rebased=drag.sample(live,16,false,false);
 if(!drag.active()||!rebased.motion||rebased.x!=live.x||rebased.y!=live.y)return 11;
 drag.reset();if(drag.sample(live,17,false,false).keys[88])return 10;
#endif
 return 0;
}

#ifdef TH_TOUCH_BOMB_STANDALONE
int main(){return verify();}
#endif
