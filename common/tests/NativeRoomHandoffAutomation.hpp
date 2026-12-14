#pragma once

#include <eagler/netplay/NativeLobby.hpp>
#include <filesystem>
#include <fstream>

namespace Netplay::testing {

inline void PumpRoomHandoff(NativeLobby& lobby, const std::filesystem::path& root) {
    const auto commandPath = root / "handoff-action.json";
    std::ifstream input(commandPath);
    if (input) {
        auto command = nlohmann::json::parse(input,nullptr,false);
        input.close();
        std::error_code error;
        std::filesystem::remove(commandPath,error);
        if (command.is_object() && !error) lobby.Send(std::move(command));
    }

    if (auto offer = lobby.TakeRoomHandoffOffer()) {
        std::ofstream output(root / "handoff-offer.json");
        output << nlohmann::json{{"code",offer->code},{"ticket",offer->ticket},
            {"expiresAt",offer->expiresAt},{"serial",offer->serial},
            {"owner",offer->owner == NativeLobby::RoomOwner::Lobby ? "lobby" : "game"}};
    }
}

} // namespace Netplay::testing
