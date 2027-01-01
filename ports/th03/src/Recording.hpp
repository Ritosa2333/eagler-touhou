#pragma once

#include "Content.hpp"
#include "Controls.hpp"
#include <cstddef>
#include <optional>
#include <vector>

namespace th03::host {
class Recording {
public:
    Recording(const std::filesystem::path& file, bool versus);
    ~Recording();
    std::filesystem::path Workspace() { return scratch_.Workspace(); }
    unsigned Difficulty() const { return difficulty_; }
    unsigned Seed() const { return seed_; }
    std::size_t Size() const;
    // A paused room consumes a recording row without stepping the classic core.
    std::optional<Input> Prepare(std::size_t frame, int scene, bool canSurrender,
                                 std::array<bool, 2>& focused) const;
private:
    struct Row;
    std::vector<Row> rows_;
    eagler::pc98::Content scratch_;
    bool versus_, focus_, restartVote_;
    unsigned difficulty_ = 1, seed_ = 0;
};
}
