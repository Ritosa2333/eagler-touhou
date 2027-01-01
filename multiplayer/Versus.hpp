#pragma once

#include <array>
#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <vector>

namespace th19::native {
using Word = std::uint32_t;
using Packet = std::vector<std::uint8_t>;
struct Input {
    Word keys = 0, direct = 0;
    float x = 0, y = 0;
    bool operator==(const Input &other) const {
        return keys == other.keys && direct == other.direct && x == other.x && y == other.y;
    }
};
struct Match {
    void validate() const;
    std::string build;
    Word seed = 1, difficulty = 1, delay = 0;
    bool rollback = true;
    std::array<Word, 2> characters{};
    std::array<Word, 9> rules{0, 1, 1, 4, 4, 1, 1, 0, 0};
};
// Mirrors the local room panel in netplay.mjs. A recorded winner belongs to
// the first confirmed match completion, even if later frames return to title.
struct MatchStats {
    Word frames = 0;
    int winner = -1;
    void confirm(Word count, bool played, int result);
};

class Versus {
  public:
    using Send = std::function<void(const Packet &)>;
    enum class Phase { Hello, Selection, Ready, Battle, Complete };
    Versus(Match, Word side, Send send, Send publish = {}, Send record = {});
    ~Versus();
    void receive(const Packet &);
    // True only when the battle executed the next frame, including prediction.
    bool step(Input, bool present = true);
    Phase phase() const;
    Word confirmed() const;
    MatchStats stats() const;
    Word repairs() const;

  private:
    struct Impl;
    std::unique_ptr<Impl> session;
};
class Observer {
  public:
    explicit Observer(Match);
    ~Observer();
    void receive(const Packet &);
    bool step(bool present = true);
    Word received() const;
    Word frame() const;

  private:
    struct Impl;
    std::unique_ptr<Impl> session;
};
} // namespace th19::native
