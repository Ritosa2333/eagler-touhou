#pragma once

#include <eagler/io/NativeRuntime.hpp>
#include <nlohmann/json.hpp>
#include <array>
#include <cstdint>
#include <limits>
#include <string>
#include <utility>
#include <vector>
#include <stdexcept>

namespace eagler::netplay {

// The desktop pipe and the Android activity deliver the same room snapshot.
// The game still owns the wire layout, loadout encoding and timing rules.
struct CooperativeRoomLaunch {
    using Json = nlohmann::json;
    using Word = std::uint32_t;
    std::string generation, relay, client;
    Word run, count, seat, difficulty, seed, mode, delay, reserve;
    bool spectator, automatic, challenge, keepBullets;
    std::array<Word, 2> session;
    std::array<Word, 3> loadouts{};

    static Word Number(const Json& value, Word max = std::numeric_limits<Word>::max()) {
        if (!value.is_number_unsigned() || value.get<std::uint64_t>() > max)
            throw std::runtime_error("Invalid cooperative room parameter");
        return value.get<Word>();
    }

    CooperativeRoomLaunch(const Json& launch, const std::string& product, Word maxDifficulty = 4) {
        const auto& room = launch.at("room");
        const auto& seats = room.at("seats");
        if (!seats.is_array() || (seats.size() != 2 && seats.size() != 3))
            throw std::runtime_error("Invalid cooperative room capacity");
        count = Word(seats.size());
        const auto code = launch.at("code").get<std::string>();
        if (code.size() < 4 || code.size() > 8 || code.find_first_not_of("0123456789") != std::string::npos)
            throw std::runtime_error("Invalid cooperative room code");
        run = Number(launch.at("run"));
        if (!run) throw std::runtime_error("Invalid cooperative room run");
        generation = room.at("runtimeGeneration").get<std::string>();
        relay = launch.at("gameplay").get<std::string>();
        client = launch.at("client").get<std::string>();
        if (generation.empty() || (relay.rfind("ws://",0) != 0 && relay.rfind("wss://",0) != 0) ||
            client.size() < 8 || client.size() > 64 ||
            client.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") != std::string::npos)
            throw std::runtime_error("Invalid cooperative room identity");
        spectator = launch.value("spectator",false);
        seat = spectator ? 0 : Number(launch.at("seat"),count-1);
        seed = Word(std::stoul(code) & 0xffffu);
        session = io::RoomSessionIdentity(product + ":" + product + "-" + code + ":" + std::to_string(run));
        difficulty = room.contains("difficulty") ? Number(room.at("difficulty"),maxDifficulty) : 1;
        mode = room.contains("adonisMode") ? Number(room.at("adonisMode"),2) : 0;
        delay = mode == 1 && room.contains("inputDelay") ? Number(room.at("inputDelay"),9) : 0;
        automatic = mode == 1 && room.value("inputDelayAuto",false);
        reserve = room.contains("predictionReserve") ? Number(room.at("predictionReserve"),2) : 2;
        challenge = room.value("challengeMode",false);
        keepBullets = challenge && room.value("challengeKeepBullets",false);
        for (Word i=0; i<count; ++i) {
            const auto& player = seats.at(i);
            if (!player.is_object()) throw std::runtime_error("Invalid cooperative room player");
            if (player.contains("loadout")) loadouts[i] = Number(player.at("loadout"));
        }
    }

    Json Setup(std::vector<Word> words) const {
        return {{"runtimeGeneration",generation},{"setup",std::move(words)},{"relay",relay},
            {"spectator",spectator ? client : std::string{}},{"lobbyClientId",client},{"run",run}};
    }
};

}
