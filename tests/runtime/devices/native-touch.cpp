#include <eagler/input/NativeTouch.hpp>
#include "../../th10/native-interruption.hpp"
#include "../../../ports/th08/desktop/Host.hpp"
#include "../../../common/src/input/TouchLayer.hpp"
#include <imgui.h>
#include <imgui_freetype.h>
#include <GLES3/gl3.h>
#include <nlohmann/json.hpp>
#include <cassert>
#include <cstdio>
#include <fstream>
#include <string>

using namespace eagler::touch;

static SDL_Rect insetsArea;

extern "C" bool SDLCALL TestGetWindowSafeArea(SDL_Window* window, SDL_Rect* area) {
    *area = insetsArea;
    return area->w > 0 || SDL_GetWindowSize(window, &area->w, &area->h);
}

static void verify(int width, int height, float focusX) {
    auto* window = SDL_CreateWindow("Touch surface", width, height, SDL_WINDOW_OPENGL | SDL_WINDOW_HIDDEN);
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
    auto finger = [&](SDL_EventType type, SDL_FingerID id, float x, float y = .5f) {
        SDL_Event event{};
        event.type = type;
        event.tfinger.windowID = SDL_GetWindowID(window);
        event.tfinger.touchID = 1;
        event.tfinger.fingerID = id;
        event.tfinger.x = x;
        event.tfinger.y = y;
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

    // TH08 shares this controller with TH10. Pass the actual SDL sample
    // through the TH08 host so a second axis conversion cannot saturate it.
    struct Practice { bool replay=false, enabled=false, menu=false; };
    struct Session { Practice practice; };
    struct App { Session session; };
    struct Runtime { App app; } runtime;
    touhou::input::TouchController stick;
    auto sync = [&] { th08::desktop::sync_controls(runtime, stick, [] {}); };
    sync();
    assert(stick.mode == 3);
    finger(SDL_EVENT_FINGER_DOWN, 4, .5f + 33.f / width);
    sync();
    assert(stick.stick_x > .46f && stick.stick_x < .54f && stick.stick_y == 0);
    finger(SDL_EVENT_FINGER_MOTION, 4, .5f, .5f - 33.f / height);
    sync();
    assert(stick.stick_y < -.46f && stick.stick_y > -.54f && stick.stick_x == 0);
    finger(SDL_EVENT_FINGER_UP, 4, .5f);
    sync();
    assert(stick.stick_x == 0 && stick.stick_y == 0);

    // A system bar can change the safe area without resizing the window.
    // Explicit placements remain relative to that area in both orientations.
    const bool portrait = height > width;
    insetsArea = portrait ? SDL_Rect{0, 36, 540, 852} : SDL_Rect{0, 36, 888, 504};
    Render(window);
    const float x = (portrait ? 399.f : 231.f) / width;
    const float y = (portrait ? 462.f : 282.f) / height;
    finger(SDL_EVENT_FINGER_DOWN, 3, x, y);
    assert(Sample().focus && !Sample().fire);
    finger(SDL_EVENT_FINGER_UP, 3, x, y);
    assert(!Sample().focus);
    insetsArea = {};
    SDL_GL_DestroyContext(context);
    SDL_DestroyWindow(window);
}

static void defaults(int width, int height, SDL_Rect safe, float left, float top, float scale) {
    insetsArea = safe;
    auto* window = SDL_CreateWindow("Touch controls", width, height, SDL_WINDOW_OPENGL | SDL_WINDOW_HIDDEN);
    assert(window);
    auto context = SDL_GL_CreateContext(window);
    assert(context);
    glClearColor(0, 0, 0, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    Render(window);
    assert(Healthy());

    auto press = [&](float dx, float dy, bool focus, bool fire, int bombs) {
        const auto before = Sample().bomb;
        SDL_Event event{};
        event.tfinger.windowID = SDL_GetWindowID(window);
        event.tfinger.touchID = event.tfinger.fingerID = 1;
        event.tfinger.x = (left + dx * scale) / width;
        event.tfinger.y = (top + dy * scale) / height;
        event.type = SDL_EVENT_FINGER_DOWN;
        assert(ProcessEvent(event, nullptr));
        const auto held = Sample();
        assert(held.focus == focus && held.fire == fire && held.bomb == before + bombs);
        event.type = SDL_EVENT_FINGER_UP;
        assert(ProcessEvent(event, nullptr));
        assert(!Sample().focus && !Sample().fire);
    };
    // In portrait the 48dp bottom inset used to push Bomb through Focus.
    // Locate the visible bottom edge at x=194, outside the Bomb circle.
    // Hitting the same row at x=93 must still hold Focus, not spend a bomb.
    if (width == 540 && height == 960 && safe.h == 852) {
        unsigned char column[960][4]{};
        glReadPixels(194, 0, 1, height, GL_RGBA, GL_UNSIGNED_BYTE, column);
        assert(glGetError() == GL_NO_ERROR);
        int row = 0;
        while (row < height && !column[row][0]) ++row;
        assert(row < height);
        const float y = height - 1 - row - 14 * scale;
        press(48, (y - top) / scale, true, false, 0);
    }
    // Check both ends of each row and both gaps.
    for (float dy : {2.f, 58.f}) press(32, dy, false, true, 0);
    for (float dy : {70.f, 100.f, 122.f}) press(48, dy, true, false, 0);
    for (float dy : {64.f, 128.f}) press(48, dy, false, false, 0);
    for (float dy : {134.f, 147.f, 226.f}) press(48, dy, false, false, 1);
    Shutdown();
    SDL_GL_DestroyContext(context);
    SDL_DestroyWindow(window);
}

int main() {
    SDL_SetHint(SDL_HINT_OPENGL_ES_DRIVER, "1");
    assert(SDL_Init(SDL_INIT_VIDEO));
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_ES);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 0);
    nlohmann::json config{{"schema", "eagler-touhou/native-touch/1"}, {"fontPrefix", TOUCH_FONT_PREFIX "-sc"},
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
        layout["controls"]["joystick"] = {{"x", .5}, {"y", .5}};
    }
    config["options"]["touchMovementMode"] = "joystick-free";
    const auto path = "native-touch-" + std::to_string(SDL_GetTicksNS()) + ".json";
    std::ofstream(path) << config;
    assert(Configure(path.c_str(), {FireMode::Held}));
    verify(960, 540, .25f);
    verify(540, 960, .75f);
    Shutdown();
    config["options"].erase("touchMovementMode");
    for (const auto* name : {"portrait", "landscape"}) config["profiles"][name]["custom"] = false;
    std::ofstream(path) << config;
    const auto layout = [&](int w, int h, SDL_Rect safe, float x, float y, float scale) {
        assert(Configure(path.c_str(), {FireMode::Held}));
        defaults(w, h, safe, x, y, scale);
    };
    layout(540, 960, {0, 36, 540, 852}, 21, 537, 1.5f);
    layout(960, 540, {0, 36, 888, 504}, 84, 126, 1.5f);
    layout(540, 960, {0, 0, 540, 960}, 21, 594, 1.5f);
    // 405px minus the insets and both 6dp margins leaves 279px for 228dp.
    layout(960, 405, {0, 36, 960, 297}, 84, 45, 279.f / 228);
    // The narrow layout is constrained by width instead of height.
    layout(270, 960, {0, 0, 270, 960}, 21, 594, 228.f / 168);
    // TH03 sends U+21E7 for its held Shift button. Test the actual ImGui atlas
    // so a font fallback to '?' cannot pass by matching the configured text.
    config["functionKey"] = {{"keyCode", 16}, {"label", "\u21e7"}, {"hold", true}};
    for (const auto* prefix : {TOUCH_FONT_PREFIX "-sc", TOUCH_FONT_PREFIX "-jp"}) {
        config["fontPrefix"] = prefix;
        std::ofstream(path) << config;
        assert(Configure(path.c_str(), {FireMode::Held}));
        ImFontAtlas atlas;
        assert(detail::AddControlFonts(atlas));
        assert(ImGuiFreeType::BuildFontAtlas(&atlas, 0));
        assert(atlas.Fonts[0]->FindGlyphNoFallback(0x21e7));
        Shutdown();
    }
    std::remove(path.c_str());
    SDL_Quit();
}
