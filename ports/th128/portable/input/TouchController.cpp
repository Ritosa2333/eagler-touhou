#include <eagler/input/DialogueGesture.hpp>
#include "game/PlayerRules.hpp"
#include <algorithm>
#include <cmath>
#include <emscripten/emscripten.h>
#include <map>

// This instance belongs to the device, not to a rollback checkpoint or a stage.
namespace {
using namespace th128::player;
enum Context { Menu, Game, Dialogue, Replay };
enum Mode { Direct=1, Unlimited, Analog, Stick };
enum Event { Down, Move, Up, Cancel };
constexpr int Escape=256;
struct Point { double x,y,start; bool moved=false,bomb=false; };
struct Drag { int id; double x,y,tx,ty; bool active=false,blocked=false,dirty=false; };
struct Tap { double x,y,time; bool armed=false; };
struct MenuGesture { double x,y,start; bool used=false,multiple=false; };
struct Result { int held,pressed,mode,x,y; } result;
std::map<int,Point> fingers;
eagler::input::DialogueGesture dialogue;
Drag drag{},released{};
Tap tap{};
MenuGesture menu{};
int context=Replay,mode=Direct,px=0,py=0,pending=0,stickX=0,stickY=0;
int bombSerial=0,escapeSerial=0;
bool ready=false,twoFinger=true,doubleTap=false,focus=false,fire=false;
double sensitivity=1;
bool focused(){return focus||(twoFinger&&fingers.size()>=2);}
void clear(){
    fingers.clear();dialogue.clear();drag={};released={};tap={};menu={};pending=0;
}
int directions(){
    return (stickX < -8191?LeftKey:stickX > 8191?RightKey:0)|
           (stickY < -8191?UpKey:stickY > 8191?DownKey:0);
}
void drop(int id){
    if(!fingers.erase(id))return;
    dialogue.erase(id);tap={};menu.used=true;
    if(drag.active&&drag.id==id)drag={};
}
}

