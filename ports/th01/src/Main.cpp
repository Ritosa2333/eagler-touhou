#include "Session.hpp"
#include "Content.hpp"
#include "Host.hpp"
#include <SDL3/SDL_main.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <climits>
#include <cstdio>
#include <memory>
#include <stdexcept>

namespace {
namespace pc98=eagler::pc98;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
constexpr bool coop=true;
#else
constexpr bool coop=false;
#endif
constexpr SDL_AudioSpec format{SDL_AUDIO_S16,2,44100};

unsigned Buttons(const pc98::Input& input,int seat,bool menu) {
    unsigned bits=0;
    auto bind=[&](SDL_Scancode scan,unsigned flag) { if (input.keys[scan]) bits|=flag; };
    if (!seat) {
        bind(SDL_SCANCODE_LEFT,1); bind(SDL_SCANCODE_RIGHT,2);
        bind(SDL_SCANCODE_Z,4); bind(SDL_SCANCODE_X,8); bind(SDL_SCANCODE_C,4096);
        bind(SDL_SCANCODE_UP,16); bind(SDL_SCANCODE_DOWN,32); bind(SDL_SCANCODE_RETURN,64);
        bind(SDL_SCANCODE_ESCAPE,128); bind(SDL_SCANCODE_AC_BACK,128); bind(SDL_SCANCODE_SPACE,menu?4:128);
    } else {
        bind(SDL_SCANCODE_A,1); bind(SDL_SCANCODE_D,2);
        bind(SDL_SCANCODE_J,4); bind(SDL_SCANCODE_K,8); bind(SDL_SCANCODE_L,4096);
        bind(SDL_SCANCODE_W,16); bind(SDL_SCANCODE_S,32); bind(SDL_SCANCODE_I,128);
    }
    if (auto* pad=input.pads[seat]) {
        auto down=[&](SDL_GamepadButton button) { return SDL_GetGamepadButton(pad,button); };
        const int x=SDL_GetGamepadAxis(pad,SDL_GAMEPAD_AXIS_LEFTX);
        const int y=SDL_GetGamepadAxis(pad,SDL_GAMEPAD_AXIS_LEFTY);
        if (x<-16384 || down(SDL_GAMEPAD_BUTTON_DPAD_LEFT)) bits|=1;
        if (x>16384 || down(SDL_GAMEPAD_BUTTON_DPAD_RIGHT)) bits|=2;
        if (down(SDL_GAMEPAD_BUTTON_SOUTH)) bits|=4;
        if (down(SDL_GAMEPAD_BUTTON_EAST)) bits|=8;
        if (down(SDL_GAMEPAD_BUTTON_WEST)) bits|=4096;
        if (y<-16384 || down(SDL_GAMEPAD_BUTTON_DPAD_UP)) bits|=16;
        if (y>16384 || down(SDL_GAMEPAD_BUTTON_DPAD_DOWN)) bits|=32;
        if (down(SDL_GAMEPAD_BUTTON_NORTH)) bits|=64;
        if (down(SDL_GAMEPAD_BUTTON_START)) bits|=128;
    }
    return bits;
}

class Effects {
    std::array<std::vector<Uint8>,18> sounds_;
    std::span<const Uint8> playing_;
    unsigned cursor_=0;
    int fractional_=0;
public:
    explicit Effects(const std::filesystem::path& root) {
        for (const auto id:{1,2,3,4,5,8,9,11,14,15,16,17}) {
            char name[16]; std::snprintf(name,sizeof(name),"sfx/%02d.wav",id);
            const auto path=(root/name).u8string();
            if (!std::filesystem::is_regular_file(path)) continue;
            SDL_AudioSpec audio{};
            Uint8 *bytes=nullptr,*samples=nullptr;
            Uint32 length=0;
            int size=0;
            if (!SDL_LoadWAV(reinterpret_cast<const char*>(path.c_str()),&audio,&bytes,&length))
                throw std::runtime_error(SDL_GetError());
            std::unique_ptr<void,decltype(&SDL_free)> source(bytes,SDL_free);
            if (length>INT_MAX || !SDL_ConvertAudioSamples(&audio,bytes,int(length),&format,&samples,&size))
                throw std::runtime_error(SDL_GetError());
            std::unique_ptr<void,decltype(&SDL_free)> converted(samples,SDL_free);
            sounds_[id].assign(samples,samples+size);
        }
    }

