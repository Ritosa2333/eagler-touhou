#include "TitleSession.hpp"
#include "MainSettings.hpp"
#include <SDL3/SDL.h>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <cstdio>
#include <stdexcept>

using Json = nlohmann::json;
namespace fs = std::filesystem;
using th128::sdl::MainSettings;

struct VirtualPad {
    SDL_JoystickID id = 0;
    SDL_Joystick *joystick = nullptr;
    VirtualPad() {
        SDL_VirtualJoystickDesc desc{};
        SDL_INIT_INTERFACE(&desc);
        desc.name = "TH128 options";
        desc.type = SDL_JOYSTICK_TYPE_GAMEPAD;
        desc.nbuttons = 10;
        desc.naxes = 2;
        id = SDL_AttachVirtualJoystick(&desc);
        joystick = SDL_OpenJoystick(id);
        if (!joystick || !SDL_SetJoystickVirtualButton(joystick, 1, true))
            throw std::runtime_error(SDL_GetError());
        SDL_UpdateJoysticks();
    }
    ~VirtualPad() {
        SDL_CloseJoystick(joystick);
        SDL_DetachVirtualJoystick(id);
    }
};

int main(int argc, char **argv) try {
    using th128::sdl::TitleSession;
    if (argc != 3)
        return 2;
    th128::sdl::Options options;
    options.archive = argv[1];
    const auto directory =
        fs::path(argv[2]) / std::to_string(std::chrono::steady_clock::now().time_since_epoch().count());
    fs::create_directories(directory);
    options.save = options.content = directory.string();
    const auto path = directory / "th128-main-settings.json";
    const Json profile = Json::parse(R"({"schema":"th128-owned-main-settings/1","revision":4,"bgm":70,
        "se":25,"rapid":1,"mapping":[0,1,3,2,4],"seenMask":5,
        "results":[{"stage":1,"rank":0,"score":100,"complete":false}]})");
    MainSettings fresh;
    if (fresh.load(options.save) || fs::exists(path))
        throw std::runtime_error("opening a new profile altered progress");
    fresh.sync({{"keyPrepared", 1},
                {"bgmVolume", 100},
                {"seVolume", 75},
                {"rapid", 0},
                {"keyCommitted", {0, 1, 3, 2, 4}}});
    if (Json::parse(std::ifstream(path)).at("revision") != 1)
        throw std::runtime_error("first settings commit");
    std::ofstream(path) << profile;
    MainSettings stale;
    stale.load(options.save);
    options.noVsync = true;
    TitleSession title(options);
    int frames = 0, draws = 0;
    auto advance = [&](unsigned keys = 0, unsigned buttons = 0) {
        const auto action = title.tick(keys, keys, buttons);
        ++frames;
        draws += title.drawCount();
        return action;
    };
    auto ready = [&](int expected) {
        for (int i = 0; i < 150 && (!title.ready() || title.page() != expected); ++i)
            advance();
        if (!title.ready() || title.page() != expected || !title.drawCount())
            throw std::runtime_error("title page not ready");
    };
    ready(0);
    advance(1);
    ready(1);
    advance();
    advance(1);
    ready(2);
    advance();
    if (advance(1) != TitleSession::Action::Play)
        throw std::runtime_error("route not submitted");
    for (int route = 0; route < 3; ++route) {
        if (route) {
            advance();
            advance(128);
            advance();
            if (advance(1) != TitleSession::Action::Play)
                throw std::runtime_error("route change not submitted");
        }
        if (title.selection() != route)
            throw std::runtime_error("route selection not retained");
        try {
            title.startStage();
            throw std::runtime_error("accepted absent stage tables");
        } catch (const std::runtime_error &error) {
            if (std::string(error.what()).find("runtime/th128-tables.bin") == std::string::npos)
                throw;
        }
        ready(2);
    }
    advance();
    advance(2);
    ready(1);
    advance();
    advance(2);
    ready(0);
    VirtualPad pad;
    unsigned buttons = 0;
    if (title.samplePad(pad.joystick, -1, buttons) != 2 || buttons != 2 ||
        title.samplePad(pad.joystick, 1, buttons) != 1 || buttons != 0)
        throw std::runtime_error("raw or launcher pad routing");
    const auto press = [&](unsigned key) {
        advance();
        advance(key);
    };
    for (int i = 0; i < 4; ++i)
        press(32);
    press(1);
    ready(3);
    press(64);
    press(32);
    press(32);
    for (const bool commit : {false, true}) {
        press(1);
        ready(4);
        if (title.samplePad(pad.joystick, 1, buttons) || buttons != 2)
            throw std::runtime_error("KeyConfig did not isolate raw buttons");
        advance(0, buttons);
        press(16);
        press(commit ? 1 : 2);
        ready(3);
        if (title.samplePad(pad.joystick, -1, buttons) != (commit ? 1 : 2))
            throw std::runtime_error("cancelled or committed button swap");
    }
    auto expected = profile;
    expected["revision"] = 6;
    expected["bgm"] = 65;
    expected["mapping"] = {1, 0, 3, 2, 4};
    if (Json::parse(std::ifstream(path)) != expected)
        throw std::runtime_error("options did not preserve progress or pending keys escaped");
    MainSettings restored;
    if (restored.load(options.save) != 5 || restored.bgm != 65 || restored.se != 25 || restored.rapid != 1 ||
        restored.mapping[0] != 1 || restored.mapping[1] != 0)
        throw std::runtime_error("reload settings");
    try {
        stale.sync({{"keyPrepared", 1},
                    {"bgmVolume", 55},
                    {"seVolume", 25},
                    {"rapid", 1},
                    {"keyCommitted", {0, 1, 3, 2, 4}}});
        throw std::runtime_error("stale session overwrote settings");
    } catch (const std::runtime_error &error) {
        if (std::string(error.what()).find("different session") == std::string::npos)
            throw;
    }
    if (Json::parse(std::ifstream(path)) != expected)
        throw std::runtime_error("stale profile write");
    press(2);
    press(2);
    ready(0);
    advance();
    advance(2);
    if (title.selection() != 6)
        throw std::runtime_error("cancel did not select quit");
    advance();
    if (advance(1) != TitleSession::Action::Quit)
        throw std::runtime_error("quit not acknowledged");
    expected["mapping"] = {1, 1, 3, 2, 4};
    std::ofstream(path) << expected;
    try {
        MainSettings{}.load(options.save);
        throw std::runtime_error("accepted duplicate bindings");
    } catch (const std::runtime_error &error) {
        if (std::string(error.what()).find("Invalid TH128 settings") == std::string::npos)
            throw;
    }
    fs::remove(path);
    fs::remove(directory);
    std::printf("TH128: %d presented frames, %d draw records, routes, options, raw pad and quit accepted\n",
                frames, draws);
    return 0;
} catch (const std::exception &e) {
    std::fprintf(stderr, "%s\n", e.what());
    return 1;
}
