#include <eagler/input/LauncherKeyboard.hpp>
#include <cassert>

int main() {
    using eagler::input::LauncherKeyboard;
    bool keys[SDL_SCANCODE_COUNT]{};
    // W -> up, J -> Z. Both Space and L map to left shift.
    LauncherKeyboard keyboard("0 4 26 82 0 0 13 29 0 0 44 225 0 0 15 225 0 0");
    keys[SDL_SCANCODE_W] = keys[SDL_SCANCODE_L] = keys[SDL_SCANCODE_SPACE] = true;
    auto* sampled = keyboard.Sample(keys);
    assert(sampled[SDL_SCANCODE_UP] && !sampled[SDL_SCANCODE_W] && sampled[SDL_SCANCODE_LSHIFT]);
    keys[SDL_SCANCODE_SPACE] = false;
    assert(keyboard.Sample(keys)[SDL_SCANCODE_LSHIFT]);
    assert(keyboard.Local(0) == -1);

    SDL_Event event{};
    event.type = SDL_EVENT_KEY_DOWN;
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
