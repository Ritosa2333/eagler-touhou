#pragma once
#include <SDL3/SDL_events.h>
#include <eagler/overlay/ConnectionStatus.hpp>
#include <nlohmann/json_fwd.hpp>
#include <optional>
#include <string>
namespace Th09Overlay {
struct ConnectionStatus {
    const char* route = nullptr;
    unsigned player = 0;
    int rtt = -1;
    int variation = -1;
    bool probesUnanswered = false;
};
bool Open(SDL_Window* window);
void Close();
bool HandleEvent(const SDL_Event& event);
bool CapturesKeyboard();
bool NeedsPresentation();
void Composite(int x, int y, int width, int height);
bool ShowLobby();
enum class RoomPhase { idle, connecting, synchronizing, selection, playing, loadingSpectator, spectating, results };
void SetRoomPhase(RoomPhase phase, unsigned completed = 0, unsigned total = 0);
void SetTransportRecovering(bool recovering);
void SetConnectionStatus(ConnectionStatus status);
using eagler::overlay::MatchStats;
void SetMatchStats(std::optional<MatchStats> stats);
void SetEscapeAvailable(bool available);
bool TakeEscapeRequest();
void FinishRoom(const char* error, bool showRoom = true);
void AdoptRoom(const nlohmann::json& options);
void RefreshLobby();
void SetLobbyIssue(std::string issue);
bool TakeReturnRequest();
void SetRouteSwitch(const char* from, int fromMs, const char* to, int toMs, bool switching);
bool TakeRouteSwitchRequest();
}
