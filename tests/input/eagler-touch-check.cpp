#include "input/TouchController.hpp"
#include "input/MotionTrack.hpp"
#include <cassert>
#include <cmath>
#include <cstdio>
using touhou::input::TouchController;
using touhou::input::TouchState;
using touhou::input::TouchSample;
using touhou::input::MotionTrack;

static TouchState gameplay(){
    TouchState s; s.context=1; s.instance=7; s.ready=true; s.x=100; s.y=200;
    s.fast=4; s.slow=2; s.min_x=-184; s.max_x=184; s.min_y=32; s.max_y=432; return s;
}
static void no_motion(const TouchSample& s){assert(!s.motion);assert(!s.keys[16]);assert(!s.keys[88]);assert(!s.keys[27]);}

static void check_unlimited_movement(){
    MotionTrack track;
    track.target(1, 20, 30);
    track.mark_cheat_movement(1, 0);
    assert(!track.cheat_movement_used);
    track.target(2, 20, 30);
    track.mark_cheat_movement(0, 0);
    assert(!track.cheat_movement_used);
    track.mark_cheat_movement(0, -1);
    track.target(1, 20, 30);
    assert(track.cheat_movement_used);
    track.clear();
    assert(!track.cheat_movement_used);
}

int main(){
    check_unlimited_movement();
    const auto state=gameplay(); TouchController touch; unsigned checks=0;
    // Practice tuning shares the title/menu gesture context. Launcher fire
    // must not auto-confirm it; one tap confirms, two fingers cancel, and a
    // navigation swipe must not also confirm on release.
    {
        TouchController menu;TouchState tuning;menu.begin_session();
        menu.controls(true,false,0,0,0,0);
        assert(!menu.sample(tuning,0,false,false).keys[90]);
        menu.pointer(0,1,.1f,.5f,10,tuning,false);
        menu.pointer(2,1,.1f,.5f,30,tuning,false);
        assert(menu.sample(tuning,31,false,false).keys[90]);
        menu.cancel_transient();
        menu.pointer(0,1,.1f,.5f,40,tuning,false);
        menu.pointer(0,2,.2f,.5f,41,tuning,false);
        menu.pointer(2,1,.1f,.5f,60,tuning,false);
        menu.pointer(2,2,.2f,.5f,61,tuning,false);
        const auto cancelled=menu.sample(tuning,62,false,false);
        assert(cancelled.keys[27]&&!cancelled.keys[90]);
        menu.cancel_transient();
        menu.pointer(0,1,.1f,.4f,70,tuning,false);
        menu.pointer(1,1,.1f,.6f,90,tuning,false);
        assert(menu.sample(tuning,91,false,false).keys[40]);
        menu.pointer(2,1,.1f,.6f,100,tuning,false);
        assert(!menu.sample(tuning,101,false,false).keys[90]);++checks;
    }
#if TH_GAME == 20
    {
        // TH20 reports dialogue without a movable player. A held movement
        // finger must survive the transition without advancing the script.
        TouchState dialogue=state;dialogue.context=2;dialogue.ready=false;
        TouchController drag;drag.fire=true;
        drag.pointer(0,1,.5f,.5f,0,state,false);
        drag.pointer(1,1,.52f,.5f,10,state,false);
        const auto initial=drag.sample(state,12,false,false);
        assert(initial.motion&&initial.keys[90]);
        const auto blocked=drag.sample(dialogue,16,false,false);
        assert(drag.active()&&!blocked.motion&&!blocked.keys[90]&&!blocked.keys[17]);
        drag.pointer(1,1,.55f,.5f,20,dialogue,false);
        drag.pointer(0,2,.4f,.4f,30,dialogue,false);
        drag.pointer(2,2,.4f,.4f,50,dialogue,false);
        assert(drag.sample(dialogue,52,false,false).keys[90]);
        assert(drag.sample(state,58,false,false).motion);
        drag.pointer(1,1,.56f,.5f,61,state,false);
        const auto resumed=drag.sample(state,66,false,false);
        assert(resumed.motion&&resumed.x>initial.x&&resumed.keys[90]);++checks;

        TouchController loop;
        loop.pointer(0,3,.3f,.3f,10,dialogue,false);
        loop.pointer(1,3,.55f,.3f,35,dialogue,false);
        loop.pointer(2,3,.3f,.3f,40,dialogue,false);
        assert(!loop.sample(dialogue,42,false,false).keys[90]);++checks;
    }
#endif
    touch.begin_session(); touch.set_mode(1); touch.controls(true,true,0,0,0,0);
    touch.pointer(0,1,.5f,.5f,100,state,false);
    auto sample=touch.sample(state,101,false,false);
    assert(sample.keys[90]&&sample.keys[16]&&sample.motion==1); ++checks;
    assert(!touch.set_mode(1)&&touch.active());
    touch.pointer(1,1,.55f,.5f,102,state,false);
    sample=touch.sample(state,103,false,false); assert(sample.motion==1&&sample.x>100); ++checks;
    touch.cancel_transient(); sample=touch.sample(state,104,false,false);
    assert(sample.keys[90]); no_motion(sample); ++checks;
    touch.controls(false,false,4,9,32767,0); sample=touch.sample(state,105,false,false);
    assert(sample.keys[88]&&sample.keys[27]); ++checks;
    touch.begin_session(); touch.controls(false,false,0,0,0,0); sample=touch.sample(state,106,false,false);
    no_motion(sample); ++checks;
    touch.controls(true,true,5,6,NAN,INFINITY); assert(touch.stick_x==0&&touch.stick_y==0);
    touch.reset(); sample=touch.sample(state,107,false,false); assert(sample.keys[90]); no_motion(sample); ++checks;
    touch.begin_session(); touch.set_mode(1); touch.pointer(0,2,.5f,.5f,200,state,false);
    assert(!touch.set_mode(1)&&touch.active()); assert(touch.set_mode(2)&&!touch.active()); ++checks;
#ifdef TH_DIALOGUE_CHOICES
    TouchState dialogue=state;dialogue.context=2;
    TouchState choice=dialogue;choice.choice=true;
    TouchController swipe;
    swipe.controls(true,false,0,0,0,0);
    for(float y:{.4f,.6f}){
        swipe.pointer(0,4,.5f,.5f,2000,choice,false);
        swipe.pointer(1,4,.5f,y,2010,choice,false);
        sample=swipe.sample(choice,2600,false,false);
        assert(sample.keys[y<.5f?38:40]&&!sample.keys[y<.5f?40:38]);
        assert(!sample.keys[17]&&!sample.keys[90]&&sample.motion);
        swipe.pointer(2,4,.5f,y,2610,choice,false);
        sample=swipe.sample(choice,2611,false,false);
        assert(!sample.keys[38]&&!sample.keys[40]&&!sample.keys[90]);++checks;
    }
    swipe.pointer(0,4,.5f,.5f,2700,dialogue,false);
    swipe.pointer(2,4,.5f,.5f,2710,dialogue,false);
    sample=swipe.sample(dialogue,2711,false,false);assert(sample.keys[90]);++checks;
    TouchController hold;
    hold.pointer(0,3,.5f,.5f,1000,dialogue,false);
    sample=hold.sample(dialogue,1499,false,false);assert(!sample.keys[17]&&!sample.keys[90]);
    sample=hold.sample(dialogue,1500,false,false);assert(sample.keys[17]&&!sample.keys[90]);
    hold.pointer(2,3,.5f,.5f,1501,dialogue,false);
    sample=hold.sample(dialogue,1502,false,false);assert(!sample.keys[17]&&!sample.keys[90]);++checks;
#endif
    MotionTrack v1;v1.begin(0,true,false,true);v1.record(0,true,1,2);const auto old=v1.trailer(TH_GAME);assert(!old.empty()&&MotionTrack::word(old.data()+old.size()-12)==1);
    MotionTrack loaded_v1;assert(loaded_v1.load(old.data(),old.size(),TH_GAME));loaded_v1.begin(0,false,true,false);float mx=0,my=0;MotionTrack::TouchPoint points[4]{};assert(loaded_v1.playback(0,mx,my)&&loaded_v1.replay_points(points,4)==0);++checks;
    MotionTrack v2;v2.begin(0,true,false,true);v2.touch_event(0,0,11,.25f,.5f);v2.record(0,true,1,2);v2.touch_event(0,1,11,.3f,.55f);v2.record(0,true,3,4);v2.touch_event(0,2,11,.35f,.6f);v2.record(0,true,5,6);v2.touch_event(0,1,99,.9f,.9f);v2.record(0,true,7,8);v2.touch_event(0,0,22,.7f,.2f);v2.record(0,true,9,10);v2.touch_cancel(0);v2.record(0,true,11,12);
    const auto extended=v2.trailer(TH_GAME);assert(!extended.empty()&&MotionTrack::word(extended.data()+extended.size()-12)==2);MotionTrack playback;assert(playback.load(extended.data(),extended.size(),TH_GAME));playback.begin(0,false,true,false);
    assert(playback.playback(0,mx,my)&&playback.replay_points(points,4)==1&&std::abs(points[0].x-.25f)<1e-6f);assert(playback.playback(0,mx,my)&&playback.replay_points(points,4)==1&&std::abs(points[0].x-.3f)<1e-6f);assert(playback.playback(0,mx,my)&&playback.replay_points(points,4)==1&&std::abs(points[0].x-.35f)<1e-6f);assert(playback.playback(0,mx,my)&&playback.replay_points(points,4)==0);assert(playback.playback(0,mx,my)&&playback.replay_points(points,4)==1&&points[0].id==22);
    playback.begin(1,false,true,false);assert(playback.replay_points(points,4)==1);playback.begin(0,false,true,false);assert(playback.replay_points(points,4)==0);playback.begin(0,false,true,false);for(int i=0;i<6;i++)playback.playback(0,mx,my);assert(playback.replay_points(points,4)==0);++checks;
    MotionTrack carry;carry.begin(0,true,false,true);carry.touch_event(0,0,31,.4f,.6f);carry.record(0,true,1,1);carry.begin(1,false,false,true);carry.record(1,true,2,2);const auto carried=carry.trailer(TH_GAME);MotionTrack direct;assert(direct.load(carried.data(),carried.size(),TH_GAME));direct.begin(1,false,true,false);assert(direct.playback(1,mx,my)&&direct.replay_points(points,4)==1&&points[0].id==31&&std::abs(points[0].x-.4f)<1e-6f);++checks;
    MotionTrack touch_only;touch_only.begin(0,true,false,true);touch_only.touch_event(0,0,41,.2f,.8f);touch_only.record(0,false,0,0);touch_only.touch_event(0,2,41,.2f,.8f);touch_only.record(0,false,0,0);const auto touch_only_bytes=touch_only.trailer(TH_GAME);assert(touch_only.used()&&!touch_only_bytes.empty()&&MotionTrack::word(touch_only_bytes.data()+touch_only_bytes.size()-12)==2);++checks;
    std::printf("Touch lifecycle: %u checks passed; mode idempotent, transient input cleared, fire toggle preserved\n",checks);
}
