#include <eagler/input/NativeTouch.hpp>
#include "../../th10/native-interruption.hpp"
#include <GLES3/gl3.h>
#include <nlohmann/json.hpp>
#include <cassert>
#include <cstdio>
#include <fstream>
#include <string>

using namespace eagler::touch;

static void verify(int width, int height, float focusX) {
    auto* window = SDL_CreateWindow("Touch surface", width, height, SDL_WINDOW_OPENGL);
    assert(window);
    auto context = SDL_GL_CreateContext(window);
    assert(context);
    glClearColor(0, 0, 0, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    Render(window);
    assert(Healthy());
    auto pixel = [&](float x) {
        unsigned char color[4]{};
        glReadPixels(int(x * width), height / 2, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE, color);
        assert(glGetError() == GL_NO_ERROR);
        return color[0] + color[1] + color[2];
    };
    assert(pixel(focusX) && pixel(1 - focusX));
    auto finger = [&](SDL_EventType type, SDL_FingerID id, float x) {
        SDL_Event event{};
        event.type = type;
        event.tfinger.windowID = SDL_GetWindowID(window);
        event.tfinger.touchID = 1;
        event.tfinger.fingerID = id;
        event.tfinger.x = x;
        event.tfinger.y = .5f;
        assert(ProcessEvent(event, nullptr));
    };
    finger(SDL_EVENT_FINGER_DOWN, 1, focusX);
    assert(Sample().focus && !Sample().fire);
    finger(SDL_EVENT_FINGER_DOWN, 2, 1 - focusX);
    auto controls = Sample();
    assert(controls.focus && controls.fire);
    finger(SDL_EVENT_FINGER_UP, 1, 1 - focusX);
    controls = Sample();
    assert(!controls.focus && controls.fire);
    SDL_Event blur{};
    blur.type = SDL_EVENT_WINDOW_FOCUS_LOST;
    blur.window.windowID = SDL_GetWindowID(window);
    ProcessEvent(blur, nullptr);
    controls = Sample();
    assert(!controls.focus && !controls.fire);
    verifyInterruptedActions(window);
    SDL_GL_DestroyContext(context);
    SDL_DestroyWindow(window);
}

int main() {
    assert(SDL_Init(SDL_INIT_VIDEO));
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_ES);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 0);
    nlohmann::json config{{"schema", "eagler-touhou/native-touch/1"}, {"fontPrefix", TOUCH_FONT_PREFIX},
        {"density", 1.5}, {"locale", 1}, {"options", nlohmann::json::object()}};
    for (const auto& [name, x] : {std::pair{"landscape", .25}, std::pair{"portrait", .75}}) {
        auto& layout = config["profiles"][name];
        layout["custom"] = true;
        for (const auto* key : {"focus","fire","bomb","joystick","escape","restart","function","thpracTab","thpracMenu"})
            layout["controls"][key] = {{"x", .5}, {"y", .8}};
        layout["controls"]["bomb"] = {{"x", .3}, {"y", .3}};
        layout["controls"]["escape"] = {{"x", .7}, {"y", .3}};
        layout["controls"]["focus"] = {{"x", x}, {"y", .5}};
        layout["controls"]["fire"] = {{"x", 1 - x}, {"y", .5}};
    }
    const auto path = "native-touch-" + std::to_string(SDL_GetTicksNS()) + ".json";
    std::ofstream(path) << config;
    const bool loaded = Configure(path.c_str(), {FireMode::Held});
    std::remove(path.c_str());
    assert(loaded);
    verify(960, 540, .25f);
    verify(540, 960, .75f);
    Shutdown();
    SDL_Quit();
}
