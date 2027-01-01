#include "Session.hpp"
#ifndef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#include "SoloReplay.hpp"
#endif
#include "Content.hpp"
#include "Host.hpp"
#ifdef EAGLER_PC98_ROOM
#include "Room.hpp"
#endif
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
            Trigger(id);
        }
        Mix(paused,gain,out);
    }
    void Stop() { playing_={}; cursor_=0; fractional_=0; }
    void Trigger(unsigned id) {
        if (id<sounds_.size() && !sounds_[id].empty()) playing_=sounds_[id];
    }
    void Mix(bool paused,float gain,pc98::Audio& out) {
        if (paused) playing_={};
        fractional_+=format.freq*440;
        const int bytes=std::min(int(playing_.size()),fractional_/24830*int(SDL_AUDIO_FRAMESIZE(format)));
        fractional_%=24830;
        out={playing_.data(),bytes,gain*.65f};
        playing_=playing_.subspan(bytes);
    }
};

#ifndef TH_ENABLE_MULTIPLAYER_GAMEPLAY
class Playback final : public pc98::Game {
    th01::SoloReplay tape_;
    Effects audio_;
    float gain_=1;
    const void* pixels_=nullptr;
public:
    Playback(const std::filesystem::path& root,const std::filesystem::path& path)
        : tape_(path),audio_(root) {}
    double Interval() const { return tape_.Interval(); }
    void SetVolumes(int,int effects) override { gain_=std::clamp(effects,0,100)/100.f; }
    void Cancel() override {}
    void Pointer(int,int,float,float) override {}
    bool Advance(const pc98::Input&,pc98::Audio& output) override {
        if (!tape_.Advance()) return false;
        auto& game=tape_.Game();
        pixels_=game.Render();
        audio_.Render(game,game.Get(50)!=0,gain_,output);
        return true;
    }
    const void* Pixels(bool) override { return pixels_; }
};
#endif

class Player final : public pc98::Game
#ifdef EAGLER_PC98_ROOM
    , public pc98::RoomGame
#endif
{
    th01::Session session_;
    Effects audio_;
    std::optional<int> pointer_;
    float x_=0,y_=0,dx_=0,sensitivity_=1.5f,gain_=1;
    unsigned pulse_=0,bombs_=0,escapes_=0;
    bool begin_=false,playing_=false;
#ifdef EAGLER_PC98_ROOM
    struct Checkpoint {
        th01::RoomState controls;
        std::vector<std::uint8_t> memory;
    };
    struct Output { unsigned sound=0; bool paused=false; };
    pc98::Room* room_=nullptr;
    std::array<Checkpoint,16> history_;
    std::array<Output,16> outputs_{};
    bool paused_=false;
    std::vector<std::uint8_t> initial_;
    void Restart() override {
        Cancel();
        audio_.Stop();
        session_.Game().Restore(initial_);
        session_.State()={};
        outputs_={};
        paused_=false;
    }
    void Overlay(SDL_Renderer* renderer) override { if (room_) room_->Overlay(renderer); }
    bool Capture(unsigned slot) override {
        history_[slot]={session_.State(),session_.Game().Capture()};
        return true;
    }
    void Restore(unsigned slot) override {
        session_.State()=history_[slot].controls;
        session_.Game().Restore(history_[slot].memory);
    }
    bool Step(pc98::RoomFrame& frame,bool,bool) override {
        auto& game=session_.Game();
        const unsigned cursor=game.Get(11);
        th01::Rules rules;
        rules.players=room_->Rules().players;
        rules.restartVote=true;
        const unsigned inputs[3]={unsigned(frame.inputs[0]),unsigned(frame.inputs[1]),unsigned(frame.inputs[2])};
        frame.restart=session_.State().Step(game,rules,inputs);
        const auto end=unsigned(game.Get(11));
        outputs_[frame.frame%16]={end>cursor?game.Sound(end-1):0,session_.Paused()};
        return true;
    }
    unsigned Checksum() override {
        return session_.State().Checksum(session_.Game().Checksum(),room_->Rules().players);
    }
    void Publish(const pc98::RoomFrame& frame,bool audible) override {
        const auto output=outputs_[frame.frame%16];
        paused_=output.paused;
        if (audible && !paused_) audio_.Trigger(output.sound);
    }
#endif
public:
    Player(const std::filesystem::path& root,const pc98::Options& options)
#ifdef EAGLER_PC98_ROOM
        : session_(root,options.save,coop,options.room?options.room->Rules().players:2,
                   options.room?options.room->Rules().balls:2,options.room?options.room->Rules().difficulty:1),
          audio_(root),room_(options.room) {
        if (room_) {
            session_.Game().Stocks(room_->Rules().spares,room_->Rules().bombs);
            initial_=session_.Game().Capture();
        }
    }
#else
        : session_(root,options.save,coop), audio_(root) {}
#endif
    void SetVolumes(int,int effects) override { gain_=std::clamp(effects,0,100)/100.f; }
    void Cancel() override { pointer_.reset(); begin_=false; pulse_=0; dx_=0; }
    void Pointer(int type,int id,float x,float y) override {
#ifdef EAGLER_PC98_ROOM
        if (room_ && room_->Pointer(type,x,y)) return;
#endif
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
#ifdef EAGLER_PC98_ROOM
        if (room_) {
            if (!room_->Advance(*this,first,input)) return false;
            session_.Render(room_->Rules().seat);
            audio_.Mix(paused_,gain_,output);
            return true;
        }
#endif
        session_.Advance(first,coop?Buttons(input,1,false):0);
        audio_.Render(session_.Game(),session_.Paused(),gain_,output);
        return true;
    }
    const void* Pixels(bool) override { return session_.Pixels(); }
};
}

int main(int argc,char** argv) {
    pc98::Options options;
    options.allowReplay=!coop;
#ifdef EAGLER_PC98_ROOM
    options.allowRoom=true;
    if (argc==2 && std::string_view(argv[1])=="--room-generation")
        return pc98::Room::PrintGeneration(1,EAGLER_NATIVE_TARGET);
#endif
    if (!pc98::ParseOptions(options,argc,argv)) {
        std::fprintf(stderr,"th01 --content DIRECTORY_OR_DATA [--archive FILE] [--save DIRECTORY] "
                            "[--no-music] [--no-vsync] [--fullscreen]%s\n",coop?"":" [--replay FILE]");
        return 2;
    }
#ifdef EAGLER_PC98_ROOM
    std::unique_ptr<pc98::Room> prepared;
    if (!pc98::Room::Prepare(options,1,EAGLER_NATIVE_TARGET,prepared)) return 1;
#endif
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
#ifdef EAGLER_PC98_ROOM
        auto room=std::move(prepared);
        if (room) room->Connect();
        options.room=room.get();
#endif
#ifndef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        if (!options.replay.empty()) {
            Playback game(root,options.replay);
            pc98::Run(game,options,{"Touhou 01",game.Interval(),format});
        } else
#endif
        {
            Player game(root,options);
            pc98::Run(game,options,{coop?"Touhou 01 - Co-op":"Touhou 01",440.0/24830,format});
        }
        result=0;
    } catch (const std::exception& error) { SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",error.what()); }
    wasm_rt_free();
    SDL_Quit();
    return result;
}
