#include "TouchController.hpp"
#include <cassert>

using touhou::input::TouchController;
using touhou::input::TouchState;

// Both TH12 hosts pass these twelve fields positionally.
constexpr TouchState host{1,7,true,false,-36.f,320.f,4.5f,2.f,-184,32,184,432};
static_assert(host.context==1&&host.instance==7&&host.ready&&!host.choice);
static_assert(host.x==-36&&host.y==320&&host.fast==4.5f&&host.slow==2);
static_assert(host.min_x==-184&&host.min_y==32&&host.max_x==184&&host.max_y==432);
static_assert(!host.respawning);

static void resume_drag(bool unlimited,bool move_first,bool respawning){
    TouchState player;
    player.context=player.instance=1;player.ready=true;
    player.x=40;player.y=240;player.fast=4;player.slow=2;
    TouchController touch;
    touch.double_tap=touch.two_finger=true;touch.unlimited=unlimited;
    auto move=[&](float x,int time){touch.pointer(1,80,x,.5f,time,player,false);};
    touch.pointer(0,80,.25f,.5f,0,player,false);
    move(.3125f,1);
    touch.pointer(0,81,.75f,.5f,2,player,false);
    assert(touch.sample(player,3,false,false).x==80);

    player.ready=false;player.respawning=respawning;
    assert(!touch.sample(player,4,false,false).motion);
    move(.5f,5); // Discard displacement during the lock.
    player.ready=true;player.respawning=false;player.x=20;player.y=400;
    if(move_first)move(.5625f,6);
    const auto resumed=touch.sample(player,7,false,false);
    const float delta=unlimited?40:20;
    const float expected=respawning?player.x+(move_first?delta:0):80;
    assert(resumed.motion==(unlimited?2:1)&&resumed.keys[16]);
    assert(resumed.x==expected&&resumed.y==(respawning?400:240));
    touch.cancel_pointer(81);
    move(move_first?.625f:.5625f,8);
    const auto moved=touch.sample(player,9,false,false);
    assert(moved.x==expected+40&&!moved.keys[16]&&!moved.keys[88]);
}

int main(){
    for(bool unlimited:{false,true})for(bool first:{false,true})
        for(bool replacement:{false,true})resume_drag(unlimited,first,replacement);
    TouchState live;
    live.context=live.instance=1;live.ready=true;
    live.x=40;live.y=240;live.fast=4;live.slow=2;
    for(bool interrupted:{true,false}){
        TouchController touch;
        touch.double_tap=touch.two_finger=true;
        touch.pointer(0,80,.25f,.5f,0,live,false);
        touch.pointer(0,81,.75f,.5f,10,live,false);
        assert(touch.sample(live,11,false,false).keys[16]);
        TouchState hit=live;hit.ready=false;
        touch.pointer(1,80,.5f,.5f,20,hit,false);
        assert(!touch.sample(hit,21,false,false).motion);
        if(interrupted)touch.cancel_pointer(81);
        else touch.pointer(2,81,.75f,.5f,30,hit,false);
        auto respawn=live;respawn.instance++;respawn.x=80;
        assert(touch.sample(respawn,39,false,false).x==respawn.x);
        touch.pointer(1,80,.5625f,.5f,40,respawn,false);
        const auto moved=touch.sample(respawn,41,false,false);
        assert(moved.motion==1&&moved.x==120&&!moved.keys[16]);
        touch.pointer(0,82,.75f,.5f,50,respawn,false);
        assert(touch.sample(respawn,51,false,false).keys[88]==!interrupted);
        touch.cancel_pointer(80);
        assert(!touch.sample(respawn,52,false,false).motion);
    }
    // Cancelling a second title finger must not turn the remaining swipe into a tap.
    TouchController menu;
    TouchState title;
    menu.pointer(0,-1,.5f,.5f,0,title,false);
    menu.pointer(0,-2,.5f,.5f,1,title,false);
    menu.cancel_pointer(-2);
    menu.pointer(2,-1,.5f,.5f,2,title,false);
    auto released=menu.sample(title,3,false,false);
    assert(!released.keys[90]&&!released.keys[27]);
}
