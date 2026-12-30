#include <eagler/input/NativeTouch.hpp>
#include <eagler/presentation/SdlGameViewport.hpp>
#include "../../th10/native-interruption.hpp"
#include "../../../ports/th08/desktop/Host.hpp"
#include "../../../common/src/input/TouchLayer.hpp"
#include <imgui.h>
#include <imgui_freetype.h>
#include <GLES3/gl3.h>
#include <nlohmann/json.hpp>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <string>
#include "panel-input.hpp"

using namespace eagler::touch;

static SDL_Rect insetsArea;

extern "C" bool SDLCALL TestGetWindowSafeArea(SDL_Window* window, SDL_Rect* area) {
    *area = insetsArea;
    return area->w > 0 || SDL_GetWindowSize(window, &area->w, &area->h);
}

// The panel owns releases of pre-existing fingers. The game must drop its
// drag immediately, even if the panel is closed before the next sample.
static void verifyPanelTouch() {
    auto* window = SDL_CreateWindow("Panel drag", 960, 540, SDL_WINDOW_OPENGL);
    assert(window);
    auto context = SDL_GL_CreateContext(window);
    assert(context);
    Render(window);
    static touhou::input::TouchController gestures;
    static touhou::input::TouchState stage;
    stage.context = 1;
    stage.ready = true;
    stage.x = 255;
    stage.y = 240;
    auto sample = [] {
        SyncControls(gestures);
        return gestures.sample(stage, SDL_GetTicks(), false, false);
    };
    auto finger = [&](SDL_EventType type, SDL_FingerID id, float x, float y = .6f) {
        SDL_Event event{};
        event.type = type;
        event.tfinger.windowID = SDL_GetWindowID(window);
        event.tfinger.touchID = 1;
        event.tfinger.fingerID = id;
        event.tfinger.x = x;
        event.tfinger.y = y;
        assert(ProcessEvent(event, [](int type, int id, float x, float y) {
            SyncControls(gestures);
            gestures.pointer(type, id, x, y, SDL_GetTicks(), stage, false);
        }, [] { gestures.cancel_transient(); }));
    };
    auto interrupt = [&](bool sampled) {
        finger(SDL_EVENT_FINGER_DOWN, 2, .95f, .095f);
        finger(SDL_EVENT_FINGER_UP, 2, .95f, .095f);
        assert(CapturesInput());
        if (sampled) assert(!sample().motion);
        finger(SDL_EVENT_FINGER_UP, 1, .51f);
        SDL_Event escape{};
        escape.key.windowID = SDL_GetWindowID(window);
        escape.key.scancode = SDL_SCANCODE_ESCAPE;
        escape.key.key = SDLK_ESCAPE;
        for (auto type : {SDL_EVENT_KEY_DOWN, SDL_EVENT_KEY_UP}) {
            escape.type = type;
            assert(ProcessEvent(escape, nullptr));
        }
        assert(!CapturesInput());
    };
    for (bool sampled : {false, true}) {
        assert(!sample().motion);
        finger(SDL_EVENT_FINGER_DOWN, 1, .45f);
        finger(SDL_EVENT_FINGER_MOTION, 1, .51f);
        assert(sample().x > stage.x);
        interrupt(sampled);
        assert(!sample().motion);
        finger(SDL_EVENT_FINGER_DOWN, 3, .45f);
        finger(SDL_EVENT_FINGER_MOTION, 3, .39f);
        const auto next = sample();
        assert(next.motion == 2 && next.x < stage.x && !next.keys[16]);
        finger(SDL_EVENT_FINGER_UP, 3, .39f);
    }
    // A new single tap in the title menu should confirm.
    stage.context = 0;
    finger(SDL_EVENT_FINGER_DOWN, 1, .51f);
    interrupt(true);
    finger(SDL_EVENT_FINGER_DOWN, 3, .51f);
    finger(SDL_EVENT_FINGER_UP, 3, .51f);
    const auto tap = sample();
    assert(tap.keys[90] && !tap.keys[27]);
    // A deliberate two-finger gesture must still issue Back.
    for (int n = 0; n < 3; ++n) sample();
    finger(SDL_EVENT_FINGER_DOWN, 4, .45f);
    finger(SDL_EVENT_FINGER_DOWN, 5, .51f);
    finger(SDL_EVENT_FINGER_UP, 5, .51f);
    finger(SDL_EVENT_FINGER_UP, 4, .45f);
    const auto back = sample();
    assert(back.keys[27] && !back.keys[90]);
    Shutdown();
    SDL_GL_DestroyContext(context);
    SDL_DestroyWindow(window);
}

