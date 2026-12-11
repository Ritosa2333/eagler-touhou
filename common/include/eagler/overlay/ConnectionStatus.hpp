#pragma once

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

struct PeerHudStatus {
    std::string_view route;
    int rtt = -1;
    int variation = -1;
    bool probesUnanswered = false;
};

void DrawPeerStatus(ImDrawList& draw, ImVec2 at, float scale, const std::string& name,
                    std::optional<int> rating, const PeerHudStatus& status, const ImFont* bold);
void DrawMatchStats(ImDrawList& draw, ImVec2 at, float scale, const MatchStats& stats, const ImFont* bold);
}

namespace Th09Overlay {
struct ConnectionStatus {
    const char* route = nullptr;
    unsigned player = 0;
    int rtt = -1;
    int variation = -1;
    bool probesUnanswered = false;
};
}
