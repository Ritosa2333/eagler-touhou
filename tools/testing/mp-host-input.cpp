// Run with a desktop SDL video driver. No game data, room or saved config needed.
#include <SDL3/SDL.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/input/LauncherGamepad.hpp>

// SDL_PushEvent does not change the physical key array. Supply held keys
// separately while using the real event queue, windows and launcher mapping.
static bool held[SDL_SCANCODE_COUNT]{};
#define SDL_GetKeyboardState(count) held
#include <eagler/input/LauncherKeyboard.hpp>
#undef SDL_GetKeyboardState

#define CHECK(expr) do { if (!(expr)) { std::fprintf(stderr, "line %d: %s (%s)\n", \
    __LINE__, #expr, SDL_GetError()); std::exit(1); } } while (0)

// Only the overlay and game callbacks are stand-ins. Both event pumps,
// TH08's keyboard map and TH11's controller lifetime are the host sources.
#define EAGLER_WEB_ROOM_HUD
namespace eagler::overlay {
bool editing = false;
unsigned events = 0;
bool HandleRoomChatEvent(const SDL_Event& e) {
    if (input::InputWindowID(e)) ++events;
    return editing && (e.type == SDL_EVENT_KEY_DOWN || e.type == SDL_EVENT_KEY_UP);
}
bool RoomChatCapturesKeyboard() { return editing; }
}
namespace host08 {
using u32 = unsigned;
using u8 = unsigned char;
SDL_Gamepad* gamepad = nullptr;
bool closing = false;
namespace desktop { void request_stop() { closing = true; } }
namespace ThpracUi { void process_event(const SDL_Event&) {} }
void cancel_touch() {}
void pointer(int, int, float, float) {}
bool th08_browser_keyboard() { return false; }
#include "../../ports/th08-mp/web/cpp/sdl/HostInput.inc"
}
namespace host11 {
SDL_Joystick* controller = nullptr;
SDL_Scancode desktop_command = SDL_SCANCODE_UNKNOWN;
bool closing = false;
void clear_inputs() { SDL_ResetKeyboard(); }
void cancel_touch() {}
void touch_event(int, int, float, float) {}
#include "../../ports/th11-mp/web/cpp/sdl/HostInput.inc"
}

static void send(SDL_EventType type, SDL_WindowID id = 0, SDL_Scancode code = SDL_SCANCODE_Z) {
    SDL_Event e{};
    e.type = type;
    if (type == SDL_EVENT_KEY_DOWN || type == SDL_EVENT_KEY_UP) {
        e.key.windowID = id;
        e.key.scancode = code;
        e.key.down = type == SDL_EVENT_KEY_DOWN;
    } else e.window.windowID = id;
    CHECK(SDL_PushEvent(&e));
}

static void keyboard(SDL_WindowID id, bool swap) {
    for (auto& key : host08::keyboard_map) key.native = SDL_GetScancodeFromName(key.sdl);
    auto sample = [](int z, int x) {
        unsigned char keys[256];
        host08::poll_input_events();
        host08::sample_keyboard(keys);
        CHECK(keys[90] == z && keys[88] == x);
    };
    send(SDL_EVENT_KEY_DOWN, id);
    send(SDL_EVENT_KEY_UP, id);
    sample(swap ? 0 : 128, swap ? 128 : 0);
    sample(0, 0);
    send(SDL_EVENT_KEY_DOWN, id, SDL_SCANCODE_X);
    held[SDL_SCANCODE_X] = true;
    for (int i = 0; i < 3; ++i) sample(swap ? 128 : 0, swap ? 0 : 128);
    held[SDL_SCANCODE_X] = false;
    send(SDL_EVENT_KEY_UP, id, SDL_SCANCODE_X);
    sample(0, 0);
    eagler::overlay::editing = true;
    held[SDL_SCANCODE_Z] = true;
    send(SDL_EVENT_KEY_DOWN, id);
    sample(0, 0);
    held[SDL_SCANCODE_Z] = false;
    send(SDL_EVENT_KEY_UP, id);
    eagler::overlay::editing = false;
    sample(0, 0);
}

static void windows(SDL_WindowID own, void (*pump)(), bool& closing, SDL_Scancode target) {
    auto* other = SDL_CreateWindow("other", 64, 64, SDL_WINDOW_HIDDEN);
    CHECK(other);
    const auto foreign = SDL_GetWindowID(other);
    pump();
    auto& keyboard = eagler::input::Keyboard();
    for (int stale = 0; stale <= 1; ++stale) {
        if (stale) SDL_DestroyWindow(other);
        const auto before = eagler::overlay::events;
        send(SDL_EVENT_KEY_DOWN, foreign);
        send(SDL_EVENT_WINDOW_CLOSE_REQUESTED, foreign);
        pump();
        CHECK(!closing && !keyboard.Sample(held)[target]);
        CHECK(eagler::overlay::events == before);
        send(SDL_EVENT_KEY_DOWN, own);
        send(SDL_EVENT_WINDOW_FOCUS_LOST, foreign);
        pump();
        CHECK(keyboard.Sample(held)[target]);
    }
    send(SDL_EVENT_KEY_DOWN, own);
    send(SDL_EVENT_WINDOW_FOCUS_LOST, own);
    pump();
    CHECK(!keyboard.Sample(held)[target]);
    CHECK(host11::desktop_command == SDL_SCANCODE_UNKNOWN);
    send(SDL_EVENT_WINDOW_CLOSE_REQUESTED, own);
    pump();
    CHECK(closing);
    closing = false;
    send(SDL_EVENT_QUIT);
    pump();
    CHECK(closing);
}

