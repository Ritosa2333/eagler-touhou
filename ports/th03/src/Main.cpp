#include "Classic.hpp"
#include "Content.hpp"
#include "Font.hpp"
#include "Host.hpp"
#include "Recording.hpp"
#ifdef EAGLER_PC98_ROOM
#include "Room.hpp"
#include <cstring>
#include <vector>
#endif
#include "th03/eagler_runtime_font.hpp"
#include <eagler/presentation/SdlGameViewport.hpp>
#include <SDL3/SDL_main.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <optional>
#include <stdexcept>
#include <string>

namespace {
namespace pc98 = eagler::pc98;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
constexpr bool versus = true;
constexpr char gameId[] = "th03mp";
#else
constexpr bool versus = false;
constexpr char gameId[] = "th03";
#endif

unsigned Buttons(const pc98::Input& input, int seat) {
    const auto& keys = input.keys;
    unsigned bits = 0;
    const auto bind = [&](SDL_Scancode key, unsigned button) { if (keys[key]) bits |= button; };
    if (seat == 0) {
        bind(SDL_SCANCODE_UP, 1); bind(SDL_SCANCODE_DOWN, 2);
        bind(SDL_SCANCODE_LEFT, 4); bind(SDL_SCANCODE_RIGHT, 8);
        bind(SDL_SCANCODE_X, 16); bind(SDL_SCANCODE_Z, 512);
        bind(SDL_SCANCODE_LSHIFT, 32); bind(SDL_SCANCODE_RSHIFT, 32); bind(SDL_SCANCODE_SPACE, 64);
        bind(SDL_SCANCODE_ESCAPE, 128); bind(SDL_SCANCODE_AC_BACK, 128);
        bind(SDL_SCANCODE_RETURN, 256);
    } else {
        bind(SDL_SCANCODE_W, 1); bind(SDL_SCANCODE_S, 2);
        bind(SDL_SCANCODE_A, 4); bind(SDL_SCANCODE_D, 8);
        bind(SDL_SCANCODE_L, 16); bind(SDL_SCANCODE_J, 512);
        bind(SDL_SCANCODE_K, 32); bind(SDL_SCANCODE_LCTRL, 64); bind(SDL_SCANCODE_RCTRL, 64);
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
        if (button(SDL_GAMEPAD_BUTTON_WEST)) bits |= 32;
        if (button(SDL_GAMEPAD_BUTTON_LEFT_SHOULDER)) bits |= 64;
        if (button(SDL_GAMEPAD_BUTTON_START)) bits |= 128;
        if (button(SDL_GAMEPAD_BUTTON_NORTH)) bits |= 256;
        if (button(SDL_GAMEPAD_BUTTON_SOUTH)) bits |= 512;
    }
    return bits;
}

void SetMatchRules(unsigned difficulty, unsigned seed) {
    if (!th03_classic_room_rank(difficulty)) throw std::runtime_error("Invalid rank");
    th03_classic_room_seed(seed);
}

void BootToSelection() {
    if (th03_classic_step_pair(0, 0, 0, 0) != 0 || th03_classic_scene() != 3)
        throw std::runtime_error("TH03 selection unavailable");
}

pc98::Audio GameAudio() {
    return {th03_classic_audio(), th03_classic_audio_frames() * 8, th03_classic_master_volume() / 100.f};
}

class Session final : public pc98::Game
#ifdef EAGLER_PC98_ROOM
    , public pc98::RoomGame
#endif
{
    bool alwaysHitbox_;
    const th03::host::Recording* recording_;
    std::uint64_t frame_ = 0;
    unsigned bomb_ = 0, escape_ = 0, pulse_ = 0;
    std::optional<int> pointer_;
    float x_ = 0, y_ = 0, dx_ = 0, dy_ = 0, sensitivity_ = 1.5f;
    bool begin_ = false, playing_ = false;
    std::array<bool, 2> focused_{};

#ifdef EAGLER_PC98_ROOM
    pc98::Room* room_ = nullptr;
    int music_=-1, effects_=-1;
    // Paused rows have no audio tick. An active tick can have zero commands.
    std::array<std::optional<std::vector<std::uint32_t>>,16> commands_;
    std::array<std::array<bool,2>,16> focusHistory_{};
    std::vector<std::byte> pcm_;

    void Restart() override {
        Cancel();
        focused_={};
        pcm_.clear();
        th03_classic_destroy();
        th03_classic_room_seed(room_->Rules().seed);
        if (!th03_classic_room_rank(room_->Rules().difficulty) || th03_classic_create_versus()!=1)
            throw std::runtime_error("Cannot restart TH03 room");
        Attach(room_);
        if (music_>=0) th03::host::SetVolumes(music_,effects_);
    }
    bool Capture(unsigned slot) override {
        focusHistory_[slot] = focused_;
        return th03_classic_capture(slot) != 0;
    }
    void Restore(unsigned slot) override {
        if (!th03_classic_restore(slot)) throw std::runtime_error("TH03 rollback failed");
        focused_ = focusHistory_[slot];
    }
    void Release(unsigned slot) override { th03_classic_release_visual(slot); }
    bool CanPredict(const pc98::RoomFrame& frame) override {
        return th03_classic_scene()==9 && th03::host::Match().pause.owner<0 &&
               !th03_classic_paused() && !((frame.inputs[0]|frame.inputs[1])&(128|2048));
    }
    bool Step(pc98::RoomFrame& frame,bool speculative,bool replaying) override {
        auto& controls = th03::host::Match();
        const auto& values = frame.inputs;
        const auto [native,menu] = controls.Prepare({unsigned(values[0]&4095),unsigned(values[1]&4095)},
            frame.frame,th03_classic_scene(),th03_classic_surrender_allowed(),true);
        auto& pending = commands_[frame.frame%16];
        frame.restart = menu.restartRequested && menu.seat==int(room_->Rules().seat);
        if (controls.pause.owner>=0) {
            pending.reset();
            return true;
        }
        focused_ = th03::host::ApplyMatchControls(values[0], values[1], menu, room_->Rules().focus);
        th03_classic_speculative(speculative,replaying);
        const int status=th03_classic_step_pair(native.first,native.second,native.system,native.charge);
        th03_classic_speculative(0,0);
        if (speculative && (status || th03_classic_boundary() || th03_classic_scene()!=9 || th03_classic_paused()))
            return false;
        if (status<0 || status==5) throw std::runtime_error("TH03 room step failed "+std::to_string(status));
        auto& commands = pending ? *pending : pending.emplace();
        commands.resize(th03_classic_audio_command_count());
        if (!commands.empty()) std::memcpy(commands.data(),th03_classic_audio_commands(),commands.size()*4);
        return status==0;
    }
    unsigned Checksum() override {
        if (th03_classic_scene()==9) return th03_semantic_state_hash();
        return (unsigned(th03_classic_scene())<<16) | ((unsigned(th03_selection_index(0))&255)<<8)
             | (unsigned(th03_selection_index(1))&255);
    }
    void Publish(const pc98::RoomFrame& frame,bool audible) override {
        const auto& pending = commands_[frame.frame%16];
        if (!pending) return;
        const auto& commands = *pending;
        if (!commands.empty()) std::memcpy(th03_classic_audio_commands(),commands.data(),commands.size()*4);
        if (th03_classic_audio_commit(int(commands.size()))!=0)
            throw std::runtime_error("TH03 confirmed audio failed");
        if (audible) {
            const auto* data=static_cast<const std::byte*>(th03_classic_audio());
            const auto count=th03_classic_audio_frames()*8;
            if (count) pcm_.insert(pcm_.end(),data,data+count);
        }
    }
    bool RoomFrame(const pc98::Input& input,unsigned buttons,bool playing,pc98::Audio& output) {
        std::uint64_t value=buttons;
        if (!(th03_classic_options()&1)) value|=1024;
        if (playing && pointer_) {
            const auto axis=[](float& distance) {
                const int move=int(std::clamp(distance,-8192.f,8191.f));
                distance-=move;
                return std::uint64_t(move&16383);
            };
            value|=(axis(dx_)<<12)|(axis(dy_)<<26)|(1ull<<40)|
                   (std::uint64_t(input.unlimited)<<41)|(std::uint64_t(begin_)<<44);
            begin_=false;
        }
        pcm_.clear();
        if (!room_->Advance(*this,value,input)) return false;
        output={pcm_.data(),int(pcm_.size()),th03_classic_master_volume()/100.f};
        return true;
    }
#endif
public:
#ifdef EAGLER_PC98_ROOM
    void Attach(pc98::Room* room) {
        room_=room;
        alwaysHitbox_=room_->Rules().hitboxes;
        BootToSelection();
        th03_classic_defer_audio();
    }
#endif
    Session(bool show, const th03::host::Recording* recording) : alwaysHitbox_(show), recording_(recording) {}
    ~Session() override { th03_classic_destroy(); th03::runtime_font::Install(nullptr); }

    void SetVolumes(int music, int effects) override {
#ifdef EAGLER_PC98_ROOM
        music_=music;
        effects_=effects;
#endif
        th03::host::SetVolumes(music, effects);
    }
    void Cancel() override {
        pointer_.reset();
        dx_ = dy_ = 0;
        begin_ = false;
        pulse_ = 0;
    }

    void Pointer(int type, int id, float x, float y) override {
#ifdef EAGLER_PC98_ROOM
        if (room_ && room_->Pointer(type,x,y)) return;
#endif
        if (type == 0) {
            if (pointer_) { pulse_ |= 128; return; }
            pointer_ = id;
            begin_ = true;
            x_ = x; y_ = y; dx_ = dy_ = 0;
        }
        if (pointer_ != id) return;
        if (type == 1 && playing_) {
            dx_ += (x - x_) * 640 * 16 * sensitivity_;
            dy_ += (y - y_) * 400 * 16 * sensitivity_;
            x_ = x; y_ = y;
        }
        if (type == 2) {
            if (!playing_) {
                const auto dx = x - x_, dy = y - y_;
                if (std::max(std::abs(dx), std::abs(dy)) < 0.05f) pulse_ |= 512;
                else if (std::abs(dx) > std::abs(dy)) pulse_ |= dx < 0 ? 4 : 8;
                else pulse_ |= dy < 0 ? 1 : 2;
            }
            pointer_.reset();
            dx_ = dy_ = 0;
        }
    }

    bool Advance(const pc98::Input& input, pc98::Audio& output) override {
        const auto scene = th03_classic_scene();
        if (recording_) {
            if (frame_ == recording_->Size()) return false;
            const auto row = recording_->Prepare(frame_++, scene, th03_classic_surrender_allowed(), focused_);
            if (!row) return true;
            const int status = versus ? th03_classic_step_pair(row->first, row->second, row->system, row->charge)
                                      : th03_classic_step(row->first, row->system, row->charge);
            if (status != 0) throw std::runtime_error("TH03 replay step failed " + std::to_string(status));
            output = GameAudio();
            return true;
        }
        const auto options = th03_classic_options();
        const bool playing = scene == 9 && (!versus || th03::host::Match().pause.owner < 0);
        if (playing != playing_) {
            playing_ = playing;
            dx_ = dy_ = 0;
            begin_ = pointer_.has_value();
        }
        auto first = Buttons(input, 0) | pulse_;
        pulse_ = 0;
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
        bomb_ = input.bombs;
        escape_ = input.escapes;
        if (playing && (input.touch ? input.fire : pointer_.has_value())) first |= 512;
#ifdef EAGLER_PC98_ROOM
        if (room_) return RoomFrame(input,first,playing,output);
#endif
        const auto applyTouch = [&] {
            const int x = int(std::clamp(dx_, -8192.f, 8191.f)), y = int(std::clamp(dy_, -8192.f, 8191.f));
            th03_classic_touch(0, playing && pointer_, begin_, input.unlimited, x, y);
            dx_ -= x; dy_ -= y; begin_ = false;
        };
        int status;
        if constexpr (versus) {
            auto second = Buttons(input, 1);
            auto& controls = th03::host::Match();
            if (!(options & 1)) first |= 1024;
            const auto [native, menu] = controls.Prepare({first, second}, frame_++, scene,
                                                         th03_classic_surrender_allowed(), false);
            if (controls.pause.owner >= 0) return true;
            if (menu.action) first = second = 0;
            if (menu.action > 1) th03_classic_surrender(menu.seat, menu.action == 3);
            focused_ = {bool(first & 64), bool(second & 64)};
            th03_classic_assist_pair(focused_[0], focused_[1]);
            applyTouch();
            status = th03_classic_step_pair(native.first, native.second, native.system, native.charge);
        } else {
            const auto native = th03::host::Solo().Prepare(first, scene, options);
            focused_[0] = playing && (options & 2) && (first & 64);
            th03_classic_assist(focused_[0]);
            applyTouch();
            status = th03_classic_step(native.first, native.system, native.charge);
        }
        if (status < 0 || status == 5) throw std::runtime_error("Game step failed " + std::to_string(status));
        output = GameAudio();
        return status == 0;
    }

    const void* Pixels(bool) override { return th03_classic_present(256); }

    void Overlay(SDL_Renderer* renderer) override {
        const auto view = eagler::presentation::SdlGameViewport(SDL_GetRenderWindow(renderer));
        const SDL_Rect viewport{view.x, view.y, view.width, view.height};
        SDL_SetRenderViewport(renderer, &viewport);
        SDL_SetRenderScale(renderer, view.width / 640.f, view.height / 400.f);
        if constexpr (versus) {
            const auto& pause = th03::host::Match().pause;
            if (pause.owner >= 0) {
                static constexpr const char* rows[] = {"Resume", "Forfeit Round", "Forfeit Match"};
                for (unsigned i = 0; i < (pause.allowed ? 3u : 1u); ++i) {
                    const SDL_FRect rect{16.f + 320 * pause.owner, 100.f + i * 46, 288, 40};
                    const bool chosen = pause.choice == i;
                    SDL_SetRenderDrawColor(renderer, chosen ? 255 : 85, chosen ? 255 : 85, 255, 255);
                    SDL_RenderFillRect(renderer, &rect);
                    const auto c = chosen ? 0 : 255;
                    SDL_SetRenderDrawColor(renderer, c, c, c, 255);
                    SDL_RenderDebugText(renderer, rect.x + 16, rect.y + 16, rows[i]);
                }
            }
        }
        const auto marker = [&](int seat, int x, int y) {
            if (x < 0 || y < 0 || (!alwaysHitbox_ && !focused_[seat])) return;
            constexpr SDL_Color colors[] = {{22,16,33,255}, {255,255,255,255}, {240,77,133,255}, {255,255,255,255}};
            for (int j = -5; j <= 5; ++j) for (int i = -5; i <= 5; ++i) {
                const int radius = i*i + j*j;
                if (radius > 30) continue;
                const auto color = colors[radius <= 1 ? 3 : radius <= 9 ? 2 : radius <= 20 ? 1 : 0];
                SDL_SetRenderDrawColor(renderer, color.r, color.g, color.b, 255);
                SDL_RenderPoint(renderer, float(x + 2 + i), float(y + 2 + j));
            }
        };
        marker(0, th03_classic_point_x(), th03_classic_point_y());
        if constexpr (versus) marker(1, th03_classic_point_x2(), th03_classic_point_y2());
        SDL_SetRenderScale(renderer, 1, 1);
        SDL_SetRenderViewport(renderer, nullptr);
#ifdef EAGLER_PC98_ROOM
        if (room_) room_->Overlay(renderer);
#endif
    }
};

int Play(pc98::Options options) {
    std::optional<th03::host::Recording> recording;
    if (!options.replay.empty()) {
        recording.emplace(options.replay, versus);
        options.save = recording->Workspace();
    }
    pc98::ResolvePaths(options, gameId);
    std::filesystem::create_directories(options.save / "REPLAY");
    pc98::Content package;
    const auto root = package.Open(options.archive.empty() ? options.content : options.archive, "th03", "native-th03/");
    th03::host::SetPaths(root, options.save);
    pc98::Font font;
    static pc98::Font* current = nullptr;
    if (!std::filesystem::exists(root / "FONT.ROM")) {
        if (!font.Open(options.fonts)) throw std::runtime_error("Cannot open PC-98 fonts in " + options.fonts);
        current = &font;
        th03::runtime_font::Install([](unsigned c, bool unicode, std::uint8_t* glyph) { current->Draw(c, unicode, glyph); });
    } else th03::runtime_font::Install(nullptr);
#ifdef EAGLER_PC98_ROOM
    auto* room=options.room;
    if (room) {
        room->Connect();
        SetMatchRules(room->Rules().difficulty, room->Rules().seed);
    }
#endif
    Session game(options.alwaysHitbox, recording ? &*recording : nullptr);
    if (versus && recording) SetMatchRules(recording->Difficulty(), recording->Seed());
    th03_classic_external_music(!options.music);
    th03_classic_story_language(options.language == "en" ? 2 : options.language == "zh-CN" ? 3 : options.language == "zh-TW" ? 4 : 1);
    const auto created = versus ? th03_classic_create_versus() : th03_classic_create();
    if (created != 1) throw std::runtime_error("Cannot open TH03 content " + std::to_string(created));
    if (versus && recording) BootToSelection();
#ifdef EAGLER_PC98_ROOM
    if (room) game.Attach(room);
#endif
    pc98::Run(game, options, {gameId, 9328.0 / 526315.0, {SDL_AUDIO_S32, 2, 48000}});
    return 0;
}
}