extern "C" {
EMSCRIPTEN_KEEPALIVE void touch_cancel(){clear();focus=false;stickX=stickY=0;}
EMSCRIPTEN_KEEPALIVE void touch_config(int movement,int gain,int two,int bomb){
    if(movement!=mode)touch_cancel();
    mode=movement;sensitivity=std::clamp(gain,100,300)/100.;twoFinger=two;doubleTap=bomb;
}
EMSCRIPTEN_KEEPALIVE void touch_sync(int next,int changed,int canMove,int x,int y){
    px=x;py=y;ready=canMove;
    if(changed==2)clear();
    else if(changed||context!=next){
        dialogue.clear();tap={};menu={};released={};pending=0;
        if(changed&&drag.active){drag.tx=x;drag.ty=y;drag.blocked=!ready;drag.dirty=false;}
    }
    context=next;
    if(!ready&&drag.active)drag.blocked=true;
}
EMSCRIPTEN_KEEPALIVE void touch_controls(int shoot,int slow,int bomb,int escape,int x,int y){
    if((context==Game||context==Menu)&&bomb>bombSerial)pending|=BombKey;
    if(context!=Replay&&escape>escapeSerial)pending|=Escape;
    bombSerial=bomb;escapeSerial=escape;fire=shoot;focus=slow;stickX=x;stickY=y;
}
EMSCRIPTEN_KEEPALIVE int touch_focus(){return focused();}
EMSCRIPTEN_KEEPALIVE int touch_dragging(){return drag.active&&!drag.blocked;}
// Pause is negotiated outside the co-op simulation and must work without a tick.
EMSCRIPTEN_KEEPALIVE int touch_take_escape(){const int edge=pending&Escape;pending&=~Escape;return edge;}
EMSCRIPTEN_KEEPALIVE void touch_pointer(int type,int id,double x,double y,double now,int keySlow){
    if(context==Replay)return;
    if(type==Cancel){drop(id);return;}
    const auto time=static_cast<std::uint64_t>(now);
    if(type==Down){
        drop(id);
        auto& point=fingers[id];point={x,y,now};
        if(fingers.size()>=4){clear();pending=Escape;return;}
        if(context==Menu){
            if(fingers.size()==1)menu={x,y,now};else menu.multiple=true;
            return;
        }
        if(context==Dialogue)dialogue.begin(id,x,y,time);
        if(context==Game&&doubleTap&&tap.armed&&now-tap.time<=320&&std::hypot(x-tap.x,y-tap.y)<=38.4){
            pending|=BombKey;tap={};point.bomb=true;return;
        }
        tap={};
        if(!drag.active&&mode<=Unlimited){
            drag={id,x,y,double(px),double(py),true,!ready};released={};
        }
        return;
    }
    const auto it=fingers.find(id);if(it==fingers.end())return;
    auto& point=it->second;
    point.moved|=std::hypot(x-point.x,y-point.y)>24;
    if(context==Menu){
        const double dx=x-menu.x,dy=y-menu.y;
        if(!menu.used&&!menu.multiple&&(std::abs(dx)>24||std::abs(dy)>24)){
            pending|=std::abs(dx)>std::abs(dy)?(dx>0?RightKey:LeftKey):(dy>0?DownKey:UpKey);
            menu.used=true;
        }
        if(type==Up){
            fingers.erase(it);
            if(fingers.empty()&&!menu.used&&now-menu.start<500)pending|=menu.multiple?BombKey:ShootFreezeKey;
        }
        return;
    }
    if(context==Dialogue)dialogue.move(id,x,y);
    if(drag.active&&drag.id==id){
        if(drag.blocked){drag.tx=px;drag.ty=py;drag.blocked=!ready;}
        else if(x!=drag.x||y!=drag.y){
            const double ratio=mode==Direct&&(focused()||keySlow)?double(FocusedCardinalRaw)/NormalCardinalRaw:1.;
            const double gain=RawUnitsPerPixel*sensitivity*ratio;
            drag.tx=std::clamp<double>(drag.tx+(x-drag.x)*gain,MinimumHorizontalRaw,MaximumHorizontalRaw);
            drag.ty=std::clamp<double>(drag.ty+(y-drag.y)*gain,MinimumVerticalRaw,MaximumVerticalRaw);
            drag.dirty=true;
        }
        drag.x=x;drag.y=y;
    }
    if(type!=Up)return;
    const bool confirm=context==Dialogue&&dialogue.end(id,x,y,time);
    if(confirm)pending|=ShootFreezeKey;
    if(drag.active&&drag.id==id){
        if(!confirm&&ready&&drag.dirty)released=drag;
        drag={};
    }
    if(context==Game&&doubleTap&&!point.bomb&&!point.moved&&now-point.start<=220)tap={x,y,now,true};
    fingers.erase(it);
}
EMSCRIPTEN_KEEPALIVE const Result* touch_sample(double now,int arrows,int preview,int keySlow){
    result={};
    if(preview){
        if(!arrows&&ready&&touch_dragging()){
            double dx=int(drag.tx)-px,dy=int(drag.ty)-py;
            const double speed=focused()||keySlow?FocusedCardinalRaw:NormalCardinalRaw;
            const auto length=std::hypot(dx,dy);
            if(mode==Direct&&length>speed){dx*=speed/length;dy*=speed/length;}
            result={0,0,mode,int(dx),int(dy)};
        }
        return &result;
    }
    result.held=result.pressed=pending;pending=0;
    if(context==Menu)result.held|=directions();
    else if(context!=Replay){
        if(context==Game&&fire)result.held|=ShootFreezeKey;
        if(focused())result.held|=FocusKey;
        if(context==Dialogue&&dialogue.skip(static_cast<std::uint64_t>(now)))result.held|=RapidKey;
        if(arrows)drag={};
        if(ready&&!arrows){
            auto& d=drag.active?drag:released;
            if(d.active){
                if(d.blocked){d.tx=px;d.ty=py;d.blocked=false;}
                result.mode=mode;result.x=int(d.tx);result.y=int(d.ty);d.dirty=false;
            }else if(mode==Analog&&(stickX||stickY)){
                result.mode=Analog;result.x=stickX;result.y=stickY;
            }else if(mode==Stick)result.held|=directions();
        }
    }
    released={};return &result;
}
}
