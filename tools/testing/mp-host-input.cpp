// Run with a desktop SDL video driver. No game data, room or saved config needed.
#include <SDL3/SDL.h>
#include <array>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <eagler/input/BrowserGamepad.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/TouchController.hpp>
#include <eagler/thprac/PracticePointer.hpp>

// SDL_PushEvent does not change the physical key array. Supply held keys
// separately while using the real event queue, windows and launcher mapping.
static bool held[SDL_SCANCODE_COUNT]{};
#define SDL_GetKeyboardState(count) held
#include <eagler/input/LauncherKeyboard.hpp>
#undef SDL_GetKeyboardState

static const char* stage = "";
#define CHECK(expr) do { if (!(expr)) { std::fprintf(stderr, "%s | line %d: %s (%s)\n", \
    stage, __LINE__, #expr, SDL_GetError()); std::exit(1); } } while (0)
#define STAGE(name) (stage = (name))

// Only the overlay and the game callbacks outside the host input sources are
// stand-ins. Both event pumps, TH08's keyboard sampling, TH11's input reset and
// controller lifetime are the host sources; the key tables, gesture controller
// and practice pointer routing are the shipped ones.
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
unsigned touch_cancels = 0, thprac_events = 0, pointer_events = 0;
namespace desktop { void request_stop() { closing = true; } }
namespace ThpracUi { void process_event(const SDL_Event& e) { if (eagler::input::InputWindowID(e)) ++thprac_events; } }
void cancel_touch() { ++touch_cancels; }
void pointer(int, int, float, float) { ++pointer_events; }
bool th08_browser_keyboard() { return false; }
#include "../../ports/th08-mp/web/cpp/sdl/HostInput.inc"
}
namespace host11 {
using u32 = unsigned;
using u8 = unsigned char;
struct Key {const char* code;const char* sdl;u32 scan,vk;bool hosted=false;SDL_Scancode native=SDL_SCANCODE_UNKNOWN;};
#include "../../ports/th11-mp/portable/input/KeyboardMap.inc"
std::array<u8,256> previous_scans{};
eagler::thprac::PracticePointer practice_pointers;
touhou::input::TouchController gestures;
unsigned input_clears = 0, touch_events = 0;
void th11_reset_browser_keyboard() { ++input_clears; }
void neutralize_live_touch() {}
SDL_Joystick* controller = nullptr;
SDL_Scancode desktop_command = SDL_SCANCODE_UNKNOWN;
bool closing = false;
void cancel_touch() {}
void touch_event(int, int, float, float) { ++touch_events; }
#include "../../ports/th11-mp/web/cpp/sdl/HostInput.inc"
}

static void send(SDL_EventType type, SDL_WindowID id = 0, SDL_Scancode code = SDL_SCANCODE_Z, bool repeat = false) {
    SDL_Event e{};
    e.type = type;
    if (type == SDL_EVENT_KEY_DOWN || type == SDL_EVENT_KEY_UP) {
        e.key.windowID = id;
        e.key.scancode = code;
        e.key.down = type == SDL_EVENT_KEY_DOWN;
        e.key.repeat = repeat;
    } else if (type == SDL_EVENT_MOUSE_BUTTON_DOWN || type == SDL_EVENT_MOUSE_BUTTON_UP) {
        e.button.windowID = id;
        e.button.button = SDL_BUTTON_LEFT;
    } else if (type == SDL_EVENT_FINGER_DOWN || type == SDL_EVENT_FINGER_UP) {
        e.tfinger.windowID = id;
        e.tfinger.fingerID = 1;
        e.tfinger.x = 0.5f;
        e.tfinger.y = 0.5f;
    } else if (type == SDL_EVENT_TEXT_INPUT) {
        e.text.windowID = id;
        e.text.text = "z";
    } else {
        e.window.windowID = id;
    }
    CHECK(SDL_PushEvent(&e));
}

struct Keys { int z, x; };

