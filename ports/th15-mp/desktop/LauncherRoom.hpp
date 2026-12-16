#pragma once
#include "../../../common/platform/native/netplay/LauncherRoomProtocol.hpp"
#include "../web/cpp/multiplayer/SessionSetup.hpp"

#include <eagler/io/NativeRuntime.hpp>
#include <nlohmann/json.hpp>
#include <stdexcept>

namespace th15::desktop {
inline eagler::netplay::LauncherRoom parse_launcher_room(
    std::string_view line, const eagler::io::NativeRuntime& installed) try {
    using Json = nlohmann::json;
    const auto launch = Json::parse(line);
    auto result = eagler::netplay::ParseLauncherRoom(launch, installed.runtimeGeneration, "th15mp");
    const auto& room = launch.at("room");
    using eagler::netplay::LauncherRoomWord;
    multiplayer::SessionSetup setup;
    if (room.contains("chapterThreshold")) {
        setup.chapter_threshold = LauncherRoomWord(room.at("chapterThreshold"));
        if (!setup.chapter_threshold) throw std::runtime_error("Invalid chapter threshold");
    }
    setup.player_count = result.player_count;
    setup.local_player = result.seat;
    const auto& seats = room.at("seats");
    for (unsigned i = 0; i < result.player_count; ++i)
        setup.selections[i] = LauncherRoomWord(seats.at(i).at("loadout"));
    setup.difficulty = LauncherRoomWord(room.at("difficulty"));
    setup.seed = std::stoul(result.code) & 0xffffu;
    const auto id = eagler::io::RoomSessionIdentity("th15mp:th15mp-" + result.code + ":" + std::to_string(result.serial));
    setup.session_id = id[0] | (std::uint64_t(id[1]) << 32);
    setup.mode = LauncherRoomWord(room.at("adonisMode"));
    setup.automatic = room.value("inputDelayAuto", false);
    setup.requested_delay = setup.input_delay = LauncherRoomWord(room.value("inputDelay", Json(0u)));
    setup.prediction_reserve = LauncherRoomWord(room.value("predictionReserve", Json(2u)));
    setup.challenge = room.value("challengeMode", false);
    setup.keep_bullets_on_miss = room.value("challengeKeepBullets", false);
    setup.build = installed.build;
    if (!setup.valid()) throw std::runtime_error("Invalid launcher session");
    const auto encoded = EncodeSessionSetup(setup);
    result.setup.assign(encoded.begin(), encoded.end());
    return result;
} catch (const nlohmann::json::exception&) {
    throw std::runtime_error("Malformed launcher room");
}
}
