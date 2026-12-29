#include "Output.hpp"
#include <SDL3/SDL_main.h>
#include <cstdio>
#include <exception>
#include <utility>

int main(int argc, char** argv) {
    eagler::pc98::Options options;
    if (!eagler::pc98::ParseOptions(options, argc, argv)) {
        std::fprintf(stderr, "th02 --content DIRECTORY_OR_DATA [--archive FILE] [--save DIRECTORY] [--fonts DIRECTORY] "
                             "[--language ja|en|zh-CN|zh-TW] [--no-music] [--no-vsync] [--fullscreen] [--always-hitbox]\n");
        return 2;
    }
    if (!SDL_Init(SDL_INIT_VIDEO | SDL_INIT_GAMEPAD)) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot open SDL: %s", SDL_GetError());
        return 1;
    }
    SDL_InitSubSystem(SDL_INIT_AUDIO);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    constexpr bool coop = true;
#else
    constexpr bool coop = false;
#endif
    int result = 1;
    try { result = soew::portable::Play(std::move(options), coop); }
    catch (const std::exception& error) { SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "%s", error.what()); }
    SDL_Quit();
    return result;
}
