#include "Application.hpp"
#include <eagler/input/BrowserGamepad.hpp>
#include "../../../portable/sdl/FrameCadence.hpp"
#include <SDL3/SDL.h>
#include <emscripten.h>
#include <algorithm>
#include <cmath>
namespace th075::sdl {
std::unique_ptr<Application> app;
struct Key{const char* code;const char* sdl;u32 scan,vk;bool hosted=false;SDL_Scancode native=SDL_SCANCODE_UNKNOWN;};
#include "../../../portable/input/KeyboardMap.inc"
std::array<ControlCounts,2> controlCounts;std::array<i32,2> cancelCounts{};
touhou::sdl::FrameCadence cadence;bool suspended=false;double previous=-1;u8 touchButtons=0,mappedButtons=0;float stickX=0,stickY=0;bool touchEnabled=true,touchEscape=false;SDL_Gamepad* joystick=nullptr;bool musicEnabled=true;
void clear_inputs(){for(auto& k:keyboard_map)k.hosted=false;for(auto& c:controlCounts)c.clear();cancelCounts.fill(0);SDL_ResetKeyboard();touchButtons=mappedButtons=0;stickX=stickY=0;touchEscape=false;}
u8 stick_held(float x,float y){if(x*x+y*y<.04f)return 0;const double angle=std::atan2(double(y),double(x));const int sector=int(std::floor((angle+3.141592653589793/8)/(3.141592653589793/4)))&7;constexpr u8 dirs[8]{2,10,8,9,1,5,4,6};return dirs[sector];}
BattleSystemInput sample(){
    BattleSystemInput input;
    SDL_Event event;
    while (SDL_PollEvent(&event)) {
        if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST) clear_inputs();
        if (event.type == SDL_EVENT_GAMEPAD_ADDED && !joystick)
            joystick = SDL_OpenGamepad(event.gdevice.which);
        if (event.type == SDL_EVENT_GAMEPAD_REMOVED && joystick &&
            SDL_GetGamepadID(joystick) == event.gdevice.which) {
            SDL_CloseGamepad(joystick);
            joystick = nullptr;
        }
    }

    const auto* keys = SDL_GetKeyboardState(nullptr);
    const bool hosted = EM_ASM_INT({return !!Module.resetBrowserKeyboard;});
    for (const auto& key : keyboard_map) {
        if (key.scan < 256 && (key.hosted ||
            (!hosted && key.native != SDL_SCANCODE_UNKNOWN && keys[key.native])))
            input.keys[key.scan] = 128;
    }

