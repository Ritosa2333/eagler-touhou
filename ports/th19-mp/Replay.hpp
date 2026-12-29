#pragma once
#include "Versus.hpp"

namespace th19::native {
// Consumes only the local confirmed T19S stream, independent of spectator upload.
class Replay {
  public:
    void append(const Packet &packet);
    std::string save(const std::string &directory);

  private:
    std::string config, path;
    std::uint64_t started = 0;
    std::array<Word, 2> previous{};
    Packet payload;
    bool played = false, complete = false;
};
} // namespace th19::native
