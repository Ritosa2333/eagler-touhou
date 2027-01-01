#pragma once

#include <nlohmann/json.hpp>
#include <memory>
#include <optional>
#include <string_view>
#include <tuple>
#include <utility>

namespace Netplay { class NativeLobby; }

namespace th09::desktop {

class RoomLobby {
public:
    struct Start { std::string options, issue; };

    RoomLobby();
    ~RoomLobby();
    bool Open();
    void Close();
    bool Poll();
    const nlohmann::json& Snapshot() const { return snapshot; }
    bool CanSignIn() const;
    bool SignIn(std::string identity, std::string password);
    int LocalSeat(const nlohmann::json& room) const;
    void Send(nlohmann::json action);
    void Adopt(const nlohmann::json& options);
    void QueueDirectStart(bool host, const std::string& endpoint);
    std::optional<Start> TakeStart();
    unsigned InitialRoute() const { return initialRoute; }
    void SetInitialRoute(unsigned route);
    std::string_view PreferredRoute() const;

private:
    std::unique_ptr<Netplay::NativeLobby> service;
    nlohmann::json snapshot;
    std::tuple<std::string, std::string, unsigned> lastRun;
    std::string directStart;
    bool startUpdate = false;
    unsigned initialRoute = 0;
};

RoomLobby& room_lobby();

}