    void Render(th01::Core& game,bool paused,float gain,pc98::Audio& out) {
        const auto end=unsigned(game.Get(11));
        if (cursor_>end) cursor_=0;
        if (end-cursor_>128) cursor_=end-128;
        // Each new effect replaces the single PSG voice.
        for (;cursor_<end;++cursor_) {
            const auto id=game.Sound(cursor_);
            if (id<sounds_.size() && !sounds_[id].empty()) playing_=sounds_[id];
        }
        if (paused) playing_={};
        fractional_+=format.freq*440;
        const int bytes=std::min(int(playing_.size()),fractional_/24830*int(SDL_AUDIO_FRAMESIZE(format)));
        fractional_%=24830;
        out={playing_.data(),bytes,gain*.65f};
        playing_=playing_.subspan(bytes);
    }
};

class Player final : public pc98::Game {
    th01::Session session_;
    Effects audio_;
    std::optional<int> pointer_;
    float x_=0,y_=0,dx_=0,sensitivity_=1.5f,gain_=1;
    unsigned pulse_=0,bombs_=0,escapes_=0;
    bool begin_=false,playing_=false;
public:
    Player(const std::filesystem::path& root,const std::filesystem::path& saves)
        : session_(root,saves,coop), audio_(root) {}
    void SetVolumes(int,int effects) override { gain_=std::clamp(effects,0,100)/100.f; }
    void Cancel() override { pointer_.reset(); begin_=false; pulse_=0; dx_=0; }
    void Pointer(int type,int id,float x,float y) override {
        if (type==0) {
            if (pointer_) { pulse_|=playing_?8:128; return; }
            pointer_=id;
            x_=x; y_=y; dx_=0; begin_=true;
            if (playing_) pulse_|=4;
        }
        if (pointer_!=id) return;
        if (type==1 && playing_) {
            dx_+=(x-x_)*640*16*sensitivity_;
            x_=x;
        }
        if (type==2) {
            if (!playing_) {
                const auto dx=x-x_,dy=y-y_;
                if (std::max(std::abs(dx),std::abs(dy))<.05f) pulse_|=4;
                else if (std::abs(dx)>std::abs(dy)) pulse_|=dx<0?1:2;
                else pulse_|=dy<0?16:32;
            }
            pointer_.reset();
            dx_=0;
        }
    }
    bool Advance(const pc98::Input& input,pc98::Audio& output) override {
        const bool playing=session_.Playing();
        if (playing!=playing_) {
            playing_=playing;
            begin_=pointer_.has_value();
            dx_=0;
        }
        unsigned first=Buttons(input,0,session_.Paused())|pulse_;
        pulse_=0;
        sensitivity_=input.sensitivity;
        if (input.touch) {
            if (input.bombs!=bombs_) first|=playing?4096:8;
            if (input.escapes!=escapes_) first|=128;
            if (input.focus) first|=32768;
            if (input.joystickX<0) first|=1;
            if (input.joystickX>0) first|=2;
            if (input.joystickY<0) first|=16;
            if (input.joystickY>0) first|=32;
        }
        bombs_=input.bombs;
        escapes_=input.escapes;
        if (playing && (input.touch?input.fire:pointer_.has_value())) first|=4;
        if (playing && pointer_) {
            const auto delta=int(std::clamp(dx_,-8192.f,8191.f));
            first=(first&~3u)|(1u<<30)|(begin_?1u<<31:0)|((unsigned(delta)&16383)<<16);
            dx_-=delta;
            begin_=false;
        }
        session_.Advance(first,coop?Buttons(input,1,false):0);
        audio_.Render(session_.Game(),session_.Paused(),gain_,output);
        return true;
    }
    const void* Pixels(bool) override { return session_.Pixels(); }
};
}

int main(int argc,char** argv) {
    pc98::Options options;
    if (!pc98::ParseOptions(options,argc,argv)) {
        std::fprintf(stderr,"th01 --content DIRECTORY_OR_DATA [--archive FILE] [--save DIRECTORY] "
                            "[--no-music] [--no-vsync] [--fullscreen]\n");
        return 2;
    }
    if (!SDL_Init(SDL_INIT_VIDEO|SDL_INIT_GAMEPAD)) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot open SDL: %s",SDL_GetError());
        return 1;
    }
    SDL_InitSubSystem(SDL_INIT_AUDIO);
    wasm_rt_init();
    int result=1;
    try {
        pc98::ResolvePaths(options,coop?"th01mp":"th01");
        pc98::Content content;
        const auto root=content.Open(options.archive.empty()?options.content:options.archive,"th01","");
        Player game(root,options.save);
        pc98::Run(game,options,{coop?"Touhou 01 - Co-op":"Touhou 01",440.0/24830,format});
        result=0;
    } catch (const std::exception& error) { SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",error.what()); }
    wasm_rt_free();
    SDL_Quit();
    return result;
}