// Each row is one launcher configuration as native_input.dart emits it, in SDL scancodes
// (Z = 29, X = 27). cancel-z / cancel-x reset one action of the swapped pair.
enum class Pads { None, VidPid, VidPidSwapped, Name };
struct Mode {
    const char* name;
    const char* keyboard, *pad0, *pad1;
    Pads pads;
    Keys from_z, from_x;
};
static const Mode modes[]{
    {"mapped", "0 2 29 27 0 0 27 29 0 0", "123 456 0 16384 1 0 1 0 Test Pad", "123 456 1 16384 1 0 1 0 Test Pad",
        Pads::VidPid, {0,128}, {128,0}},
    {"cancel-z", "0 1 27 29 0 0", "123 456 1 16384 1 0 1 0 Test Pad", "123 456 0 16384 1 0 1 0 Test Pad",
        Pads::VidPidSwapped, {128,0}, {128,0}},
    {"cancel-x", "0 1 29 27 0 0", "0 0 0 16384 1 0 1 0 Test Pad", "0 0 1 16384 1 0 1 0 Test Pad",
        Pads::Name, {0,128}, {0,128}},
    {"default", "", "", "", Pads::None, {128,0}, {0,128}},
    {"unmapped", "0 0", "", "", Pads::None, {128,0}, {0,128}},
};

static void keyboard(SDL_WindowID id, const Mode& mode) {
    for (auto& key : host08::keyboard_map) key.native = SDL_GetScancodeFromName(key.sdl);
    auto& kb = eagler::input::Keyboard();
    auto sample = [&](Keys expect, int line) {
        unsigned char keys[256];
        host08::poll_input_events();
        host08::sample_keyboard(keys);
        if (keys[90] != expect.z || keys[88] != expect.x) {
            std::fprintf(stderr, "%s | line %d: th08 keys Z=%u X=%u, expected Z=%d X=%d\n",
                         stage, line, keys[90], keys[88], expect.z, expect.x);
            std::exit(1);
        }
        return keys[38] == 128;
    };
#define SAMPLE(expect) sample(expect, __LINE__)
    const Keys none{0,0};

    // A tap that begins and ends between two frames sets only its target, once.
    send(SDL_EVENT_KEY_DOWN, id, SDL_SCANCODE_Z);
    send(SDL_EVENT_KEY_UP, id, SDL_SCANCODE_Z);
    SAMPLE(mode.from_z);
    SAMPLE(none);
    send(SDL_EVENT_KEY_DOWN, id, SDL_SCANCODE_X);
    send(SDL_EVENT_KEY_UP, id, SDL_SCANCODE_X);
    SAMPLE(mode.from_x);
    SAMPLE(none);
    send(SDL_EVENT_KEY_DOWN, id, SDL_SCANCODE_Z);
    send(SDL_EVENT_KEY_DOWN, id, SDL_SCANCODE_X);
    send(SDL_EVENT_KEY_UP, id, SDL_SCANCODE_Z);
    send(SDL_EVENT_KEY_UP, id, SDL_SCANCODE_X);
    const Keys both{mode.from_z.z | mode.from_x.z, mode.from_z.x | mode.from_x.x};
    SAMPLE(both);
    SAMPLE(none);
    // A key outside the changed rows keeps its own action.
    send(SDL_EVENT_KEY_DOWN, id, SDL_SCANCODE_UP);
    send(SDL_EVENT_KEY_UP, id, SDL_SCANCODE_UP);
    CHECK(SAMPLE(none));
    CHECK(!SAMPLE(none));

    // Held across frames, reported repeats, then released.
    for (const auto& entry : {std::pair{SDL_SCANCODE_Z, mode.from_z}, std::pair{SDL_SCANCODE_X, mode.from_x}}) {
        send(SDL_EVENT_KEY_DOWN, id, entry.first);
        held[entry.first] = true;
        for (int i = 0; i < 3; ++i) SAMPLE(entry.second);
        send(SDL_EVENT_KEY_DOWN, id, entry.first, true);
        SAMPLE(entry.second);
        held[entry.first] = false;
        send(SDL_EVENT_KEY_UP, id, entry.first);
        SAMPLE(none);
    }
    // A repeat for a key that is not down never latches a tap.
    send(SDL_EVENT_KEY_DOWN, id, SDL_SCANCODE_Z, true);
    SAMPLE(none);

    // The quick-chat composer owns the keyboard: nothing reaches gameplay, in either direction.
    eagler::overlay::editing = true;
    for (const auto code : {SDL_SCANCODE_Z, SDL_SCANCODE_X}) {
        send(SDL_EVENT_KEY_DOWN, id, code);
        held[code] = true;
        SAMPLE(none);
        held[code] = false;
        send(SDL_EVENT_KEY_UP, id, code);
        SAMPLE(none);
    }
    eagler::overlay::editing = false;
    SAMPLE(none);
    // A tap latched just before the composer opens is discarded with it.
    send(SDL_EVENT_KEY_DOWN, id, SDL_SCANCODE_Z);
    send(SDL_EVENT_KEY_UP, id, SDL_SCANCODE_Z);
    host08::poll_input_events();
    eagler::overlay::editing = true;
    {
        unsigned char keys[256];
        host08::sample_keyboard(keys);
        CHECK(keys[90] == 0 && keys[88] == 0);
    }
    eagler::overlay::editing = false;
    SAMPLE(none);

    // A key forwarded by the browser shell is not remapped, is withheld during chat and
    // is dropped with the other transient state when the game window loses focus.
    for (auto& key : host08::keyboard_map) if (key.vk == 90) key.hosted = true;
    eagler::overlay::editing = true;
    SAMPLE(none);
    eagler::overlay::editing = false;
    const Keys forwarded{128,0};
    SAMPLE(forwarded);
    send(SDL_EVENT_WINDOW_FOCUS_LOST, id);
    SAMPLE(none);
    for (const auto& key : host08::keyboard_map) CHECK(!key.hosted);

    // SDL releases held keys together with the focus. Nothing re-fires without a new press.
    send(SDL_EVENT_KEY_DOWN, id, SDL_SCANCODE_X);
    held[SDL_SCANCODE_X] = true;
    SAMPLE(mode.from_x);
    send(SDL_EVENT_WINDOW_FOCUS_LOST, id);
    send(SDL_EVENT_KEY_UP, id, SDL_SCANCODE_X);
    held[SDL_SCANCODE_X] = false;
    SAMPLE(none);
    send(SDL_EVENT_WINDOW_FOCUS_GAINED, id);
    SAMPLE(none);
    send(SDL_EVENT_KEY_DOWN, id, SDL_SCANCODE_X);
    SAMPLE(mode.from_x);
    held[SDL_SCANCODE_X] = false;
    send(SDL_EVENT_KEY_UP, id, SDL_SCANCODE_X);
    SAMPLE(none);
#undef SAMPLE
}

