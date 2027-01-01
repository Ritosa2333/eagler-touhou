#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <set>
#include <eagler/input/DialogueGesture.hpp>
// Shared gesture policy, adapted from eagler-th07 Touch.cpp (CC0). Only the
// adapter supplies game state and consumes movement; no score or stage rule
// lives here. The original 60Hz game determines the actual movement distance.
namespace touhou::input {
struct TouchState {
    int context=0,instance=0;
    bool ready=false,choice=false;
    float x=0,y=0,fast=0,slow=0,min_x=0,min_y=0,max_x=640,max_y=480;
    // Keep optional flags after the positional fields used by TH12.
    // A replacement player can appear without changing the stage instance.
    // Other movement locks (dialogue, deathbomb window) retain the drag target.
    bool respawning=false;
};
struct TouchSample {bool keys[256]{};int motion=0;float x=0,y=0;};
class TouchController {
    struct Gesture {bool active=false;int id=0,count=0;float x=0,y=0,last_x=0,last_y=0;std::uint64_t start=0;bool ignore_tap=false;};
    Gesture menu,tap;eagler::input::DialogueGesture dialogue;std::set<int> fingers;int primary=0,instance=0,context=-1;
    enum class MotionBlock : std::uint8_t { Clear, Temporary, Respawn };
    MotionBlock block=MotionBlock::Clear;
    bool dragging=false,tap_armed=false,tap_moved=false;float previous_x=0,previous_y=0,target_x=0,target_y=0,tap_x=0,tap_y=0;
    std::uint64_t tap_time=0;int confirm_ticks=0,bomb_ticks=0,escape_ticks=0;std::uint32_t bomb_serial=0,escape_serial=0;
    void anchor_motion(const TouchState& s){
        target_x=std::clamp(s.x,s.min_x,s.max_x);
        target_y=std::clamp(s.y,s.min_y,s.max_y);
        instance=s.instance;
    }
    // A move event may precede the first sample after respawn. Count its
    // displacement from the last finger position observed during the lock.
    bool sync_drag(const TouchState& s){
        if(!s.ready){
            if(s.respawning)block=MotionBlock::Respawn;
            else if(block==MotionBlock::Clear)block=MotionBlock::Temporary;
            return false;
        }
        if(block==MotionBlock::Clear)return true;
        const bool respawn=block==MotionBlock::Respawn;
        const bool same_instance=instance==s.instance;
        block=MotionBlock::Clear;
        if(respawn||!same_instance)anchor_motion(s);
        return respawn&&same_instance;
    }
    void sync_context(const TouchState& s){
        if(context==s.context)return;
        if((context==1||context==2)&&(s.context==1||s.context==2)){
            dialogue.clear();tap={};tap_armed=false;confirm_ticks=0;
        }else {cancel();confirm_ticks=bomb_ticks=escape_ticks=0;}
        context=s.context;
    }
public:
    bool enabled=true,unlimited=false,fire=false,focus=false,two_finger=false,double_tap=false;
    float sensitivity=1,stick_x=0,stick_y=0;int mode=0;
    void clear_motion(){dragging=false;block=MotionBlock::Clear;primary=instance=0;}
    // An interrupted contact cannot end a tap or release a different drag.
    void cancel_pointer(int id){
        if(!fingers.erase(id))return;
        if(primary==id)clear_motion();
        if(tap.active&&tap.id==id)tap={};
        dialogue.erase(id);
        if(menu.active){
            if(menu.id==id)menu={};
            else if(menu.count>1){--menu.count;menu.ignore_tap=true;}
        }
    }
    void cancel(){clear_motion();fingers.clear();menu={};dialogue.clear();tap={};tap_armed=false;}
    // Clear input owned by a transient browser gesture. The fire button is a
    // launcher toggle and deliberately survives focus loss/runtime cleanup.
    void cancel_transient(){cancel();focus=false;stick_x=stick_y=0;confirm_ticks=bomb_ticks=escape_ticks=0;}
    // Reset is used by keyboard-clear/visibility cleanup and must not make the
    // next controls snapshot look like a new bomb/escape serial stream.
    void reset(){cancel_transient();}
    // A newly opened Runtime starts with the launcher serial baseline. This is
    // intentionally separate from reset(), which also runs on blur.
    void begin_session(){reset();bomb_serial=escape_serial=0;}
    // Runtime configuration is allowed to repeat. Only a real movement-mode
    // change invalidates the active gesture and its transient controls.
    bool set_mode(int value){if(mode==value)return false;mode=value;cancel_transient();return true;}
    void controls(bool shoot,bool slow,std::uint32_t bomb,std::uint32_t escape,float x,float y){fire=shoot;focus=slow;const auto axis=[](float value){return std::isfinite(value)?std::clamp(value/32767.f,-1.f,1.f):0.f;};stick_x=axis(x);stick_y=axis(y);if(bomb!=bomb_serial){bomb_ticks=3;bomb_serial=bomb;}if(escape!=escape_serial){escape_ticks=3;escape_serial=escape;}}
    void pointer(int type,int id,float x,float y,std::uint64_t now,const TouchState& s,bool key_slow){
        if(!enabled)return;sync_context(s);const float px=x*640,py=y*480;
        if(type==0&&fingers.count(id)){fingers.erase(id);if(primary==id)clear_motion();if(menu.id==id)menu={};dialogue.erase(id);}
        if(type==2){fingers.erase(id);
            if(s.context==2&&dialogue.end(id,px,py,now,s.choice))confirm_ticks=3;else dialogue.erase(id);
            if(menu.active&&(menu.id==id||menu.count>=2)){if(!menu.ignore_tap&&std::abs(menu.last_x-menu.x)<=24&&std::abs(menu.last_y-menu.y)<=24){if(menu.count>=2)escape_ticks=3;else confirm_ticks=3;}menu={};}
            if(tap.active&&tap.id==id){const float dx=px-tap.x,dy=py-tap.y;tap_armed=double_tap&&s.context==1&&now-tap.start<=220&&!tap_moved&&dx*dx+dy*dy<=576;tap_x=px;tap_y=py;tap_time=now;tap={};}
            if(primary==id)clear_motion();return;
        }
        if(type==0){fingers.insert(id);if(s.context==2)dialogue.begin(id,px,py,now);if(s.context!=1&&s.context!=2){tap_armed=false;if(!menu.active)menu={true,id,1,px,py,px,py,now};else menu.count++;return;}
            if(fingers.size()>=4){escape_ticks=3;cancel();return;}const float dx=px-tap_x,dy=py-tap_y;
            if(s.context==1&&double_tap&&tap_armed&&now-tap_time<=320&&dx*dx+dy*dy<=38.4f*38.4f){bomb_ticks=3;tap_armed=false;tap={};return;}
            tap_armed=false;if(s.context==1&&double_tap){tap={true,id,1,px,py,px,py,now};tap_moved=false;}
            if(!s.ready||mode>=2||dragging)return;dragging=true;primary=id;previous_x=x;previous_y=y;anchor_motion(s);return;
        }
        if(s.context==2)dialogue.move(id,px,py,s.choice);
        if(menu.active&&menu.id==id){menu.last_x=px;menu.last_y=py;return;}
        if(tap.active&&tap.id==id){const float dx=px-tap.x,dy=py-tap.y;if(dx*dx+dy*dy>576)tap_moved=true;}
        if(id==primary){if(!dragging||(s.context!=1&&s.context!=2)||mode>=2){clear_motion();return;}
            if(!sync_drag(s)){previous_x=x;previous_y=y;return;}
            if(instance!=s.instance){previous_x=x;previous_y=y;anchor_motion(s);return;}
            const bool slow=focus||(two_finger&&fingers.size()>1)||key_slow;const float scale=!unlimited&&slow&&s.fast?s.slow/s.fast:1;
            target_x=std::clamp(target_x+std::clamp((x-previous_x)*640,-640.f,640.f)*sensitivity*scale,s.min_x,s.max_x);
            target_y=std::clamp(target_y+std::clamp((y-previous_y)*480,-480.f,480.f)*sensitivity*scale,s.min_y,s.max_y);previous_x=x;previous_y=y;
        }
    }
    TouchSample sample(const TouchState& s,std::uint64_t now,bool key_slow,bool arrows){
        TouchSample out;sync_context(s);if(arrows)clear_motion();
        if(dragging)sync_drag(s);
        if(confirm_ticks>0){out.keys[90]=true;--confirm_ticks;}if(escape_ticks>0){out.keys[27]=true;--escape_ticks;}
        // Actions remain available while movement is blocked (deathbomb).
        // Consume the pulse every tick so a late press cannot wait for respawn.
        const bool bomb=bomb_ticks>0;if(bomb_ticks>0)--bomb_ticks;
        if(!enabled)return out;
        if(s.context==2){if(s.choice){const int key=dialogue.navigate();if(key)out.keys[key]=true;}
            else if(dialogue.skip(now))out.keys[17]=true;}
        if(s.context!=1&&menu.active){const float dx=menu.last_x-menu.x,dy=menu.last_y-menu.y;if(std::abs(dx)>24||std::abs(dy)>24){if(std::abs(dx)>std::abs(dy))out.keys[dx>0?39:37]=true;else out.keys[dy>0?40:38]=true;}}
        if(s.context==1||s.context==2){out.keys[90]=(s.context==1&&fire)||out.keys[90];out.keys[16]=focus||(two_finger&&fingers.size()>1);out.keys[88]=s.context==1&&bomb;
          if(s.ready){
            if(!arrows&&mode==3&&(stick_x||stick_y)){const float speed=key_slow||out.keys[16]?s.slow:s.fast;out.motion=1;out.x=s.x+stick_x*speed;out.y=s.y+stick_y*speed;}
            else if(mode>=2){out.keys[37]=out.keys[37]||stick_x<-.25f;out.keys[39]=out.keys[39]||stick_x>.25f;out.keys[38]=out.keys[38]||stick_y<-.25f;out.keys[40]=out.keys[40]||stick_y>.25f;}
            if(dragging&&instance==s.instance){out.motion=unlimited?2:1;out.x=target_x;out.y=target_y;}
          }
        }else if(s.context!=3){out.keys[37]=out.keys[37]||stick_x<-.25f;out.keys[39]=out.keys[39]||stick_x>.25f;out.keys[38]=out.keys[38]||stick_y<-.25f;out.keys[40]=out.keys[40]||stick_y>.25f;}
        return out;
    }
    int current_context()const{return context;}bool active()const{return dragging;}
};
}
