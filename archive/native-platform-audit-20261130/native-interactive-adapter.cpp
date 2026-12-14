#include "Host.hpp"
#include <SDL3/SDL.h>
#include <nlohmann/json.hpp>
#include <cstdio>
#include <cstdlib>
#include <string>

extern "C" bool __real_SDL_PollEvent(SDL_Event*);
extern "C" const unsigned* th14_room_confirmed(unsigned);
extern "C" const unsigned* th14_room_rollback();
extern "C" const unsigned* th14_room_live_status();
extern "C" const float* th14_room_bullet_field();

namespace {
using Json=nlohmann::json;
SDL_Joystick* joystick=nullptr;
unsigned recorded=0,stalled=0,phase=0;
Uint64 phase_at=0,last_poll=0;
bool viewer=false,initialized=false;
int seat=0;
void key(SDL_Scancode code){
    SDL_Event event{};event.type=SDL_EVENT_KEY_DOWN;event.key.scancode=code;
    event.key.down=true;
    if(!SDL_PushEvent(&event)){std::fprintf(stderr,"FIXTURE_EVENT_ERROR %s\n",SDL_GetError());std::abort();}
}
void inspect(){
    if(!(SDL_WasInit(SDL_INIT_JOYSTICK)&SDL_INIT_JOYSTICK))return;
    if(!initialized){
        initialized=true;
        const auto* who=std::getenv("FIXTURE_SEAT");seat=who?std::atoi(who):0;viewer=seat==2;
        SDL_SetHint(SDL_HINT_JOYSTICK_ALLOW_BACKGROUND_EVENTS,"1");
        SDL_VirtualJoystickDesc desc{};SDL_INIT_INTERFACE(&desc);
        desc.type=SDL_JOYSTICK_TYPE_FLIGHT_STICK;desc.naxes=2;desc.nbuttons=6;
        desc.name="Native acceptance input";
        const auto id=SDL_AttachVirtualJoystick(&desc);
        joystick=id?SDL_OpenJoystick(id):nullptr;
        if(!joystick){std::fprintf(stderr,"FIXTURE_JOYSTICK_ERROR %s\n",SDL_GetError());std::abort();}
        std::printf("FIXTURE_JOYSTICK seat=%d id=%u\n",seat,id);
    }
    const auto now=SDL_GetTicksNS();if(now-last_poll<5'000'000)return;last_poll=now;
    const auto room=th11::desktop::room_status();
    if(!room.open)return;
    const auto frame=room.cursor;
    const bool shot=frame>=60&&(frame/19+seat)%3!=0;
    const bool slow=frame>=60&&(frame/37+seat)%2!=0;
    const auto axis=frame<60?0:(int((frame/43+seat)%3)-1)*24000;
    SDL_SetJoystickVirtualButton(joystick,0,shot);
    SDL_SetJoystickVirtualButton(joystick,2,slow);
    SDL_SetJoystickVirtualAxis(joystick,0,Sint16(axis));
    SDL_SetJoystickVirtualAxis(joystick,1,0);
    if(!viewer){
        if(const auto* rollback=th14_room_rollback()){
            while(recorded<rollback[1]){
                ++recorded;const auto* row=th14_room_confirmed(recorded);
                if(!row){std::printf("FIXTURE_MISSING_CONFIRMED %u\n",recorded);std::abort();}
                std::printf("FIXTURE_CONFIRMED");for(int i=0;i<8;++i)std::printf(" %u",row[i]);std::puts("");
            }
            if(frame>=120&&frame/90>stalled&&seat==1){
                stalled=frame/90;
                std::printf("FIXTURE_SLOW_CLIENT frame=%u delay_ms=90 corrections=%u combat=%u\n",frame,rollback[2],rollback[4]);
                SDL_Delay(90);
            }
            if(frame>=120&&frame%120<3)
                std::printf("FIXTURE_ROLLBACK %u %u %u %u %u %u\n",rollback[0],rollback[1],rollback[2],rollback[3],rollback[4],rollback[5]);
        }
        return;
    }
    const auto* raw=th14_room_spectator_state();
    const auto state=raw?Json::parse(raw,nullptr,false):Json();
    if(!state.is_object())return;
    const unsigned position=state.value("position",0u);
    if(phase==0&&position>=400){key(SDL_SCANCODE_F10);phase=1;phase_at=now;}
    else if(phase==1&&state.value("paused",false)&&now-phase_at>1'000'000'000){
        std::printf("FIXTURE_VIEW_PAUSED %s\n",raw);key(SDL_SCANCODE_F11);phase=2;phase_at=now;
    }else if(phase==2&&now-phase_at>1'000'000'000){
        std::printf("FIXTURE_VIEW_SEEK %s\n",raw);
        if(const auto* row=th14_room_live_status()){
            std::printf("FIXTURE_VIEW_STATE");for(int i=0;i<8;++i)std::printf(" %u",row[i]);std::puts("");
        }
        key(SDL_SCANCODE_F10);phase=3;phase_at=now;
    }else if(phase==3&&!state.value("paused",true)&&now-phase_at>600'000'000){
        std::printf("FIXTURE_VIEW_PLAY %s\n",raw);key(SDL_SCANCODE_F12);phase=4;phase_at=now;
    }else if(phase==4&&!state.value("seeking",true)&&state.value("following",false)){
        std::printf("FIXTURE_VIEW_LIVE %s\n",raw);phase=5;
    }
}
}

extern "C" bool __wrap_SDL_PollEvent(SDL_Event* event){inspect();return __real_SDL_PollEvent(event);}
