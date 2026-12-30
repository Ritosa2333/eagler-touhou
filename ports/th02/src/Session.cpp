#include "Output.hpp"
#ifdef EAGLER_PC98_ROOM
#include "Room.hpp"
#endif
#include "Portable.hpp"
#include "frame_pacing.hpp"
#include <eagler/presentation/SdlGameViewport.hpp>
#include <algorithm>
#include <cmath>
#include <optional>
#include <stdexcept>
#include <utility>

namespace soew::portable {
namespace {
namespace pc98 = eagler::pc98;
using Keys = std::bitset<SDL_SCANCODE_COUNT>;

unsigned Buttons(const pc98::Input& input, int seat) {
    static constexpr SDL_Scancode keys[2][9] = {
        {SDL_SCANCODE_UP, SDL_SCANCODE_DOWN, SDL_SCANCODE_LEFT, SDL_SCANCODE_RIGHT,
         SDL_SCANCODE_X, SDL_SCANCODE_Z, SDL_SCANCODE_LSHIFT, SDL_SCANCODE_ESCAPE, SDL_SCANCODE_RETURN},
        {SDL_SCANCODE_W, SDL_SCANCODE_S, SDL_SCANCODE_A, SDL_SCANCODE_D,
         SDL_SCANCODE_L, SDL_SCANCODE_J, SDL_SCANCODE_K, SDL_SCANCODE_U, SDL_SCANCODE_I},
    };
    unsigned bits = 0;
    for (unsigned i=0; i<9; ++i) if (input.keys[keys[seat][i]]) bits |= 1u << i;
    if (!seat) {
        if (input.keys[SDL_SCANCODE_RSHIFT]) bits |= 64;
        if (input.keys[SDL_SCANCODE_AC_BACK]) bits |= 128;
        if (input.keys[SDL_SCANCODE_KP_ENTER]) bits |= 256;
    }
    if (auto* pad = input.pads[seat]) {
        const auto button = [&](SDL_GamepadButton key) { return SDL_GetGamepadButton(pad, key); };
        const int x = SDL_GetGamepadAxis(pad, SDL_GAMEPAD_AXIS_LEFTX);
        const int y = SDL_GetGamepadAxis(pad, SDL_GAMEPAD_AXIS_LEFTY);
        if (y < -16384 || button(SDL_GAMEPAD_BUTTON_DPAD_UP)) bits |= 1;
        if (y > 16384 || button(SDL_GAMEPAD_BUTTON_DPAD_DOWN)) bits |= 2;
        if (x < -16384 || button(SDL_GAMEPAD_BUTTON_DPAD_LEFT)) bits |= 4;
        if (x > 16384 || button(SDL_GAMEPAD_BUTTON_DPAD_RIGHT)) bits |= 8;
        if (button(SDL_GAMEPAD_BUTTON_EAST)) bits |= 16;
        if (button(SDL_GAMEPAD_BUTTON_SOUTH)) bits |= 32;
        if (button(SDL_GAMEPAD_BUTTON_LEFT_SHOULDER)) bits |= 64;
        if (button(SDL_GAMEPAD_BUTTON_START)) bits |= 128;
        if (button(SDL_GAMEPAD_BUTTON_NORTH)) bits |= 256;
    }
    return bits;
}

// Convert the browser/virtual button order to core_contract.hpp.
unsigned CoopButtons(unsigned bits) {
    return (bits&15) | ((bits&16)<<1) | ((bits&32)>>1) | ((bits&64)<<4) | ((bits&384)>>1);
}

void AuxiliaryKeys(const Keys& previous, const Keys& keys) {
    const auto changed = previous ^ keys;
    const auto bind = [&](int key, unsigned code, unsigned scalar = 0) {
        if (changed[key]) soew_host_key(code, keys[key], false, scalar);
    };
    for (int i=0; i<26; ++i) {
        const unsigned code = 'A'+i;
        if (code != 'X' && code != 'Z') bind(SDL_SCANCODE_A+i,code,code);
    }
    for (int i=0; i<10; ++i) bind(i ? SDL_SCANCODE_1+i-1 : SDL_SCANCODE_0,'0'+i,'0'+i);
    for (int i=0; i<12; ++i) if (i!=10) bind(SDL_SCANCODE_F1+i,112+i);
    bind(SDL_SCANCODE_BACKSPACE,8);
    bind(SDL_SCANCODE_TAB,9);
    bind(SDL_SCANCODE_SPACE,32,32);
    bind(SDL_SCANCODE_PAGEUP,33);
    bind(SDL_SCANCODE_PAGEDOWN,34);
    bind(SDL_SCANCODE_END,35);
    bind(SDL_SCANCODE_HOME,36);
    bind(SDL_SCANCODE_DELETE,46);
    bind(SDL_SCANCODE_LCTRL,162);
    bind(SDL_SCANCODE_RCTRL,163);
    bind(SDL_SCANCODE_LALT,164);
    bind(SDL_SCANCODE_RALT,165);
}

#ifdef EAGLER_PC98_ROOM
void StartRoom(const pc98::RoomRules& r,int language,int music) {
    unsigned rules=unsigned(r.focus)|(unsigned(r.rapid)<<1)|(unsigned(r.restrictSpeed)<<2)|
                   (unsigned(r.challenge)<<3)|(unsigned(r.keepBullets)<<4);
    if (!soew_full_start_confirmed_coop(r.players,r.difficulty==4?5:0,std::min(3u,r.difficulty),
            r.spares,r.bombs,r.loadouts[0],r.loadouts[1],r.loadouts[2],r.seed,rules,
            language,r.spectator?-1:int(r.seat),music,1))
        throw std::runtime_error("Cannot start TH02 room");
}
#endif

class Session final : public pc98::Game
#ifdef EAGLER_PC98_ROOM
    , public pc98::RoomGame
#endif
{
#ifdef EAGLER_PC98_ROOM
    pc98::Room* room_=nullptr;
    int language_=0;
    unsigned Checksum() override { return soew_full_confirmed_hash(); }
    void Restart() override {
        Cancel();
        track_=-1;
        soew_full_coop_audio_gate(false);
        StartRoom(room_->Rules(),language_,music_);
    }
    void Overlay(SDL_Renderer* renderer) override { if (room_) room_->Overlay(renderer); }
    std::array<unsigned,16> saved_{};
    bool Capture(unsigned slot) override {
        saved_[slot]=soew_full_coop_frame();
        return soew_full_coop_save(saved_[slot])!=0;
    }
    void Restore(unsigned slot) override {
        if (!soew_full_coop_restore(saved_[slot])) throw std::runtime_error("TH02 rollback failed");
    }
    void CatchUp(bool silent) override { soew_full_coop_audio_gate(silent); }
    bool Step(pc98::RoomFrame& row,bool,bool) override {
        const auto& values=row.inputs;
        const int status=soew_full_confirmed_step(row.frame,double(values[0]),double(values[1]),double(values[2]));
        if (!status || soew_full_coop_frame()!=row.frame+1) throw std::runtime_error("TH02 room step failed");
        return status!=2;
    }
    void Publish(const pc98::RoomFrame& row,bool) override {
        if (!soew_full_coop_confirm(row.frame)) throw std::runtime_error("TH02 confirmation out of sequence");
    }
#endif
    Output& host_;
    bool coop_, music_, hitbox_;
    int track_ = -1;
    Keys previous_;
    unsigned bomb_ = 0, escape_ = 0, pulse_ = 0;
    std::optional<int> pointer_;
    int scene_ = 0;
    bool begin_ = false;
    float x_ = 0, y_ = 0, dx_ = 0, dy_ = 0, sensitivity_ = 1.5f;

    std::uint64_t Motion(bool unlimited, bool active) {
        std::uint64_t word = hitbox_ ? 1ULL<<42 : 0;
        if (!active || !pointer_) return word;
        const auto axis = [](float& value) {
            const int delta = int(std::floor(std::clamp(value,-8192.f,8191.f)+0.5f));
            value -= delta;
            return std::uint64_t(delta & 16383);
        };
        word |= (1ULL<<40) | (axis(dx_)<<12) | (axis(dy_)<<26);
        word |= unlimited ? 1ULL<<41 : 1ULL<<43;
        if (std::exchange(begin_,false)) word |= 1ULL<<44;
        return word;
    }

public:
    Session(Output& host, bool coop, const pc98::Options& options)
        : host_(host), coop_(coop), music_(options.music), hitbox_(options.alwaysHitbox) {
#ifdef EAGLER_PC98_ROOM
        room_=options.room;
        language_=options.language=="en" ? 1 : options.language=="zh-CN" ? 2 : options.language=="zh-TW" ? 3 : 0;
#endif
    }

    void SetVolumes(int music, int effects) override {
        soew_full_audio_levels(music / 100., effects / 100.);
    }

    void Focus(bool active) override {
        previous_.reset();
        soew_full_virtual_reset();
        soew_host_focus(active);
    }

    void Cancel() override {
        if (pointer_ && scene_ == 2) soew_host_pointer(533,0,0,0);
        pointer_.reset();
        dx_ = dy_ = 0;
        begin_ = false;
        pulse_ = 0;
        host_.motion = {};
    }

    void Fullscreen(bool value) override { soew_full_fullscreen_changed(value); }

    void Mouse(SDL_Window* window, const SDL_Event& event) override {
        if (coop_) return;
        if (event.type == SDL_EVENT_MOUSE_WHEEL) {
            if (event.wheel.y) soew_host_pointer(522,0,0,event.wheel.y>0 ? 120 : -120);
            return;
        }
        const bool move = event.type == SDL_EVENT_MOUSE_MOTION;
        if ((move ? event.motion.which : event.button.which) == SDL_TOUCH_MOUSEID) return;
        float x = move ? event.motion.x : event.button.x;
        float y = move ? event.motion.y : event.button.y;
        if (!eagler::presentation::GamePointer(window,x,y)) return;
        unsigned msg = 512;
        if (!move) {
            if (event.button.button == SDL_BUTTON_LEFT) msg = event.button.down ? 513 : 514;
            else if (!event.button.down) return;
            else msg = event.button.button == SDL_BUTTON_RIGHT ? 516 : 519;
        }
        soew_host_pointer(msg,int(x),int(y*400/480),0);
    }

    void Pointer(int type, int id, float x, float y) override {
#ifdef EAGLER_PC98_ROOM
        if (room_ && room_->Pointer(type,x,y)) return;
#endif
        const int px = int(std::round(x*640)), py = int(std::round(y*400));
        if (type == 0) {
            if (pointer_) { pulse_ |= 128; return; }
            pointer_ = id;
            scene_ = soew_full_input_scene(px,py);
            x_ = x; y_ = y; dx_ = dy_ = 0;
            begin_ = true;
        }
        if (pointer_ != id) return;
        if (scene_ == 2) {
            soew_host_pointer(type==0 ? 513 : type==1 ? 512 : 514, px,py,0);
        } else if (type == 1 && scene_ == 1) {
            dx_ += (x-x_)*640*16*sensitivity_;
            dy_ += (y-y_)*400*16*sensitivity_;
            x_ = x; y_ = y;
        } else if (type == 2 && scene_ != 1) {
            const float dx=x-x_, dy=y-y_;
            if (std::max(std::abs(dx),std::abs(dy)) < 0.05f) pulse_ |= 32;
            else if (std::abs(dx)>std::abs(dy)) pulse_ |= dx<0 ? 4 : 8;
            else pulse_ |= dy<0 ? 1 : 2;
        }
        if (type == 2) pointer_.reset();
    }

    bool Advance(const pc98::Input& input, pc98::Audio& output) override {
        const auto scene = soew_full_input_scene(-1,-1);
        if (pointer_ && scene_ != 2 && scene_ != scene) {
            scene_ = scene;
            begin_ = true;
            dx_ = dy_ = 0;
        }
        unsigned first = Buttons(input,0) | std::exchange(pulse_,0);
        sensitivity_ = input.sensitivity;
        if (input.touch) {
            if (input.bombs != bomb_) first |= 16;
            if (input.escapes != escape_) first |= 128;
            if (input.focus) first |= 64;
            if (input.joystickX < 0) first |= 4;
            if (input.joystickX > 0) first |= 8;
            if (input.joystickY < 0) first |= 1;
            if (input.joystickY > 0) first |= 2;
        }
        if ((scene==1 || scene==5) && (input.touch ? input.fire : pointer_.has_value())) first |= 32;
        bomb_ = input.bombs;
        escape_ = input.escapes;
        const bool active = scene==1 && scene_==1;
        if (coop_) {
            const auto motion = Motion(input.unlimited, active);
#ifdef EAGLER_PC98_ROOM
            if (room_) {
                if (!room_->Advance(*this,CoopButtons(first)|motion,input)) return false;
            } else
#endif
            {
                const auto frame = soew_full_coop_frame();
                const unsigned second = Buttons(input,1);
                const int status = soew_full_confirmed_step(frame, double(CoopButtons(first)|motion), CoopButtons(second), 0);
                if (!status || soew_full_coop_frame()!=frame+1) throw std::runtime_error("Co-op step failed");
                if (status == 2) return false;
            }
            const int wanted = music_ ? soew_full_coop_track() : -1;
            if (wanted != track_) {
                track_ = wanted;
                if (!soew_full_coop_music(track_)) SDL_Log("Cannot select TH02 music");
            }
        } else {
            host_.ImportReplay();
            // A display tick can consume zero, one or several retraces.
            // Drain drag distance only when the simulation samples it.
            host_.motion = [this,unlimited=input.unlimited,active]{ return double(Motion(unlimited,active)); };
            host_.fastForward = scene==5 && pointer_.has_value();
            AuxiliaryKeys(previous_,input.keys);
            previous_ = input.keys;
            soew_full_virtual_input(first,0);
        }
        soew_host_frame();
        host_.Mix(output,coop_ && soew_full_coop_paused());
        return host_.running;
    }

    const void* Pixels(bool) override { return host_.pixels.data(); }
};
}

int Play(pc98::Options options, bool coop) {
    const char* id = coop ? "th02mp" : "th02";
    if (coop && !options.replay.empty()) throw std::runtime_error("TH02 replays require solo mode");
    PrepareReplay(options.replay);
    pc98::Content replayProfile;
    if (!options.replay.empty()) options.save = replayProfile.Workspace();
    pc98::ResolvePaths(options,id);
    pc98::Content package;
    content = package.Open(options.archive.empty() ? options.content : options.archive, "th02", "native/content/");
    save = options.save;
    Output host(options.fonts);
    const int language = options.language=="en" ? 1 : options.language=="zh-CN" ? 2 : options.language=="zh-TW" ? 3 : 0;
    const int music = options.music ? 1 : 0;
    if (soew_full_start(coop,language,music,options.alwaysHitbox,1,1))
        throw std::runtime_error("Cannot start TH02");
#ifdef EAGLER_PC98_ROOM
    if (options.room) {
        StartRoom(options.room->Rules(),language,music);
    } else
#endif
    if (coop && !soew_full_start_confirmed_coop(2,0,1,2,3,0,1,2,1234,3,language,0,music,1))
        throw std::runtime_error("Cannot start TH02 local co-op");
    Session game(host,coop,options);
    pc98::Run(game,options,{id,double(pc98_refresh_den)/pc98_refresh_num,
                           {SDL_AUDIO_S16,2,48000},640,400,SDL_PIXELFORMAT_XRGB8888});
    return !options.replay.empty() && ReplayFailed() ? 1 : 0;
}
}
