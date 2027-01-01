#include <SDL3/SDL.h>
#include "GameWindow.hpp"
#include <eagler/presentation/SdlWindowSwap.hpp>

// TH06 and TH07 retain the preloaded window across launches.
static GameWindow game{};
#define EX(name) extern "C" __attribute__((export_name(name)))
EX("fixture_create") int create() {
    SDL_SetHint(SDL_HINT_EMSCRIPTEN_CANVAS_SELECTOR, "#screen");
    if (!SDL_Init(SDL_INIT_VIDEO)) return 0;
    game.window = SDL_CreateWindow("Callback", 640, 480, SDL_WINDOW_OPENGL);
    return game.window && SDL_GL_CreateContext(game.window);
}
EX("fixture_request") int request() {
    game.webPresentation.RequestLaunchFrame();
    return game.webPresentation.HasFrame();
}
EX("fixture_return") int retire() {
    game.webPresentation.ReturnToRoom();
    return game.webPresentation.HasFrame();
}
EX("fixture_present") int present() {
    game.webPresentation.Submitted(eagler::presentation::SwapSdlWindow(game.window));
    game.webPresentation.EndFrame();
    return game.webPresentation.HasFrame();
}
EX("fixture_destroy") void destroy() {
    SDL_GL_DestroyContext(SDL_GL_GetCurrentContext());
    SDL_DestroyWindow(game.window);
    SDL_Quit();
}