int main(int argc, char** argv) {
    pc98::Options options;
    options.allowReplay = true;
#ifdef EAGLER_PC98_ROOM
    options.allowRoom=true;
    if (argc==2 && std::string_view(argv[1])=="--room-generation")
        return pc98::Room::PrintGeneration(3,EAGLER_NATIVE_TARGET);
#endif
    if (!pc98::ParseOptions(options, argc, argv)) {
        std::fprintf(stderr, "%s --content DIRECTORY_OR_DATA [--archive FILE] [--save DIRECTORY] [--fonts DIRECTORY] "
                             "[--language ja|en|zh-CN|zh-TW] [--no-music] [--no-vsync] [--fullscreen] [--always-hitbox] [--replay FILE]\n", gameId);
        return 2;
    }
#ifdef EAGLER_PC98_ROOM
    std::unique_ptr<pc98::Room> prepared;
    if (!pc98::Room::Prepare(options,3,EAGLER_NATIVE_TARGET,prepared)) return 1;
#endif
    if (!SDL_Init(SDL_INIT_VIDEO | SDL_INIT_GAMEPAD)) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot open SDL: %s", SDL_GetError());
        return 1;
    }
    SDL_InitSubSystem(SDL_INIT_AUDIO);
    int result = 1;
    try {
#ifdef EAGLER_PC98_ROOM
        auto room=std::move(prepared);
        options.room=room.get();
#endif
        result = Play(std::move(options));
    }
    catch (const std::exception& error) { SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "%s", error.what()); }
    SDL_Quit();
    return result;
}
