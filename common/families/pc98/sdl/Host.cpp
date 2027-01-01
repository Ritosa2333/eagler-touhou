#include "Content.hpp"
#include "Host.hpp"
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/presentation/FrameDeadline.hpp>
#include <eagler/presentation/LauncherPresentation.hpp>
#include <eagler/presentation/SdlFrameClock.hpp>
#include <eagler/presentation/SdlGameViewport.hpp>
#ifndef _WIN32
#include <eagler/presentation/SdlFullscreen.hpp>
#endif
#ifdef EAGLER_NATIVE_TOUCH
#include "TouchHost.hpp"
#include <eagler/input/NativeTouch.hpp>
#endif

#include <algorithm>
#include <memory>
#include <optional>
#include <stdexcept>
#include <string_view>

namespace eagler::pc98 {
namespace fs = std::filesystem;
namespace {
using namespace eagler::presentation;

std::string Utf8(const fs::path& path) {
    const auto bytes = path.u8string();
    return {bytes.begin(), bytes.end()};
}

void Require(bool ok) {
    if (!ok) throw std::runtime_error(SDL_GetError());
}

template<auto Destroy, class T>
auto Own(T* handle) {
    return std::unique_ptr<T, decltype(Destroy)>(handle, Destroy);
}

// TH01–04 and the wait menu read the left stick with this dead zone.
// Only a neutral check belongs here. Each title keeps its own action bits.
bool PadHeld(SDL_Gamepad* pad) {
    for (auto axis : {SDL_GAMEPAD_AXIS_LEFTX, SDL_GAMEPAD_AXIS_LEFTY}) {
        const int value = SDL_GetGamepadAxis(pad, axis);
        if (value < -16384 || value > 16384) return true;
    }
    for (auto button : {SDL_GAMEPAD_BUTTON_DPAD_UP, SDL_GAMEPAD_BUTTON_DPAD_DOWN,
            SDL_GAMEPAD_BUTTON_DPAD_LEFT, SDL_GAMEPAD_BUTTON_DPAD_RIGHT,
            SDL_GAMEPAD_BUTTON_SOUTH, SDL_GAMEPAD_BUTTON_EAST, SDL_GAMEPAD_BUTTON_WEST,
            SDL_GAMEPAD_BUTTON_NORTH, SDL_GAMEPAD_BUTTON_START, SDL_GAMEPAD_BUTTON_LEFT_SHOULDER})
        if (SDL_GetGamepadButton(pad, button)) return true;
    return false;
}

struct Devices {
    eagler::input::LauncherGamepads pads{nullptr, nullptr};
    Input input;
    std::bitset<SDL_SCANCODE_COUNT> pressed;
    ~Devices() { for (auto* pad : input.pads) if (pad) SDL_CloseGamepad(pad); }

    void Handle(const SDL_Event& event) {
        if (event.type == SDL_EVENT_GAMEPAD_ADDED) {
            for (auto* pad : input.pads)
                if (pad && SDL_GetGamepadID(pad) == event.gdevice.which) return;
            for (auto*& pad : input.pads) {
                if (!pad) {
                    pad = SDL_OpenGamepad(event.gdevice.which);
                    break;
                }
            }
        }
        if (event.type == SDL_EVENT_GAMEPAD_REMOVED) {
            for (auto*& pad : input.pads) if (pad && SDL_GetGamepadID(pad) == event.gdevice.which) {
                SDL_CloseGamepad(pad);
                pad = nullptr;
            }
        }
        if (event.type == SDL_EVENT_KEY_UP || event.type == SDL_EVENT_KEY_DOWN) {
            const auto key = static_cast<unsigned>(event.key.scancode);
            if (key >= SDL_SCANCODE_COUNT || event.key.repeat) return;
            input.keys[key] = event.key.down;
            if (event.key.down) pressed.set(key);
        }
    }