static void verifyPinch(SDL_Window* window) {
    // Two devices can report the same finger ID. Project each game point
    // back through the destination used for the next framebuffer blit.
    static int contact, phase;
    static float gameX, gameY;
    auto send = [&](SDL_EventType type, SDL_TouchID device, float x, float y) {
        SDL_Event event{};
        event.type = type;
        event.tfinger.windowID = SDL_GetWindowID(window);
        event.tfinger.touchID = device;
        event.tfinger.fingerID = 1;
        event.tfinger.x = x;
        event.tfinger.y = y;
        phase = -1;
        assert(ProcessEvent(event, [](int type, int id, float x, float y) {
            phase = type;
            contact = id;
            gameX = x;
            gameY = y;
        }));
        assert(phase == (type == SDL_EVENT_FINGER_DOWN ? 0 : type == SDL_EVENT_FINGER_UP ? 2 : 1));
        const auto view = eagler::presentation::SdlGameViewport(window);
        assert(std::abs(view.x + gameX * view.width - x * view.drawableWidth) < .01f);
        assert(std::abs(view.y + gameY * view.height - y * view.drawableHeight) < .01f);
        return contact;
    };
    const auto initial = eagler::presentation::SdlGameViewport(window);
    // The custom joystick owns the center. Start both contacts on the playfield.
    constexpr float playfieldY = .25f;
    const int first = send(SDL_EVENT_FINGER_DOWN, 1, .45f, playfieldY);
    const int second = send(SDL_EVENT_FINGER_DOWN, 2, .65f, playfieldY);
    assert(first != second);
    assert(send(SDL_EVENT_FINGER_MOTION, 1, .325f, .375f) == first);
    assert(eagler::presentation::SdlGameViewport(window).width > initial.width);
    assert(send(SDL_EVENT_FINGER_MOTION, 2, .75f, .6f) == second);
    assert(send(SDL_EVENT_FINGER_UP, 2, .75f, .6f) == second);
    assert(send(SDL_EVENT_FINGER_MOTION, 1, .4f, .42f) == first);
    assert(send(SDL_EVENT_FINGER_UP, 1, .4f, .42f) == first);

    // SDL finger ids are device-local. A stale cancellation cannot kill
    // another device's active drag or deliver a synthetic up to the game.
    const int drag = send(SDL_EVENT_FINGER_DOWN, 1, .45f, playfieldY);
    const int slow = send(SDL_EVENT_FINGER_DOWN, 2, .65f, playfieldY);
    SDL_TouchFingerEvent lost{};
    lost.type = SDL_EVENT_FINGER_CANCELED;
    lost.windowID = SDL_GetWindowID(window) + 1;
    lost.touchID = 2;
    lost.fingerID = 1;
    assert(CancelFinger(lost) == 0);
    lost.windowID = SDL_GetWindowID(window);
    assert(CancelFinger(lost) == slow);
    assert(CancelFinger(lost) == 0);
    assert(send(SDL_EVENT_FINGER_MOTION, 1, .46f, playfieldY) == drag);
    assert(send(SDL_EVENT_FINGER_UP, 1, .46f, playfieldY) == drag);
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
    SDL_TouchFingerEvent lost{};
    lost.type = SDL_EVENT_FINGER_CANCELED;
    lost.windowID = SDL_GetWindowID(window);
    lost.touchID = 1;
    lost.fingerID = 1;
    assert(CancelFinger(lost) == 0);
    assert(!Sample().focus && Sample().fire);
    finger(SDL_EVENT_FINGER_UP, 1, 1 - focusX);
    controls = Sample();
    assert(!controls.focus && controls.fire);
    // A local result screen temporarily frees even custom action positions.
    assert(SetGameState(false, false, false, true));
    assert(!Sample().fire);
    glClear(GL_COLOR_BUFFER_BIT);
    Render(window);
    assert(!pixel(focusX) && !pixel(1 - focusX));
    finger(SDL_EVENT_FINGER_DOWN, 3, focusX);
    assert(!Sample().focus);
    assert(SetGameState(false, false, false));
    Render(window);
    assert(pixel(focusX) && pixel(1 - focusX));
    finger(SDL_EVENT_FINGER_DOWN, 2, 1 - focusX);
    assert(Sample().fire);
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
    verifyPinch(window);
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

static void joystick(int width, int height, SDL_Rect safe, float left, float top, float scale, float diameter = 168) {
    insetsArea = safe;
    auto* window = SDL_CreateWindow("Joystick controls", width, height, SDL_WINDOW_OPENGL);
    assert(window);
    auto context = SDL_GL_CreateContext(window);
    assert(context);
    SetGameState(false, true, false);
    SetCallbacks(nullptr, nullptr, [] {});
    glClearColor(0, 0, 0, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    Render(window);
    assert(Healthy());
    enum class Target { Button, Gesture, Ignored };
    auto finger = [&](SDL_EventType type, int id, float x, float y, Target target = Target::Button) {
        unsigned char pixel[4]{};
        glReadPixels(int(x), height - 1 - int(y), 1, 1, GL_RGBA, GL_UNSIGNED_BYTE, pixel);
        const bool visible = pixel[0] || pixel[1] || pixel[2];
        assert(glGetError() == GL_NO_ERROR && visible == (target == Target::Button));
        SDL_Event event{};
        event.type = type;
        event.tfinger.windowID = SDL_GetWindowID(window);
        event.tfinger.touchID = 1;
        event.tfinger.fingerID = id;
        event.tfinger.x = x / width;
        event.tfinger.y = y / height;
        static bool forwarded;
        forwarded = false;
        assert(ProcessEvent(event, [](int, int, float, float) { forwarded = true; }));
        assert(forwarded == (target == Target::Gesture));
        return Sample();
    };
    const auto press = [&](int id, float x, float y) {
        return finger(SDL_EVENT_FINGER_DOWN, id, x, y);
    };
    // The left thumb may keep moving while the right uses any action.
    const auto stickY = std::min(height - 12, safe.y + safe.h) - 9 - diameter / 2;
    const auto stick = press(1, 150, stickY);
    assert(stick.joystickX > 0 && !stick.joystickY && !stick.bomb);
    const auto action = [&](int id, float x, float y) {
        const auto held = press(id, left + x * scale, top + y * scale);
        assert(held.joystickX == stick.joystickX && held.joystickY == stick.joystickY);
        return held;
    };
    assert(action(2, 48, 180).bomb == 1);
    assert(action(3, 48, 96).focus);
    const auto held = action(4, 32, 30);
    assert(held.fire && held.focus && held.bomb == 1);
    action(5, 136, 164);
    assert(KeyDown('C'));
    action(6, 116, 30);
    assert(PracticePanelsVisible());
    action(8, 48, 96);
    // Near Escape's bottom edge, the old layout hit Restart. A narrow
    // portrait also placed the Settings button on Escape's center.
    const int pauseTop = width == 270 ? 123 : 45;
    assert(press(11, 54, pauseTop + 55).escape == 1 && !KeyDown('R'));
    const bool beside = height == 405;
    press(12, beside ? 129 : 51, pauseTop + (beside ? 30 : 108));
    assert(KeyDown('R'));
    const bool portrait = height > width;
    press(7, safe.x + safe.w - (portrait ? 207 : 39), safe.y + (portrait ? 39 : 195));
    assert(CapturesInput());
    // A motion and a partial release behind the panel cannot reactivate
    // the old stick or the second held Focus when the panel closes.
    finger(SDL_EVENT_FINGER_MOTION, 1, 50, stickY);
    finger(SDL_EVENT_FINGER_UP, 3, left + 48 * scale, top + 96 * scale);
    SDL_Event escape{};
    escape.type = SDL_EVENT_KEY_DOWN;
    escape.key.key = SDLK_ESCAPE;
    assert(ProcessEvent(escape, nullptr) && !CapturesInput());
    const auto released = Sample();
    assert(!released.joystickX && !released.joystickY && !released.focus && !released.fire && !KeyDown('C'));
    assert(press(9, 150, stickY).joystickX == stick.joystickX);
    assert(finger(SDL_EVENT_FINGER_UP, 1, 50, stickY).joystickX == stick.joystickX);
    assert(action(10, 48, 96).focus);
    SDL_Event background{};
    background.type = SDL_EVENT_WILL_ENTER_BACKGROUND;
    ProcessEvent(background, nullptr);
    assert(!Sample().joystickX && !Sample().focus);

    // Freed regions accept menu taps. Direction, Escape and tools remain live.
    assert(SetGameState(false, false, false, true));
    glClear(GL_COLOR_BUFFER_BIT);
    Render(window);
    const auto menu = press(1, 150, stickY);
    assert(menu.joystickX == stick.joystickX);
    assert(!SetGameState(false, false, false, true));
    assert(press(2, 54, pauseTop + 55).escape == menu.escape + 1);
    const auto tap = [&](float x, float y) {
        const auto c = finger(SDL_EVENT_FINGER_DOWN, 3, x, y, Target::Gesture);
        assert(!c.fire && !c.focus && c.bomb == menu.bomb && !KeyDown('C') && !KeyDown('R'));
        assert(c.joystickX == stick.joystickX);
        finger(SDL_EVENT_FINGER_UP, 3, x, y, Target::Gesture);
    };
    for (const auto [x, y] : {std::pair{32, 30}, {48, 96}, {48, 180}, {136, 164}})
        tap(left + x * scale, top + y * scale);
    tap(beside ? 129 : 51, pauseTop + (beside ? 30 : 108));
    press(7, safe.x + safe.w - (portrait ? 207 : 39), safe.y + (portrait ? 39 : 195));
    assert(CapturesInput());
    assert(ProcessEvent(escape, nullptr) && !CapturesInput());

    // A finished spectator can navigate local results while the room stays read-only.
    assert(SetGameState(true, false, false, true));
    Render(window);
    const auto viewer = press(1, 150, stickY);
    assert(viewer.joystickX == stick.joystickX);
    assert(press(2, 54, pauseTop + 55).escape == viewer.escape + 1);
    tap(left + 48 * scale, top + 180 * scale);

    // Standalone replay playback must still suppress even a blank-area tap.
    SetReplayMode(true);
    assert(SetGameState(true, false, false));
    glClear(GL_COLOR_BUFFER_BIT);
    Render(window);
    assert(!finger(SDL_EVENT_FINGER_DOWN, 4, 150, stickY, Target::Ignored).enabled);
    finger(SDL_EVENT_FINGER_UP, 4, 150, stickY, Target::Ignored);
    SetReplayMode(false);
    assert(SetGameState(false, false, false));
    Render(window);
    assert(press(1, 150, stickY).joystickX == stick.joystickX);
    assert(action(2, 48, 180).bomb == menu.bomb + 1);
    assert(action(3, 48, 96).focus);
    assert(action(4, 32, 30).fire);
    action(5, 136, 164);
    assert(KeyDown('C'));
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
        {"density", 1.5}, {"locale", 1}, {"magnifierEnabled", true}, {"options", nlohmann::json::object()}};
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
    auto panel = config;
    panel["magnifierEnabled"] = false;
    std::ofstream(path) << panel;
    assert(Configure(path.c_str(), {FireMode::Held}));
    verifyPanelInput();
    panel["options"] = {{"touchMovementMode", "touch-unlimited"}, {"touchFocusMode", "two-finger"}};
    std::ofstream(path) << panel;
    assert(Configure(path.c_str(), {FireMode::Held}));
    verifyPanelTouch();
    std::ofstream(path) << config;
    assert(Configure(path.c_str(), {FireMode::Held}));
    verify(960, 540, .25f);
    verify(540, 960, .75f);
    Shutdown();
    // Muting the toggle during results must preserve the saved auto-fire setting.
    assert(Configure(path.c_str()));
    assert(Sample().fire);
    assert(SetGameState(false, false, false, true) && !Sample().fire);
    assert(SetGameState(false, false, false) && Sample().fire);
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
    config["functionKey"] = {{"keyCode", 'C'}, {"label", "C"}, {"hold", true}};
    for (const auto mode : {"joystick", "joystick-free"}) {
        config["options"] = {{"touchMovementMode", mode}, {"thpracTouchControlsEnabled", true},
                             {"restartButtonEnabled", true}};
        std::ofstream(path) << config;
        assert(Configure(path.c_str(), {FireMode::Held}));
        joystick(540, 960, {0, 36, 540, 852}, 267, 537, 1.5f);
        assert(Configure(path.c_str(), {FireMode::Held, false}));
        joystick(960, 540, {0, 36, 888, 504}, 549, 126, 1.5f);
        assert(Configure(path.c_str(), {FireMode::Held}));
        joystick(960, 405, {0, 36, 960, 297}, 861 - 168 * 279.f / 228, 45, 279.f / 228);
        // At 180dp the rows stack above the stick and both circles have
        // fractional logical diameters. Exercise the rounded hit regions.
        assert(Configure(path.c_str(), {FireMode::Held}));
        joystick(270, 960, {0, 36, 270, 852}, 21, 715 - 228 * 228.f / 168, 228.f / 168, 152);
    }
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