static SDL_JoystickID attach() {
    SDL_VirtualJoystickDesc d{};
    SDL_INIT_INTERFACE(&d);
    d.name = "Test Pad";
    d.type = SDL_JOYSTICK_TYPE_GAMEPAD;
    d.vendor_id = 123;
    d.product_id = 456;
    d.naxes = SDL_GAMEPAD_AXIS_COUNT;
    d.nbuttons = SDL_GAMEPAD_BUTTON_COUNT;
    const auto id = SDL_AttachVirtualJoystick(&d);
    CHECK(id);
    return id;
}

static void controllers(bool mapped, bool early) {
    using namespace host11;
    auto first = early ? attach() : 0;
    initialize_controller();
    CHECK(bool(SDL_WasInit(SDL_INIT_GAMEPAD)) == mapped);
    if (!early) first = attach();
    poll_input_events();
    auto second = attach();
    poll_input_events();
    auto& pads = eagler::input::Gamepads();
    auto button = [](SDL_JoystickID id, bool down) {
        auto* stick = SDL_GetJoystickFromID(id);
        CHECK(stick && SDL_SetJoystickVirtualButton(stick, SDL_GAMEPAD_BUTTON_EAST, down));
        SDL_UpdateJoysticks();
    };
    if (mapped) {
        CHECK(!controller && pads.Sample(0, true) == 0 && pads.Sample(1, true) == 0);
        button(first, true);
        CHECK(pads.Sample(0, true) == 1 && pads.Sample(1, true) == 0);
    } else {
        CHECK(controller && SDL_GetJoystickID(controller) == first);
        CHECK(pads.Sample(0, true) == -1);
    }
    CHECK(SDL_DetachVirtualJoystick(first));
    poll_input_events();
    CHECK(!SDL_GetJoystickFromID(first));
    if (mapped) {
        button(second, true);
        CHECK(pads.Sample(0, true) == 0 && pads.Sample(1, true) == 1);
    } else CHECK(controller && SDL_GetJoystickID(controller) == second);
    first = attach();
    poll_input_events();
    if (mapped) {
        button(first, true);
        CHECK(pads.Sample(0, true) == 0); // Reconnected while held.
        button(first, false);
        CHECK(pads.Sample(0, true) == 0);
        button(first, true);
        CHECK(pads.Sample(0, true) == 1 && pads.Sample(1, true) == 1);
    }
    CHECK(SDL_DetachVirtualJoystick(second));
    poll_input_events();
    CHECK(!SDL_GetJoystickFromID(second));
    if (mapped) CHECK(pads.Sample(1, true) == 0 && pads.Sample(0, true) == 1);
    else CHECK(controller && SDL_GetJoystickID(controller) == first);
    close_controllers();
    CHECK(!SDL_GetJoystickFromID(first));
    CHECK(SDL_DetachVirtualJoystick(first));
}

static void configure(const char* name, const char* value) {
#ifdef _WIN32
    CHECK(_putenv_s(name, value) == 0);
#else
    CHECK(setenv(name, value, 1) == 0);
#endif
}

int main(int argc, char** argv) {
    CHECK(argc == 3);
    const bool mapped = !std::strcmp(argv[1], "mapped");
    const bool early = !std::strcmp(argv[2], "early");
    CHECK(mapped || !std::strcmp(argv[1], "default"));
    CHECK(early || !std::strcmp(argv[2], "late"));
    configure("EAGLER_KEYBOARD", mapped ? "0 2 29 27 0 0 27 29 0 0" : "");
    configure("EAGLER_PAD_0", mapped ? "123 456 0 16384 1 0 1 0 Test Pad" : "");
    configure("EAGLER_PAD_1", mapped ? "123 456 1 16384 1 0 1 0 Test Pad" : "");
    CHECK(SDL_SetHint(SDL_HINT_JOYSTICK_ALLOW_BACKGROUND_EVENTS, "1"));
    CHECK(SDL_Init(SDL_INIT_VIDEO));
    if (early) CHECK(SDL_InitSubSystem(SDL_INIT_JOYSTICK));
    auto* game = SDL_CreateWindow("game", 64, 64, SDL_WINDOW_OPENGL | SDL_WINDOW_HIDDEN);
    CHECK(game);
    auto gl = SDL_GL_CreateContext(game);
    CHECK(gl);
    const auto id = SDL_GetWindowID(game);
    const auto target = mapped ? SDL_SCANCODE_X : SDL_SCANCODE_Z;
    keyboard(id, mapped);
    windows(id, host08::poll_input_events, host08::closing, target);
    windows(id, host11::poll_input_events, host11::closing, target);
    controllers(mapped, early);
    SDL_GL_DestroyContext(gl);
    SDL_DestroyWindow(game);
    SDL_Quit();
    CHECK(!SDL_WasInit(0));
    std::printf("PASS th08-mp + th11-mp %s %s\n", argv[1], argv[2]);
}