static void windows(SDL_WindowID own, void (*pump)(), bool& closing, SDL_Scancode target, bool th08) {
    STAGE(th08 ? "th08-mp window routing" : "th11-mp window routing");
    auto* other = SDL_CreateWindow("other", 64, 64, SDL_WINDOW_HIDDEN);
    CHECK(other);
    const auto foreign = SDL_GetWindowID(other);
    pump();
    auto& kb = eagler::input::Keyboard();
    auto cancels = [th08]() -> unsigned& { return th08 ? host08::touch_cancels : host11::input_clears; };
    auto pointers = [th08]() -> unsigned& { return th08 ? host08::pointer_events : host11::touch_events; };

    auto foreign_ignored = [&](int phase) {
        const auto overlay_before = eagler::overlay::events;
        const auto thprac_before = host08::thprac_events;
        const auto pointer_before = pointers();
        const auto cancel_before = cancels();
        if (th08) {
            for (auto& key : host08::keyboard_map) if (key.vk == 90) key.hosted = true;
        } else {
            host11::desktop_command = SDL_SCANCODE_F5;
        }
        // phase 0: second window alive; 1: queued, then destroyed before the pump; 2: pushed after destruction.
        send(SDL_EVENT_KEY_DOWN, foreign);
        send(SDL_EVENT_TEXT_INPUT, foreign);
        send(SDL_EVENT_MOUSE_BUTTON_DOWN, foreign);
        send(SDL_EVENT_FINGER_DOWN, foreign);
        send(SDL_EVENT_WINDOW_FOCUS_LOST, foreign);
        send(SDL_EVENT_WINDOW_CLOSE_REQUESTED, foreign);
        if (phase == 1) SDL_DestroyWindow(other);
        pump();
        CHECK(!closing && !kb.Sample(held)[target]);
        CHECK(eagler::overlay::events == overlay_before);
        CHECK(host08::thprac_events == thprac_before);
        CHECK(pointers() == pointer_before);
        CHECK(cancels() == cancel_before);
        if (th08) {
            bool hosted = false;
            for (const auto& key : host08::keyboard_map) if (key.vk == 90) hosted = key.hosted;
            CHECK(hosted);
        } else {
            CHECK(host11::desktop_command == SDL_SCANCODE_F5);
        }
        // The same events for the game window are answered.
        send(SDL_EVENT_KEY_DOWN, own);
        send(SDL_EVENT_WINDOW_FOCUS_LOST, foreign);
        pump();
        CHECK(kb.Sample(held)[target]);
        CHECK(cancels() == cancel_before);
        send(SDL_EVENT_KEY_DOWN, own);
        send(SDL_EVENT_WINDOW_CLOSE_REQUESTED, own);
        pump();
        CHECK(closing);
        CHECK(kb.Sample(held)[target]);
        if (!th08) CHECK(host11::desktop_command == SDL_SCANCODE_Z);
        closing = false;
    };
    for (int phase = 0; phase < 3; ++phase) foreign_ignored(phase);

    // Real focus loss of the game window clears latched taps, forwarded keys, touch and the desktop command.
    const auto cancel_before = cancels();
    send(SDL_EVENT_KEY_DOWN, own);
    if (th08) {
        for (auto& key : host08::keyboard_map) if (key.vk == 90) key.hosted = true;
    } else {
        host11::desktop_command = SDL_SCANCODE_F9;
    }
    send(SDL_EVENT_WINDOW_FOCUS_LOST, own);
    pump();
    CHECK(!kb.Sample(held)[target]);
    CHECK(cancels() > cancel_before);
    if (th08) {
        for (const auto& key : host08::keyboard_map) CHECK(!key.hosted);
    } else {
        CHECK(host11::desktop_command == SDL_SCANCODE_UNKNOWN);
    }

    // The global background event reaches both hosts and clears the same transient state.
    const auto background_before = cancels();
    send(SDL_EVENT_KEY_DOWN, own);
    if (th08) {
        for (auto& key : host08::keyboard_map) if (key.vk == 90) key.hosted = true;
    } else {
        host11::desktop_command = SDL_SCANCODE_F9;
    }
    send(SDL_EVENT_WILL_ENTER_BACKGROUND);
    pump();
    CHECK(!kb.Sample(held)[target]);
    CHECK(cancels() > background_before);
    if (th08) {
        for (const auto& key : host08::keyboard_map) CHECK(!key.hosted);
    } else {
        CHECK(host11::desktop_command == SDL_SCANCODE_UNKNOWN);
    }

    // Close and quit still stop the host.
    send(SDL_EVENT_WINDOW_CLOSE_REQUESTED, own);
    pump();
    CHECK(closing);
    closing = false;
    send(SDL_EVENT_QUIT);
    pump();
    CHECK(closing);
    closing = false;
}

