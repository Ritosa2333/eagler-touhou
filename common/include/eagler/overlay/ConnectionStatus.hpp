#pragma once

#include <algorithm>
#include <optional>
#include <string>
#include <string_view>

struct ImDrawList;
struct ImFont;
struct ImVec2;

namespace eagler::overlay {
struct MatchStats {
    unsigned rollbackDepth, rollbackLimit, inputDelay;
    std::optional<unsigned> lossPermille;
};

// Several simulation callbacks can precede one presentation. Only the
// rollback peak is cumulative. The other fields describe the latest sample.
class MatchStatsBuffer {
public:
    void Update(std::optional<MatchStats> sample) {
        if (sample && latest_)
            sample->rollbackDepth = std::max(sample->rollbackDepth,latest_->rollbackDepth);
        latest_ = sample;
    }
    explicit operator bool() const { return latest_.has_value(); }
    std::optional<MatchStats> Take() {
        const auto sample = latest_;
        if (latest_) latest_->rollbackDepth = 0;
        return sample;
    }
private:
    std::optional<MatchStats> latest_;
};

struct PeerHudStatus {
    std::string route;
    int rtt = -1;
    int variation = -1;
    bool probesUnanswered = false;
};

// Returns the right edge including the route, for the next remote seat.
float DrawPeerStatus(ImDrawList& draw, ImVec2 at, float scale, const std::string& name,
                    std::optional<int> rating, const PeerHudStatus& status, const ImFont* bold);
void DrawMatchStats(ImDrawList& draw, ImVec2 at, float scale, const MatchStats& stats, const ImFont* bold);
}
