#pragma once

#include "Core.hpp"

namespace th01 {
// A solo tape orders calls to the core. A recorded command need not be a game tick.
class SoloReplay {
    struct Command;
    Core game_{{},false};
    std::vector<Command> commands_;
    unsigned frame_ = 0;
    double interval_ = 0;
    void LoadScores(std::span<const std::uint8_t>);
    void Execute(const Command&);
public:
    explicit SoloReplay(const std::filesystem::path& path);
    ~SoloReplay();
    bool Advance();
    unsigned Frame() const { return frame_; }
    unsigned Checksum();
    double Interval() const { return interval_; }
    Core& Game() { return game_; }
};
}
