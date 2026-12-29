// Exercise the same launcher readers as the SDL process without requiring
// game data, a display or a network connection.
#include "PreparedContent.hpp"
#include "sdl/AudioDevice.hpp"
#ifdef TH13_MULTIPLAYER
#include "LauncherRoom.hpp"
#endif
#include <iostream>
#include <string_view>

int main(int argc, char** argv) {
#ifdef TH13_MULTIPLAYER
    if (argc == 2 && std::string_view(argv[1]) == "--room") {
        try {
            eagler::io::NativeRuntime runtime;
            runtime.runtimeGeneration = std::string(64, 'a');
            runtime.build = {0xfedcba98, 0x12345678, 0, 7};
            nlohmann::json room;
            std::cin >> room;
            std::cout << th13::multiplayer::launcher_room(room, runtime).dump();
            return 0;
        } catch (const std::exception& error) {
            std::cerr << error.what();
            return 1;
        }
    }
#endif
    if (argc < 2 || argc > 3) return 2;
    std::string error;
    auto& content = th13::sdl::prepared_content;
    if (!content.load(argv[1], error, argc > 2 ? argv[2] : "")) {
        std::cerr << error;
        return 1;
    }
    std::vector<std::uint8_t> text;
    if (!content.read("title.anm", text) || content.read("../title.anm", text)) return 3;
    std::cout.write(reinterpret_cast<const char*>(text.data()), text.size());
    const auto& music = content.music();
    if (!music.empty()) {
        std::cout.write(reinterpret_cast<const char*>(music.data()), music.size());
        return 0;
    }

    // With only the DAT, commands for the missing soundtrack must stay
    // harmless, including the trance transition. Item sounds still play.
    th13::sdl::AudioDevice audio;
    if (!audio.initialize(false) || !audio.queue_music(1, 0, "th13_01.wav") || !audio.trance_music(true) ||
        !audio.trance_music(false) || audio.music_requests_pending() || !audio.enqueue(0x25)) {
        std::cerr << audio.error;
        return 4;
    }
    audio.update();
    float pcm[64]{};
    if (!audio.mix(pcm, 32) || audio.statistics().started != 1 || !audio.statistics().nonzero_samples) {
        std::cerr << audio.error;
        return 5;
    }
}
