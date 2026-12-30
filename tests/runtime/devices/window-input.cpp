#include <SDL3/SDL.h>
#include <cassert>
#include <initializer_list>

// The window events and the current keyboard state have different clocks.
// SDL has already pumped any new key presses when the host polls the queue.
namespace eagler::input {
namespace {
SDL_Window *game, *focus;
bool physical;
SDL_InitFlags SDL_WasInit(SDL_InitFlags) { return SDL_INIT_VIDEO; }
SDL_Window* SDL_GL_GetCurrentWindow() { return game; }
SDL_Window* SDL_GetKeyboardFocus() { return focus; }
void SDL_ResetKeyboard() { physical = false; }
}
}

#include <eagler/input/SdlWindowInput.hpp>

int main() {
    using namespace eagler::input;
    int windows[2]{};
    game = reinterpret_cast<SDL_Window*>(&windows[0]);
    auto* other = reinterpret_cast<SDL_Window*>(&windows[1]);
    for (SDL_Window* owner : {game, other, static_cast<SDL_Window*>(nullptr)}) {
        focus = owner;
        physical = true;
        ResetGameKeyboardOnFocusLoss();
        assert(physical == (owner != nullptr));
        physical = true;
        ResetGameKeyboard();
        assert(physical == (owner == other));
    }
}