    Input Sample() {
        Input result = input;
        for (unsigned i = 0; i < result.pads.size(); ++i) {
            auto*& pad = result.pads[i];
            if (pad && !pads.AcceptJoystick(SDL_GetGamepadID(pad), PadHeld(pad), true, i))
                pad = nullptr;
        }
        result.keys |= pressed;
        pressed.reset();
#ifdef EAGLER_NATIVE_TOUCH
        if (eagler::touch::Configured()) {
            const auto touch = eagler::touch::Sample();
            result.touch = touch.enabled;
            result.fire = touch.fire;
            result.focus = touch.focus;
            result.unlimited = touch.mode == 1;
            result.sensitivity = touch.sensitivity;
            result.joystickX = touch.joystickX;
            result.joystickY = touch.joystickY;
            result.bombs = touch.bomb;
            result.escapes = touch.escape;
            if (eagler::touch::CapturesInput()) {
                result.keys.reset();
                result.pads = {};
                result.touch = false;
            }
        }
#endif
        return result;
    }
};

#ifdef EAGLER_NATIVE_TOUCH
Game* active = nullptr;
struct TouchSession {
    TouchSession(Game& game, const Options& options) {
        active = &game;
        initialize_android_touch([](int music, int effects, bool) { active->SetVolumes(music, effects); });
        if (!eagler::touch::Configure(options.touchConfig.c_str()))
            throw std::runtime_error("Cannot load touch controls");
        int music, effects;
        if (eagler::touch::GetVolumes(music, effects)) game.SetVolumes(music, effects);
    }
    ~TouchSession() { eagler::touch::Shutdown(); active = nullptr; }
};
#endif
}

bool ParseOptions(Options& options, int argc, char** argv) {
    for (int i = 1; i < argc; ++i) {
        const std::string_view key = argv[i];
        if (key == "--fullscreen") options.fullscreen = true;
        else if (key == "--no-vsync") options.vsync = false;
        else if (key == "--no-music") options.music = false;
#ifndef __ANDROID__
        else if (key == "--launcher-room" && options.allowRoom && !options.launcherRoom) options.launcherRoom=true;
#endif
        else if (key == "--always-hitbox") options.alwaysHitbox = true;
        else {
            if (++i == argc) return false;
            const char* value = argv[i];
            if (key == "--content") options.content = Utf8Path(value);
            else if (key == "--archive") options.archive = Utf8Path(value);
            else if (key == "--save") options.save = Utf8Path(value);
            else if (key == "--replay" && options.allowReplay && options.replay.empty() && *value)
                options.replay = Utf8Path(value);
#ifdef __ANDROID__
            else if (key == "--room-json" && options.allowRoom && options.roomJson.empty() && *value) options.roomJson=value;
#endif
            else if (key == "--touch-config") options.touchConfig = value;
            else if (key == "--fonts") options.fonts = value;
            else if (key == "--language") options.language = value;
            else return false;
        }
    }
    if (!options.replay.empty() && (options.launcherRoom || !options.roomJson.empty())) return false;
    return !options.content.empty() || !options.archive.empty();
}

void ResolvePaths(Options& options, const char* game) {
    if (options.replay.empty() && options.save.empty()) {
        auto path = Own<SDL_free>(SDL_GetPrefPath("Eagler", game));
        Require(path != nullptr);
        options.save = Utf8Path(path.get());
    }
    if (options.replay.empty()) fs::create_directories(options.save);
    if (options.fonts.empty()) {
        const auto root = options.content / "fonts";
        if (fs::is_regular_file(root / "codepages.bin")) options.fonts = Utf8(root);
        else if (const auto* base = SDL_GetBasePath()) options.fonts = Utf8(Utf8Path(base) / "fonts");
    }
}

void Run(Game& game, const Options& options, Display display) {
    std::optional<LauncherPresentation> launch;
    if (!options.room && options.replay.empty()) {
        launch.emplace();
        if (!launch->Ok()) throw std::runtime_error("Cannot open launcher presentation");
    }
    SDL_WindowFlags flags = SDL_WINDOW_HIGH_PIXEL_DENSITY | SDL_WINDOW_RESIZABLE;
#ifdef __ANDROID__
    flags |= SDL_WINDOW_FULLSCREEN | SDL_WINDOW_OPENGL;
#endif
    if (options.fullscreen) flags |= SDL_WINDOW_FULLSCREEN;
    auto window = Own<SDL_DestroyWindow>(SDL_CreateWindow(display.title, 960, 720, flags));
    Require(window != nullptr);
    const auto id = SDL_GetWindowID(window.get());
    const char* driver = nullptr;
#ifdef EAGLER_NATIVE_TOUCH
    if (!options.touchConfig.empty()) driver = "opengles2";
#endif
    auto renderer = Own<SDL_DestroyRenderer>(SDL_CreateRenderer(window.get(), driver));
    Require(renderer != nullptr);
    SDL_SetRenderVSync(renderer.get(), options.vsync ? 1 : 0);
    auto texture = Own<SDL_DestroyTexture>(static_cast<SDL_Texture*>(nullptr));
    auto stream = Own<SDL_DestroyAudioStream>(
        SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, &display.audio, nullptr, nullptr));
    if (!stream) SDL_Log("Audio unavailable: %s", SDL_GetError());
    else SDL_ResumeAudioStreamDevice(stream.get());
#ifdef EAGLER_NATIVE_TOUCH
    TouchSession session(game, options);
#endif
    Devices devices;
#ifndef _WIN32
    SdlFullscreen fullscreen;
#endif
    bool background = false, minimized = false, focusLost = false;
    bool redraw = false, published = false, focused = true;
    double last = FrameTimeSeconds(), elapsed = 0;
    auto resume = [&] {
        devices.pads.Close();
        devices.input.keys.reset();
        devices.pressed.reset();
        game.Cancel();
        if (options.roomControls) options.roomControls->CancelInput();
        const bool active = !(background || minimized || focusLost);
        if (focused != active) game.Focus(focused = active);
        if (stream) SDL_ClearAudioStream(stream.get());
        redraw = published;
        last = FrameTimeSeconds();
        elapsed = 0;
    };
    auto draw = [&](bool current) {
        const auto* pixels = game.Pixels(current);
        if (!pixels) throw std::runtime_error("No current game surface");
        if (!texture) {
            texture.reset(SDL_CreateTexture(renderer.get(), display.format, SDL_TEXTUREACCESS_STREAMING,
                                            display.width, display.height));
            Require(texture != nullptr);
            SDL_SetTextureScaleMode(texture.get(), NearestScalingEnabled() ? SDL_SCALEMODE_NEAREST : SDL_SCALEMODE_LINEAR);
            SDL_SetTextureBlendMode(texture.get(), SDL_BLENDMODE_NONE);
        }
        Require(SDL_UpdateTexture(texture.get(), nullptr, pixels, display.width * SDL_BYTESPERPIXEL(display.format)));
        const auto view = SdlGameViewport(window.get());
        const SDL_FRect area{float(view.x), float(view.y), float(view.width), float(view.height)};
        SDL_SetRenderDrawColor(renderer.get(), 0, 0, 0, 255);
        Require(SDL_RenderClear(renderer.get()));
        Require(SDL_RenderTexture(renderer.get(), texture.get(), nullptr, &area));
        SDL_SetRenderViewport(renderer.get(), nullptr);
        game.Overlay(renderer.get());
#ifdef EAGLER_NATIVE_TOUCH
        Require(SDL_FlushRenderer(renderer.get()));
        eagler::touch::Render(window.get());
        if (!eagler::touch::Healthy()) throw std::runtime_error("Touch overlay failed");
#endif
        Require(SDL_RenderPresent(renderer.get()));
        if (!published && launch) {
            launch->Presented();
            if (!launch->Ok()) throw std::runtime_error("Cannot report the first frame");
        }
    };

