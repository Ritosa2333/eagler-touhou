#include "Output.hpp"
#ifdef EAGLER_PC98_ROOM
#include "Room.hpp"
#endif
#include <SDL3/SDL_main.h>
#include <cstdio>
#include <exception>
#include <utility>

int main(int argc, char** argv) {
    eagler::pc98::Options options;
#ifndef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    options.allowReplay = true;
#endif
#ifdef EAGLER_PC98_ROOM
    options.allowRoom=true;
    if (argc==2 && std::string_view(argv[1])=="--room-generation")
        return eagler::pc98::Room::PrintGeneration(2,EAGLER_NATIVE_TARGET);
#endif
    if (!eagler::pc98::ParseOptions(options, argc, argv)) {
        std::fprintf(stderr, "th02 --content DIRECTORY_OR_DATA [--archive FILE] [--save DIRECTORY] [--fonts DIRECTORY] "
                             "[--language ja|en|zh-CN|zh-TW] [--no-music] [--no-vsync] [--fullscreen] [--always-hitbox]%s\n",
                     options.allowReplay ? " [--replay FILE]" : "");
        return 2;
    }
#ifdef EAGLER_PC98_ROOM
    std::unique_ptr<eagler::pc98::Room> prepared;
    if (!eagler::pc98::Room::Prepare(options,2,EAGLER_NATIVE_TARGET,prepared)) return 1;
#endif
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
    try {
#ifdef EAGLER_PC98_ROOM
        auto room=std::move(prepared);
        if (room) room->Connect();
        options.room=room.get();
#endif
        result = soew::portable::Play(std::move(options), coop);
    }
    catch (const std::exception& error) { SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "%s", error.what()); }
    SDL_Quit();
    return result;
}
