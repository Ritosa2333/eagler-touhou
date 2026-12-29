#pragma once

#include "Font.hpp"
#include "Host.hpp"
#include <array>
#include <cstdint>
#include <deque>
#include <functional>
#include <vector>

namespace soew::portable {

// One Win32 compatibility window is bound to the SDL thread. PCM buffers
// belong to the core until consumed or reset, as with waveOutWrite.
struct Output {
    struct Buffer {
        void* header;
        const std::int16_t* samples;
        unsigned count;
    };

    explicit Output(const std::string& directory);
    ~Output();
    Output(const Output&) = delete;
    Output& operator=(const Output&) = delete;

    eagler::pc98::Font font;
    std::vector<std::uint32_t> pixels;
    std::array<std::deque<Buffer>, 2> channels;
    std::vector<std::int16_t> mixed;
    unsigned phase = 0;
    bool paused = false, running = true, fastForward = false;
    std::function<double()> motion;

    void Mix(eagler::pc98::Audio& output, bool roomPaused);
    void ImportReplay();
};

int Play(eagler::pc98::Options options, bool coop);
}
