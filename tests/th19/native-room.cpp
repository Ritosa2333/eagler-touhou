#include "RoomSetup.hpp"
#include <cstdio>
#include <stdexcept>

int main() try {
    using Json = nlohmann::json;
    using th19::native::RoomSetup;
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
