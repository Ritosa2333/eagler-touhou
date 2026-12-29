#include "Disk.hpp"
#include "Machine.hpp"
#include "Host.hpp"
#include <SDL3/SDL_main.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <stdexcept>

namespace {
namespace pc98=eagler::pc98;
namespace fs=std::filesystem;
constexpr double tick=9328./526315;

#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
constexpr bool cooperative=true;
constexpr char gameId[]="th04mp";
#else
constexpr bool cooperative=false;
constexpr char gameId[]="th04";
#endif

unsigned Buttons(const pc98::Input& input,unsigned seat) {
    unsigned value=0;
    constexpr SDL_Scancode first[]{SDL_SCANCODE_UP,SDL_SCANCODE_DOWN,SDL_SCANCODE_LEFT,SDL_SCANCODE_RIGHT,
        SDL_SCANCODE_X,SDL_SCANCODE_Z,SDL_SCANCODE_LSHIFT,SDL_SCANCODE_ESCAPE,SDL_SCANCODE_RETURN};
    constexpr SDL_Scancode second[]{SDL_SCANCODE_W,SDL_SCANCODE_S,SDL_SCANCODE_A,SDL_SCANCODE_D,
        SDL_SCANCODE_L,SDL_SCANCODE_J,SDL_SCANCODE_K};
    const auto* keys=seat?second:first;
    for (unsigned i=0;i<(seat?std::size(second):std::size(first));++i) if (input.keys[keys[i]]) value|=1u<<i;
    if (!seat && input.keys[SDL_SCANCODE_RSHIFT]) value|=64;
    if (!seat && input.keys[SDL_SCANCODE_AC_BACK]) value|=128;
    if (auto* pad=input.pads[seat]) {
        constexpr SDL_GamepadButton buttons[]{SDL_GAMEPAD_BUTTON_DPAD_UP,SDL_GAMEPAD_BUTTON_DPAD_DOWN,
            SDL_GAMEPAD_BUTTON_DPAD_LEFT,SDL_GAMEPAD_BUTTON_DPAD_RIGHT,SDL_GAMEPAD_BUTTON_EAST,SDL_GAMEPAD_BUTTON_SOUTH,
            SDL_GAMEPAD_BUTTON_LEFT_SHOULDER,SDL_GAMEPAD_BUTTON_START,SDL_GAMEPAD_BUTTON_NORTH};
        for (unsigned i=0;i<std::size(buttons);++i) if (SDL_GetGamepadButton(pad,buttons[i])) value|=1u<<i;
        const int x=SDL_GetGamepadAxis(pad,SDL_GAMEPAD_AXIS_LEFTX),y=SDL_GetGamepadAxis(pad,SDL_GAMEPAD_AXIS_LEFTY);
        if (x<-16384) value|=4;
        if (x>16384) value|=8;
        if (y<-16384) value|=1;
        if (y>16384) value|=2;
    }
    return value;
}

class Player final : public pc98::Game {
    th04::Machine machine_{cooperative};
    Th04Frame frame_{};
    static inline const std::array<std::uint32_t,640*400> blank_{};
    unsigned bombs_=0,escapes_=0,pulse_=0;
    int pointer_=-1;
    float x_=0,y_=0,dx_=0,dy_=0;
    float volume_;
    bool muted_;
public:
    explicit Player(bool muted):volume_(muted?0.f:1.f),muted_(muted) {}
    void SetVolumes(int music,int effects) override {
        volume_=muted_?0.f:std::clamp(std::min(music,effects),0,100)*.01f;
    }
    void Cancel() override { pointer_=-1;dx_=dy_=0;pulse_=0; }
    void Pointer(int type,int id,float x,float y) override {
        if (!type && pointer_<0) { pointer_=id;x_=x;y_=y; }
        else if (pointer_==id) {
            if (type==1) { dx_+=x-x_;dy_+=y-y_;x_=x;y_=y; }
            else { if (!dx_&&!dy_) pulse_|=32;pointer_=-1; }
        }
    }
    bool Advance(const pc98::Input& input,pc98::Audio& out) override {
        auto value=Buttons(input,0)|pulse_;
        pulse_=0;
        if (input.touch) {
            if (input.bombs!=bombs_) value|=16;
            if (input.escapes!=escapes_) value|=128;
            if (input.fire) value|=32;
            if (input.focus) value|=64;
            if (input.joystickX<0 || dx_<0) value|=4;
            if (input.joystickX>0 || dx_>0) value|=8;
            if (input.joystickY<0 || dy_<0) value|=1;
            if (input.joystickY>0 || dy_>0) value|=2;
        }
        dx_=dy_=0;
        bombs_=input.bombs;escapes_=input.escapes;
        if ((value&3)==3) value&=~3u;
        if ((value&12)==12) value&=~12u;
        const int result=machine_.Advance(value,cooperative?Buttons(input,1):0,frame_);
        if (result<0) throw std::runtime_error("TH04 PC-98 emulation failed");
        if (!result || fs::exists("game/EGLQUIT.TXT")) return false;
        if (frame_.rate!=44100) throw std::runtime_error("Unexpected TH04 sample rate");
        out={frame_.samples,frame_.sampleCount*int(sizeof(float)),volume_};
        return true;
    }
    const void* Pixels(bool) override { return frame_.pixels?frame_.pixels:blank_.data(); }
};

void Run(pc98::Options options) {
    pc98::ResolvePaths(options,gameId);
    options.content=fs::absolute(options.content.empty()?fs::path("."):options.content);
    const bool japanese=options.language=="ja" || options.language=="jp";
    th04::Disk disk(options.archive,options.content,options.save,japanese,cooperative);
    {
        Player game(!options.music);
        pc98::Run(game,options,{gameId,tick,{SDL_AUDIO_F32,1,44100}});
    }
    disk.Save();
}
}

int main(int argc,char** argv) {
    pc98::Options options;
    if (!pc98::ParseOptions(options,argc,argv)) return 1;
    if (!SDL_Init(SDL_INIT_VIDEO | SDL_INIT_GAMEPAD)) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot open SDL: %s",SDL_GetError());
        return 1;
    }
    SDL_InitSubSystem(SDL_INIT_AUDIO);
    int status=1;
    try { Run(options);status=0; }
    catch (const std::exception& error) { SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",error.what()); }
    SDL_Quit();
    return status;
}
