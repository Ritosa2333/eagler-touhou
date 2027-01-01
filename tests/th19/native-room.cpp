#include "RoomSetup.hpp"
#include <cstdio>
#include <stdexcept>

int main() try {
    using Json = nlohmann::json;
    using th19::native::RoomSetup;
    using th19::native::RoomWait;
    RoomWait wait;
    if (wait.expired(true, 30000) || !wait.expired(true, 30001) || wait.waiting(0, false, 30001))
        throw std::runtime_error("legacy TH19 room lost its packet timeout");
    wait.managed = true;
    if (wait.expired(false, 180000) || !wait.expired(false, 180001))
        throw std::runtime_error("TH19 admission or observer deadline changed");
    if (wait.waiting(3, true, 0) || wait.waiting(3, false, 20000))
        throw std::runtime_error("TH19 counted predicted frames as a stall");
    wait.received = 34999; // A ping is not the missing T19N input.
    if (wait.waiting(3, false, 34999) || !wait.waiting(3, false, 35000) ||
        wait.expired(true, 220000) || !wait.waiting(3, false, 220000))
        throw std::runtime_error("TH19 lost a stalled match or mistook traffic for progress");
    if (wait.waiting(4, false, 220001) || !wait.waiting(4, false, 235001) ||
        wait.waiting(4, true, 235002) || wait.waiting(4, false, 300000))
        throw std::runtime_error("TH19 did not dismiss or rearm the wait after recovery");

    const std::string generation(64, 'a');
    const auto request = Json::parse(R"({
        "run": 3, "seat": 0, "code": "4321", "client": "local_client_0",
        "gameplay": "ws://127.0.0.1/?room=th19mp-4321&run=3&player=0",
        "signal": "ws://127.0.0.1/?room=th19mp-4321&run=3&player=0&signal=1",
        "room": {"difficulty":3,"inputDelay":8,"adonisMode":1,"runtimeGeneration":"",
                 "seats":[{"loadout":18},{"loadout":18}],
                 "th19Rules":[0,2,3,4,4,1,1,38,38]}
    })");
    auto valid = request;
    valid["room"]["runtimeGeneration"] = generation;
    auto setup = RoomSetup(valid, generation);
    if (setup.match.characters[0] != 18 || setup.match.characters[1] != 18 || setup.match.rules[8] != 38 ||
        setup.match.delay != 8 || setup.match.rollback || setup.match.seed != (4321u ^ (3u * 0x9e3779b9u)))
        throw std::runtime_error("TH19 mirror match was changed");
    auto spectator = valid;
    spectator["spectator"] = true;
    spectator.erase("signal");
    spectator["room"].erase("th19Rules");
    if (RoomSetup(spectator, generation).match.rules != th19::native::Match{}.rules)
        throw std::runtime_error("incorrect defaults for older room");
    // The two active seats independently send the same confirmed scoreboard
    // sample. An observer and a process without room ownership must stay silent.
    auto guestRequest = valid;
    guestRequest["seat"] = 1u;
    guestRequest["client"] = "local_client_1";
    guestRequest["gameplay"] = "ws://127.0.0.1/?room=th19mp-4321&run=3&player=1";
    guestRequest["signal"] = guestRequest.at("gameplay").get<std::string>() + "&signal=1";
    auto guest = RoomSetup(guestRequest, generation);
    auto viewer = RoomSetup(spectator, generation);
    th19::native::MatchStats stats;
    stats.confirm(599, true, -1);
    stats.confirm(600, false, 1);
    if (!setup.takeStats(stats, true).is_null())
        throw std::runtime_error("unplayed frame produced a winner");
    stats.confirm(600, true, -1);
    if (!setup.takeStats(stats, false).is_null() || !viewer.takeStats(stats, true).is_null())
        throw std::runtime_error("report without ownership or from spectator");
    Json expected = {{"type", "th09-match"}, {"serial", 3}, {"start", 0}, {"frames", 600}};
    for (auto *player : {&setup, &guest})
        if (player->takeStats(stats, true) != expected || !player->takeStats(stats, true).is_null())
            throw std::runtime_error("missing or duplicate confirmed progress");
    stats.confirm(603, true, 1);
    stats.confirm(604, true, 0);
    expected["frames"] = 603;
    expected["winner"] = 1;
    for (auto *player : {&setup, &guest})
        if (player->takeStats(stats, true) != expected || !player->takeStats(stats, true).is_null())
            throw std::runtime_error("winner was lost, changed or repeated");
    if (!viewer.takeStats(stats, true).is_null() ||
        !RoomSetup(valid, generation).takeStats({}, true).is_null())
        throw std::runtime_error("observer or new run inherited a winner");
    int rejected = 0;
    auto invalid = [&](const char *pointer, Json replacement) {
        Json bad = valid;
        bad.at(Json::json_pointer(pointer)) = std::move(replacement);
        try {
            RoomSetup parsed(Json::parse(bad.dump()), generation);
        } catch (const std::exception &) {
            ++rejected;
            return;
        }
        throw std::runtime_error(std::string("TH19 accepted bad field ") + pointer);
    };
    invalid("/room/runtimeGeneration", std::string(64, 'b'));
    invalid("/room/seats", Json::parse(R"([{"loadout":1}])"));
    invalid("/room/seats", Json::parse(R"([{"loadout":1},{"loadout":2},{"loadout":3}])"));
    invalid("/room/seats/1", Json::object());
    invalid("/room/seats/0/loadout", 19);
    invalid("/room/seats/1/loadout", -1);
    invalid("/room/seats/1/loadout", 0x100000000ULL);
    invalid("/seat", 2);
    invalid("/room/difficulty", 4);
    invalid("/room/inputDelay", 9);
    invalid("/room/adonisMode", 3);
    invalid("/room/th19Rules", Json::object());
    invalid("/room/th19Rules", {0, 1, 1, 4, 4, 1, 1, 0});
    invalid("/room/th19Rules", {0, 1, 1, 4, 4, 1, 1, 0, 0, 0});
    invalid("/room/th19Rules/0", 1);
    invalid("/room/th19Rules/1", 3);
    invalid("/room/th19Rules/2", 4);
    invalid("/room/th19Rules/2", 2);
    invalid("/room/th19Rules/3", 3);
    invalid("/room/th19Rules/4", 5);
    invalid("/room/th19Rules/5", 0);
    invalid("/room/th19Rules/6", 2);
    invalid("/room/th19Rules/7", 39);
    invalid("/room/th19Rules/8", false);
    invalid("/room/th19Rules/8", 0.5);
    std::printf("TH19 setup accepted mirror/default rooms and rejected %d invalid requests\n", rejected);
    return 0;
} catch (const std::exception &e) {
    std::fprintf(stderr, "%s\n", e.what());
    return 1;
}
