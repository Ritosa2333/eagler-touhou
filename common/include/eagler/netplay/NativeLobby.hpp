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
    using RoomFrame = std::function<void(const nlohmann::json&)>;
    struct Config {
        std::string relay;
        std::string product;
        std::string client;
        std::string member;
        unsigned players = 2;
        std::string site;
        bool allowLocalAccountTest = false;
        RoomFrame roomFrame;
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
        std::string_view gameplayUrl, std::string client, std::string ticket, RoomFrame onFrame = {});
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