// th11-mp clears its input on pause, stop, start, seek, restart and result handoffs. Frames that
// wait for the network poll events without sampling, so a latched tap can outlive its press.
static void th11_reset(SDL_WindowID own, const Mode& mode) {
    auto& kb = eagler::input::Keyboard();
    const auto target = mode.from_z.z ? SDL_SCANCODE_Z : SDL_SCANCODE_X;
    send(SDL_EVENT_KEY_DOWN, own);
    host11::poll_input_events();
    CHECK(kb.Sample(held)[target]); // The latch is live until it is sampled.
    send(SDL_EVENT_KEY_DOWN, own);
    host11::poll_input_events();
    for (auto& key : host11::keyboard_map) key.hosted = true;
    host11::previous_scans.fill(128);
    touhou::input::TouchState state;
    state.context = 1;
    state.ready = true;
    host11::gestures.pointer(0, 1, 0.5f, 0.5f, 0, state, false);
    CHECK(host11::practice_pointers.route(0, 7, true));
    CHECK(host11::gestures.active());
    host11::clear_inputs();
    CHECK(!kb.Sample(held)[target]);
    CHECK(!kb.Sample(held, true)[target]);
    for (const auto& key : host11::keyboard_map) CHECK(!key.hosted);
    for (const auto scan : host11::previous_scans) CHECK(scan == 0);
    CHECK(!host11::gestures.active());
    CHECK(!host11::practice_pointers.route(1, 7, true));
    // The next real press is delivered again.
    send(SDL_EVENT_KEY_DOWN, own);
    host11::poll_input_events();
    CHECK(kb.Sample(held)[target]);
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

static void button(SDL_JoystickID id, bool down) {
    auto* stick = SDL_GetJoystickFromID(id);
    CHECK(stick && SDL_SetJoystickVirtualButton(stick, SDL_GAMEPAD_BUTTON_EAST, down));
    SDL_UpdateJoysticks();
}

// Two identical pads: connect before and after startup, unplug each, replug while a button
// is down, replug in the other order, and release every handle on exit.
static void controllers_th11(SDL_WindowID own, const Mode& mode, bool early) {
    using namespace host11;
    const bool mapped = mode.pads != Pads::None;
    // A second window stays alive during hotplug; controller events are global.
    auto* aux = SDL_CreateWindow("aux-pad", 32, 32, SDL_WINDOW_HIDDEN);
    CHECK(aux);
    auto first = early ? attach() : 0;
    initialize_controller();
    CHECK(bool(SDL_WasInit(SDL_INIT_GAMEPAD)) == mapped);
    if (!early) first = attach();
    poll_input_events();
    auto second = attach();
    poll_input_events();

    auto& pads = eagler::input::Gamepads();
    const unsigned seat_first = mode.pads == Pads::VidPidSwapped ? 1u : 0u;
    const unsigned seat_second = 1u - seat_first;
    if (mapped) {
        CHECK(!controller && pads.Sample(0, true) == 0 && pads.Sample(1, true) == 0);
        button(first, true);
        const int bits = pads.Sample(seat_first, true);
        CHECK(bits == 1 && pads.Sample(seat_second, true) == 0);
        unsigned char vk[256]{}, scan[256]{};
        eagler::input::ApplyGamepadVirtualKeys(vk, bits);
        eagler::input::ApplyGamepadScanKeys(scan, bits);
        CHECK(vk[90] == 128 && scan[44] == 128);
        // A button held when focus is lost, or when the app goes to the background, stays neutral
        // until that seat is sampled with all of its buttons released.
        for (const auto event : {SDL_EVENT_WINDOW_FOCUS_LOST, SDL_EVENT_WILL_ENTER_BACKGROUND}) {
            button(second, true);
            send(event, own);
            poll_input_events();
            CHECK(pads.Sample(seat_first, true) == 0 && pads.Sample(seat_second, true) == 0);
            button(second, false);
            CHECK(pads.Sample(seat_second, true) == 0);
            CHECK(pads.Sample(seat_second, true) == 0);
            button(second, true);
            CHECK(pads.Sample(seat_second, true) == 1);
            button(second, false);
            button(first, false);
            CHECK(pads.Sample(seat_first, true) == 0);
            CHECK(pads.Sample(seat_first, true) == 0);
            button(first, true);
            CHECK(pads.Sample(seat_first, true) == 1);
        }
    } else {
        CHECK(controller && SDL_GetJoystickID(controller) == first);
        CHECK(pads.Sample(0, true) == -1);
        button(first, true);
        CHECK(SDL_GetJoystickButton(controller, SDL_GAMEPAD_BUTTON_EAST));
        button(first, false);
    }

    // Unplug the first pad: its handle closes at once and the other pad keeps its seat.
    CHECK(SDL_DetachVirtualJoystick(first));
    poll_input_events();
    CHECK(!SDL_GetJoystickFromID(first));
    if (mapped) {
        button(second, true);
        CHECK(pads.Sample(seat_first, true) == 0 && pads.Sample(seat_second, true) == 1);
    } else {
        CHECK(controller && SDL_GetJoystickID(controller) == second);
    }

    // The first pad returns with its button already down: neutral until released, then on its own seat.
    first = attach();
    poll_input_events();
    if (mapped) {
        button(first, true);
        CHECK(pads.Sample(seat_first, true) == 0 && pads.Sample(seat_second, true) == 1);
        button(first, false);
        CHECK(pads.Sample(seat_first, true) == 0);
        button(first, true);
        CHECK(pads.Sample(seat_first, true) == 1 && pads.Sample(seat_second, true) == 1);
    } else {
        CHECK(controller && SDL_GetJoystickID(controller) == second);
    }

    // Unplug the other pad, then the remaining one.
    CHECK(SDL_DetachVirtualJoystick(second));
    poll_input_events();
    CHECK(!SDL_GetJoystickFromID(second));
    if (mapped) CHECK(pads.Sample(seat_second, true) == 0 && pads.Sample(seat_first, true) == 1);
    else CHECK(controller && SDL_GetJoystickID(controller) == first);
    CHECK(SDL_DetachVirtualJoystick(first));
    poll_input_events();
    CHECK(!SDL_GetJoystickFromID(first));
    if (mapped) CHECK(pads.Sample(0, true) == 0 && pads.Sample(1, true) == 0);
    else CHECK(!controller);

    // Both pads return with the other one first: a seat follows its ordinal, so the first pad
    // back takes seat_first.
    const auto late_a = attach();
    poll_input_events();
    const auto late_b = attach();
    poll_input_events();
    if (mapped) {
        CHECK(pads.Sample(seat_first, true) == 0 && pads.Sample(seat_second, true) == 0);
        button(late_a, true);
        CHECK(pads.Sample(seat_first, true) == 1 && pads.Sample(seat_second, true) == 0);
        button(late_b, true);
        CHECK(pads.Sample(seat_first, true) == 1 && pads.Sample(seat_second, true) == 1);
    } else {
        CHECK(controller && SDL_GetJoystickID(controller) == late_a);
    }

    close_controllers();
    CHECK(!SDL_GetJoystickFromID(late_a));
    CHECK(!SDL_GetJoystickFromID(late_b));
    CHECK(SDL_DetachVirtualJoystick(late_a));
    CHECK(SDL_DetachVirtualJoystick(late_b));
    SDL_DestroyWindow(aux);
}

// th08-mp has no per-seat mapping of its own: mapped pads belong to the shared sampler, any other
// pad falls back to one raw gamepad that follows hotplug.
static void controllers_th08(const Mode& mode, bool early) {
    const bool mapped = mode.pads != Pads::None;
    CHECK(SDL_InitSubSystem(SDL_INIT_GAMEPAD));
    // Pads connected before sdl_game_open are enumerated there; later ones arrive as GAMEPAD_ADDED.
    auto current = early ? attach() : 0;
    int count = 0;
    auto* ids = SDL_GetGamepads(&count);
    for (int i = 0; i < count; ++i)
        if (!eagler::input::ClaimGamepad(ids[i]) && !host08::gamepad) host08::gamepad = SDL_OpenGamepad(ids[i]);
    SDL_free(ids);
    if (!early) {
        current = attach();
        host08::poll_input_events();
    }
    if (mapped) CHECK(!host08::gamepad);
    else CHECK(host08::gamepad && SDL_GetGamepadID(host08::gamepad) == current);

    const auto next = attach();
    host08::poll_input_events();
    if (mapped) {
        auto& pads = eagler::input::Gamepads();
        const unsigned first_seat = mode.pads == Pads::VidPidSwapped ? 1u : 0u;
        CHECK(pads.Sample(0, true) == 0 && pads.Sample(1, true) == 0);
        button(current, true);
        CHECK(pads.Sample(first_seat, true) == 1 && pads.Sample(1 - first_seat, true) == 0);
        CHECK(SDL_DetachVirtualJoystick(current));
        host08::poll_input_events();
        CHECK(!SDL_GetJoystickFromID(current) && !host08::gamepad);
        CHECK(pads.Sample(first_seat, true) == 0 && pads.Sample(1 - first_seat, true) == 0);
        button(next, true);
        CHECK(pads.Sample(1 - first_seat, true) == 1);
    } else {
        CHECK(SDL_GetGamepadID(host08::gamepad) == current); // Only the first pad is read.
        CHECK(SDL_DetachVirtualJoystick(current));
        host08::poll_input_events();
        CHECK(!host08::gamepad); // The removed handle is released.
        const auto last = attach();
        host08::poll_input_events();
        CHECK(host08::gamepad && SDL_GetGamepadID(host08::gamepad) == last);
        SDL_CloseGamepad(host08::gamepad); // sdl_game_close
        host08::gamepad = nullptr;
        CHECK(!SDL_GetJoystickFromID(last));
        CHECK(SDL_DetachVirtualJoystick(last));
    }
    CHECK(SDL_DetachVirtualJoystick(next));
    host08::poll_input_events();
    eagler::input::CloseGamepads(); // sdl_game_close
    CHECK(!SDL_GetJoystickFromID(next));
}

static void configure(const char* name, const char* value) {
#ifdef _WIN32
    CHECK(_putenv_s(name, value) == 0);
#else
    CHECK(setenv(name, value, 1) == 0);
#endif
}

int main(int argc, char** argv) {
    CHECK(argc == 4);
    const bool th08 = !std::strcmp(argv[3], "th08-mp");
    CHECK(th08 || !std::strcmp(argv[3], "th11-mp"));
    const Mode* mode = nullptr;
    for (const auto& candidate : modes) if (!std::strcmp(argv[1], candidate.name)) mode = &candidate;
    CHECK(mode);
    const bool early = !std::strcmp(argv[2], "early");
    CHECK(early || !std::strcmp(argv[2], "late"));

    configure("EAGLER_KEYBOARD", mode->keyboard);
    configure("EAGLER_PAD_0", mode->pad0);
    configure("EAGLER_PAD_1", mode->pad1);

    CHECK(SDL_SetHint(SDL_HINT_JOYSTICK_ALLOW_BACKGROUND_EVENTS, "1"));
    CHECK(SDL_Init(SDL_INIT_VIDEO));
    if (early) CHECK(SDL_InitSubSystem(SDL_INIT_JOYSTICK));
    auto* game = SDL_CreateWindow("game", 64, 64, SDL_WINDOW_OPENGL | SDL_WINDOW_HIDDEN);
    CHECK(game);
    auto gl = SDL_GL_CreateContext(game);
    CHECK(gl);
    const auto id = SDL_GetWindowID(game);
    const auto target = mode->from_z.z ? SDL_SCANCODE_Z : SDL_SCANCODE_X;
    if (th08) {
        STAGE("th08-mp keyboard");
        keyboard(id, *mode);
        windows(id, host08::poll_input_events, host08::closing, target, true);
        STAGE("th08-mp controllers");
        controllers_th08(*mode, early);
        CHECK(!host08::gamepad);
    } else {
        windows(id, host11::poll_input_events, host11::closing, target, false);
        STAGE("th11-mp clear_inputs");
        th11_reset(id, *mode);
        STAGE("th11-mp controllers");
        controllers_th11(id, *mode, early);
    }
    SDL_GL_DestroyContext(gl);
    SDL_DestroyWindow(game);
    SDL_Quit();
    CHECK(!SDL_WasInit(0));
    std::printf("PASS %s %s %s\n", argv[3], argv[1], argv[2]);
}