    const int mappedPad = eagler::input::BrowserGamepadState();
    u8 padHeld = 0;
    if (mappedPad >= 0) {
        // Launcher action indices in the fighter's Left, Right, Up, Down, A, B, C, D order.
        constexpr unsigned actions[] = {6, 7, 4, 5, 0, 1, 10, 2};
        for (unsigned i = 0; i < 8; ++i)
            if (mappedPad & (1 << actions[i])) padHeld |= u8(1u << i);
        if (mappedPad & (1 << 3)) input.keys[1] = 128;
    } else if (joystick) {
        const float x = SDL_GetGamepadAxis(joystick, SDL_GAMEPAD_AXIS_LEFTX) / 32767.f;
        const float y = SDL_GetGamepadAxis(joystick, SDL_GAMEPAD_AXIS_LEFTY) / 32767.f;
        padHeld = stick_held(x, y);
        constexpr SDL_GamepadButton buttons[] = {
            SDL_GAMEPAD_BUTTON_DPAD_LEFT, SDL_GAMEPAD_BUTTON_DPAD_RIGHT,
            SDL_GAMEPAD_BUTTON_DPAD_UP, SDL_GAMEPAD_BUTTON_DPAD_DOWN,
            SDL_GAMEPAD_BUTTON_SOUTH, SDL_GAMEPAD_BUTTON_EAST,
            SDL_GAMEPAD_BUTTON_WEST, SDL_GAMEPAD_BUTTON_NORTH,
        };
        for (unsigned i = 0; i < 8; ++i)
            if (SDL_GetGamepadButton(joystick, buttons[i])) padHeld |= u8(1u << i);
        if (SDL_GetGamepadButton(joystick, SDL_GAMEPAD_BUTTON_START)) input.keys[1] = 128;
    }
    if (touchEnabled && touchEscape) input.keys[1] = 128;
    const u8 active = app->selection.activePlayer < 2 ? app->selection.activePlayer : 0;
    // The launcher maps Pause to Escape. Character select reads the ninth
    // player button instead. B still backs out of the current selection.
    const bool selectionMenu = app->current_scene() == 3 &&
        (app->selection.mode != GameMode::Story || app->progress.stages() > 0);
    const bool pause = selectionMenu && (input.keys[88] || input.keys[1]);
    if (selectionMenu) input.keys[1] = 0;
    for (u8 side = 0; side < 2; ++side) {
        u8 held = 0;
        const auto& mapping = app->settings.mappings[side];
        for (u8 i = 0; i < 8; ++i)
            if (mapping.bindings[i] < 256 && input.keys[mapping.bindings[i]])
                held |= u8(1u << i);
        if (side == active) {
            held |= mappedButtons | padHeld;
            if (touchEnabled) held |= touchButtons | stick_held(stickX, stickY);
        }
        controlCounts[side].from_held(held);
        input.players[side] = controlCounts[side];
        const bool cancel = (side == active && pause) ||
            (mapping.bindings[8] < 256 && input.keys[mapping.bindings[8]]);
        cancelCounts[side] = cancel ? increment_wrapped(cancelCounts[side], 1) : 0;
        input.cancel[side] = cancelCounts[side];
    }
    return input;
}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE int th075_initialize(unsigned scale){using namespace th075::sdl;if(!app)app=std::make_unique<Application>();app->audio.musicEnabled=musicEnabled;if(!app->initialize(scale))return 0;for(auto& k:keyboard_map)k.native=SDL_GetScancodeFromName(k.sdl);SDL_InitSubSystem(SDL_INIT_GAMEPAD);int count=0;auto* ids=SDL_GetGamepads(&count);if(count)joystick=SDL_OpenGamepad(ids[0]);SDL_free(ids);return 1;}
EMSCRIPTEN_KEEPALIVE const char* th075_error(){return th075::sdl::app?th075::sdl::app->error.c_str():"Application not initialized";}
EMSCRIPTEN_KEEPALIVE unsigned th075_frame(){return th075::sdl::app?th075::sdl::app->frame:0;}
EMSCRIPTEN_KEEPALIVE unsigned th075_phase(){return th075::sdl::app?th075::sdl::app->phase():0;}
EMSCRIPTEN_KEEPALIVE unsigned th075_scene(){return th075::sdl::app?th075::sdl::app->current_scene():255;}
EMSCRIPTEN_KEEPALIVE int th075_tick(double timestamp){using namespace th075::sdl;if(!app||suspended)return 1;const double delta=previous<0?1./60.:(timestamp-previous)/1000.;previous=timestamp;const auto ticks=cadence.advance(delta);app->graphics.renderer.defer=true;bool ok=true;for(unsigned n=0;n<ticks&&ok;n++)ok=app->tick(sample(),unsigned(timestamp));app->graphics.renderer.commit();app->graphics.renderer.defer=false;app->audio.pump();return ok?1:0;}
EMSCRIPTEN_KEEPALIVE void th075_key(unsigned scan,unsigned down){
    using namespace th075::sdl;
    // The managed shell reserves 256..263 for Launcher actions. Keep imported
    // DirectInput bindings and native player-two keys in the original range.
    if(scan>=256&&scan<264){const auto bit=1u<<(scan-256);mappedButtons=down?mappedButtons|bit:mappedButtons&~bit;return;}
    for(auto& k:keyboard_map)if(k.scan==scan)k.hosted=down!=0;
}
EMSCRIPTEN_KEEPALIVE void th075_keys_clear(){th075::sdl::clear_inputs();}
EMSCRIPTEN_KEEPALIVE void th075_loop_pause(unsigned on){using namespace th075::sdl;suspended=on!=0;previous=-1;cadence.reset();clear_inputs();if(app)app->audio.suspend(suspended);}
EMSCRIPTEN_KEEPALIVE void th075_touch_controls(unsigned enabled,unsigned a,unsigned b,unsigned c,unsigned d,unsigned pause){using namespace th075::sdl;touchEnabled=enabled!=0;touchButtons=unsigned(a!=0)*16|unsigned(b!=0)*32|unsigned(c!=0)*64|unsigned(d!=0)*128;touchEscape=pause!=0;}
EMSCRIPTEN_KEEPALIVE void th075_touch_stick(float x,float y){using namespace th075::sdl;stickX=std::isfinite(x)?std::clamp(x/32767.f,-1.f,1.f):0;stickY=std::isfinite(y)?std::clamp(y/32767.f,-1.f,1.f):0;}
EMSCRIPTEN_KEEPALIVE int th075_validate_file(unsigned kind,const unsigned char* data,unsigned size){if(kind==0){th075::GameProfile p;return p.load(data,size);}if(kind==1){th075::ReplayFile r;return r.load(data,size)&&!r.rounds.empty();}if(kind==2){th075::GameSettings s;return s.load(data,size);}return 0;}
EMSCRIPTEN_KEEPALIVE int th075_save_scores(){using namespace th075::sdl;return app&&app->save_scores();}
EMSCRIPTEN_KEEPALIVE int th075_save_replay(unsigned slot,const char* name){using namespace th075::sdl;return app&&app->save_replay(slot,name);}
EMSCRIPTEN_KEEPALIVE int th075_return_title(){using namespace th075::sdl;return app&&app->return_title();}
EMSCRIPTEN_KEEPALIVE int th075_pause(){using namespace th075::sdl;if(!app||!app->battle)return 0;app->battle->progress.paused=true;return 1;}
EMSCRIPTEN_KEEPALIVE int th075_resume(){using namespace th075::sdl;if(!app||!app->battle)return 0;app->battle->progress.paused=false;return 1;}
EMSCRIPTEN_KEEPALIVE int th075_restart(){using namespace th075::sdl;return app&&app->restart();}
EMSCRIPTEN_KEEPALIVE void th075_music_enabled(unsigned on){using namespace th075::sdl;musicEnabled=on!=0;if(app)app->audio.musicEnabled=musicEnabled;}
EMSCRIPTEN_KEEPALIVE void th075_touch_cancel(){using namespace th075::sdl;touchButtons=0;stickX=stickY=0;touchEscape=false;}
EMSCRIPTEN_KEEPALIVE const unsigned* th075_audio_statistics(){using namespace th075::sdl;return app?app->audio.statistics():nullptr;}
EMSCRIPTEN_KEEPALIVE void th075_audio_close(){using namespace th075::sdl;if(app)app->audio.close();}
}

#include "ReplayPlayback.hpp"
