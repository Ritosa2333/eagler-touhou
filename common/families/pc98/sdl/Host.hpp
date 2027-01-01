#pragma once
#include <SDL3/SDL.h>
#include <array>
#include <bitset>
#include <cstdint>
#include <filesystem>
#include <string>

namespace eagler::pc98 {

class Room;
struct Input;

// Native multiplayer can intercept the prompt before gameplay translates
// a key or touch into a local action. Local runs have no room controls.
struct RoomControls {
    virtual void CancelInput()=0;
    virtual bool Pointer(SDL_Window*,const SDL_Event&)=0;
    virtual void Filter(Input&)=0;
};

struct Options {
    Room* room=nullptr;
    bool allowRoom=false,launcherRoom=false;
    bool allowReplay = false;
    std::string roomJson;
    std::filesystem::path content, archive, save, replay;
    std::string touchConfig, fonts, language = "ja";
    bool fullscreen = false, vsync = true, music = true, alwaysHitbox = false;
    RoomControls* roomControls=nullptr;
};
bool ParseOptions(Options&, int argc, char** argv);
void ResolvePaths(Options&, const char* game);

struct Input {
    std::bitset<SDL_SCANCODE_COUNT> keys;
    std::array<SDL_Gamepad*, 2> pads{};
    bool touch = false, fire = false, focus = false, unlimited = true;
    float sensitivity = 1.5f, joystickX = 0, joystickY = 0;
    unsigned bombs = 0, escapes = 0;
};

struct Audio {
    const void* samples = nullptr;
    int bytes = 0;
    float volume = 1;
};

class Game {
public:
    virtual ~Game() = default;
    virtual void Pointer(int type, int id, float x, float y) = 0;
    virtual void Cancel() = 0;
    virtual void Focus(bool) {}
    virtual void Mouse(SDL_Window*, const SDL_Event&) {}
    virtual void Fullscreen(bool) {}
    virtual void SetVolumes(int music, int effects) = 0;
    // Only Advance may poll logical input or publish audio. A wakeup,
    // resize or device restore can only request the current pixels again.
    virtual bool Advance(const Input&, Audio&) = 0;
    virtual const void* Pixels(bool current) = 0;
    virtual void Overlay(SDL_Renderer*) {}
};

struct Display {
    const char* title;
    double interval;
    SDL_AudioSpec audio;
    int width = 640, height = 400;
    SDL_PixelFormat format = SDL_PIXELFORMAT_RGBA32;
};

void Run(Game& game, const Options& options, Display display);
}