    for (;;) {
        SDL_Event event;
        while (SDL_PollEvent(&event)) {
            const auto source = eagler::input::InputWindowID(event);
            if (source && source != id) continue;
            if (options.roomControls) {
                if (event.type == SDL_EVENT_FINGER_CANCELED) options.roomControls->CancelInput();
                if (options.roomControls->Pointer(window.get(),event)) continue;
            }
#ifdef EAGLER_NATIVE_TOUCH
            if (eagler::touch::ProcessEvent(event, [](int type, int index, float x, float y) {
                active->Pointer(type, index, x, y);
            })) continue;
#endif
            switch (event.type) {
            case SDL_EVENT_QUIT: case SDL_EVENT_WINDOW_CLOSE_REQUESTED: return;
            case SDL_EVENT_WILL_ENTER_BACKGROUND: background = true; resume(); break;
            case SDL_EVENT_DID_ENTER_FOREGROUND: background = false; resume(); break;
            case SDL_EVENT_WINDOW_MINIMIZED: minimized = true; resume(); break;
            case SDL_EVENT_WINDOW_RESTORED: minimized = false; resume(); break;
            case SDL_EVENT_WINDOW_FOCUS_LOST: focusLost = true; resume(); break;
            case SDL_EVENT_WINDOW_FOCUS_GAINED: focusLost = false; resume(); break;
            case SDL_EVENT_RENDER_DEVICE_RESET: case SDL_EVENT_RENDER_TARGETS_RESET:
                texture.reset(); redraw = published; break;
            case SDL_EVENT_WINDOW_EXPOSED: case SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED:
                redraw = published; break;
            case SDL_EVENT_WINDOW_ENTER_FULLSCREEN: case SDL_EVENT_WINDOW_LEAVE_FULLSCREEN:
                game.Fullscreen(event.type == SDL_EVENT_WINDOW_ENTER_FULLSCREEN); break;
            case SDL_EVENT_MOUSE_MOTION: case SDL_EVENT_MOUSE_WHEEL:
            case SDL_EVENT_MOUSE_BUTTON_DOWN: case SDL_EVENT_MOUSE_BUTTON_UP:
                game.Mouse(window.get(), event); break;
            case SDL_EVENT_FINGER_CANCELED: game.Cancel(); break;
            case SDL_EVENT_FINGER_DOWN: case SDL_EVENT_FINGER_MOTION: case SDL_EVENT_FINGER_UP: {
                const auto view = SdlGameViewport(window.get());
                game.Pointer(event.type == SDL_EVENT_FINGER_DOWN ? 0 : event.type == SDL_EVENT_FINGER_UP ? 2 : 1,
                             static_cast<int>(event.tfinger.fingerID), view.TouchX(event.tfinger.x), view.TouchY(event.tfinger.y));
                break;
            }
            case SDL_EVENT_KEY_DOWN:
                if (event.key.scancode == SDL_SCANCODE_F11 && !event.key.repeat) {
#ifdef _WIN32
                    // Keep SDL's native fullscreen events on Windows.
                    SDL_SetWindowFullscreen(window.get(), !(SDL_GetWindowFlags(window.get()) & SDL_WINDOW_FULLSCREEN));
#else
                    fullscreen.Toggle(window.get());
#endif
                    break;
                }
                [[fallthrough]];
            default: devices.Handle(event); break;
            }
        }
        if (background || minimized || focusLost) { SDL_Delay(20); continue; }
        if (redraw) { draw(true); redraw = false; continue; }
        const double now = FrameTimeSeconds(), delta = now - last;
        last = now;
        elapsed += delta;
        const unsigned due = DueFrameSlots(elapsed, display.interval, 0);
        if (!due) { SDL_Delay(1); continue; }
        elapsed = SingleFrameRemainingTime(elapsed, delta, display.interval, 0, due, false);
        Audio audio;
        auto input = devices.Sample();
        if (options.roomControls) options.roomControls->Filter(input);
        if (!game.Advance(input, audio)) return;
        if (stream && audio.bytes) {
            if (SDL_GetAudioStreamQueued(stream.get()) > SDL_AUDIO_FRAMESIZE(display.audio) * display.audio.freq / 3)
                SDL_ClearAudioStream(stream.get());
            SDL_SetAudioStreamGain(stream.get(), audio.volume);
            Require(SDL_PutAudioStreamData(stream.get(), audio.samples, audio.bytes));
        }
        draw(false);
        published = true;
    }
}
}
