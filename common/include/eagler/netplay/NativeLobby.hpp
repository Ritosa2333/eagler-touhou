#pragma once

#include <cstdint>
#include <functional>
#include <memory>
#include <optional>
#include <string>
#include <string_view>

#include <nlohmann/json.hpp>

namespace Netplay {

class NativeLobby {
public:
    // The worker delivers JSON objects in order. A null value marks EOF
    // on the room socket only, independent of the gameplay connection.
    using RoomFrame = std::function<void(const nlohmann::json&)>;
    // Invoked only by the lobby worker. Refresh receives a trusted account
    // origin and must not block the room socket while waiting for HTTP.
    struct Extension {
        virtual ~Extension() = default;
        virtual bool IsNotification(std::string_view type) const = 0;
        virtual void Reset(nlohmann::json& view) = 0;
        virtual bool Refresh(nlohmann::json& view, const std::string& origin) = 0;
    };
    struct Config {
        std::string relay;
        std::string product;
        std::string client;
        std::string member;
        unsigned players = 2;
        std::string site;
        bool allowLocalAccountTest = false;
        RoomFrame roomFrame;
        std::shared_ptr<Extension> extension;
        // The launcher owns discovery while the game holds a single room.
        bool openDirectory = true;
        // Bind the handoff URL and snapshots. Discovery and later manual joins are independent.
        std::string adoptedInstance;
    };

    enum class RoomOwner { Lobby, Game };
    struct RoomHandoffOffer {
        std::string code, ticket;
        std::int64_t expiresAt;
        std::uint32_t serial;
        RoomOwner owner;
    };

    explicit NativeLobby(Config config);
    ~NativeLobby();
    NativeLobby(const NativeLobby&) = delete;
    NativeLobby& operator=(const NativeLobby&) = delete;

    void Send(nlohmann::json action);
    void PrepareRoomHandoff(RoomOwner owner, std::uint32_t serial);
    std::optional<RoomHandoffOffer> TakeRoomHandoffOffer();
    void RedeemRoomHandoff(std::string code, std::string ticket);
    static std::unique_ptr<NativeLobby> AdoptGameRoom(std::string_view product,
        std::string_view gameplayUrl, std::string client, std::string ticket, RoomFrame onFrame = {},
        std::shared_ptr<Extension> extension = {}, std::string site = {});
    bool CanSignIn() const;
    bool SignIn(std::string identity, std::string password);
    nlohmann::json TakeSnapshot();
    const Config& Settings() const { return config_; }

private:
    struct State;
    Config config_;
    std::unique_ptr<State> state_;
};

} // namespace Netplay
