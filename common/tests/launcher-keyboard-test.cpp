#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#include <cassert>

static void controllers() {
    using eagler::input::LauncherGamepads;
    assert(SDL_Init(SDL_INIT_GAMEPAD));
    SDL_VirtualJoystickDesc desc{};
    SDL_INIT_INTERFACE(&desc);
    desc.type = SDL_JOYSTICK_TYPE_GAMEPAD;
    desc.name = "Test Pad";
    desc.vendor_id = 123;
    desc.product_id = 456;
    desc.naxes = SDL_GAMEPAD_AXIS_COUNT;
    desc.nbuttons = SDL_GAMEPAD_BUTTON_COUNT;
    const auto id = SDL_AttachVirtualJoystick(&desc);
    assert(id && SDL_IsGamepad(id));
    LauncherGamepads defaults(nullptr,nullptr);
    assert(!defaults.Add(id) && defaults.Sample(0,true) == -1);
    constexpr auto binding = "123 456 0 16384 2 0 1 0 7 0 1 Test Pad";
    for (unsigned seat : {1u,0u}) {
        LauncherGamepads pads(seat ? "none" : binding,seat ? binding : "none");
        assert(pads.Add(id) && pads.Add(id));
        auto* joystick = SDL_GetJoystickFromID(id);
        assert(joystick);
        assert(SDL_SetJoystickVirtualButton(joystick,SDL_GAMEPAD_BUTTON_EAST,false));
        assert(SDL_SetJoystickVirtualAxis(joystick,SDL_GAMEPAD_AXIS_LEFTX,0));
        SDL_UpdateJoysticks();
        assert(pads.Sample(seat,true) == 0);
        assert(SDL_SetJoystickVirtualButton(joystick,SDL_GAMEPAD_BUTTON_EAST,true));
        assert(SDL_SetJoystickVirtualAxis(joystick,SDL_GAMEPAD_AXIS_LEFTX,20000));
        SDL_UpdateJoysticks();
        assert(pads.Sample(seat,true) == 0x81 && pads.Sample(1-seat,true) == 0);
        assert(pads.Sample(seat,false) == 0 && pads.Sample(seat,true) == 0);
        pads.Close();
    }
    // Two equal VID/PID devices. Removing the first must not reassign the second.
    const auto second = SDL_AttachVirtualJoystick(&desc);
    assert(second && second != id);
    LauncherGamepads pair(binding,"123 456 1 16384 1 1 1 0 Test Pad");
    assert(pair.Add(id) && pair.Add(second));
    auto* other = SDL_GetJoystickFromID(second);
    assert(other && pair.Sample(1,true) == 0);
    assert(SDL_SetJoystickVirtualButton(other,SDL_GAMEPAD_BUTTON_EAST,true));
    SDL_UpdateJoysticks();
    assert(pair.Sample(1,true) == 2);
    assert(SDL_DetachVirtualJoystick(id));
    SDL_Event removed{};
    removed.type = SDL_EVENT_GAMEPAD_REMOVED;
    removed.gdevice.which = id;
    pair.Handle(removed);
    assert(pair.Sample(0,true) == 0 && pair.Sample(1,true) == 2);
    const auto replacement = SDL_AttachVirtualJoystick(&desc);
    assert(replacement && replacement != id);
    SDL_Event added{};
    added.type = SDL_EVENT_GAMEPAD_ADDED;
    added.gdevice.which = replacement;
    pair.Handle(added);
    auto* restored = SDL_GetJoystickFromID(replacement);
    assert(restored && pair.Sample(0,true) == 0);
    assert(SDL_SetJoystickVirtualButton(restored,SDL_GAMEPAD_BUTTON_EAST,true));
    SDL_UpdateJoysticks();
    assert(pair.Sample(0,true) == 1 && pair.Sample(1,true) == 2);
    pair.Close();
    assert(SDL_DetachVirtualJoystick(replacement));
    assert(SDL_DetachVirtualJoystick(second));
    SDL_Quit();
}

int main() {
    controllers();
    using eagler::input::LauncherKeyboard;
    bool keys[SDL_SCANCODE_COUNT]{};
    // W -> up, J -> Z. Both Space and L map to left shift.
    LauncherKeyboard keyboard("0 4 26 82 0 0 13 29 0 0 44 225 0 0 15 225 0 0");
    assert(keyboard.Remapped(SDL_SCANCODE_J) && !keyboard.Remapped(SDL_SCANCODE_TAB));
    keys[SDL_SCANCODE_W] = keys[SDL_SCANCODE_L] = keys[SDL_SCANCODE_SPACE] = true;
    auto* sampled = keyboard.Sample(keys);
    assert(sampled[SDL_SCANCODE_UP] && !sampled[SDL_SCANCODE_W] && sampled[SDL_SCANCODE_LSHIFT]);
    keys[SDL_SCANCODE_SPACE] = false;
    assert(keyboard.Sample(keys)[SDL_SCANCODE_LSHIFT]);
    assert(keyboard.Local(0) == -1);

    SDL_Event event{};
    event.type = SDL_EVENT_KEY_DOWN;
    event.key.scancode = SDL_SCANCODE_RETURN;
    keys[SDL_SCANCODE_RETURN] = true;
    keyboard.Handle(event, true);
    assert(!keyboard.Sample(keys)[SDL_SCANCODE_RETURN]);
    assert(!keyboard.Sample(keys, true)[SDL_SCANCODE_RETURN]);
    event.type = SDL_EVENT_KEY_UP;
    keyboard.Handle(event);
    keys[SDL_SCANCODE_RETURN] = false;
    event.type = SDL_EVENT_KEY_DOWN;
    keyboard.Handle(event);
    assert(keyboard.Sample(keys)[SDL_SCANCODE_RETURN]);
    event.key.scancode = SDL_SCANCODE_J;
    keyboard.Handle(event);
    assert(!keyboard.Sample(keys,true)[SDL_SCANCODE_Z]);
    assert(keyboard.Sample(keys)[SDL_SCANCODE_Z]);
    assert(!keyboard.Sample(keys)[SDL_SCANCODE_Z]);
    keyboard.Handle(event);
    assert(!keyboard.Sample(nullptr)[SDL_SCANCODE_UP]);
    assert(!keyboard.Sample(keys)[SDL_SCANCODE_Z]);

    LauncherKeyboard duel("1 2 21 0 80 0 13 0 0 1");
    keys[SDL_SCANCODE_R] = true;
    duel.Handle(event);
    assert(!duel.Sample(keys)[SDL_SCANCODE_R]);
    assert(duel.Local(0) == 0x50 && duel.Local(1) == 1);
    duel.Sample(keys);
    assert(duel.Local(1) == 0);
    duel.Handle(event);
    event.type = SDL_EVENT_WINDOW_FOCUS_LOST;
    duel.Handle(event);
    assert(duel.Local(0) == 0 && duel.Local(1) == 0);
    duel.Sample(keys);
    assert(duel.Local(1) == 0);

    LauncherKeyboard truncated("1 2 21 0 80 0 13");
    assert(truncated.Sample(keys)[SDL_SCANCODE_R] && truncated.Local(0) == -1);
}
