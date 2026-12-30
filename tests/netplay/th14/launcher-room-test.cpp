#include "LauncherRoom.hpp"

#include <cstdio>
#include <stdexcept>
#include <string_view>

namespace {
using th11::desktop::LauncherRoom;
using Json = nlohmann::json;

void check(bool value, const char* message) {
    if (!value) throw std::runtime_error(message);
}
}  // namespace

int main() try {
    eagler::io::NativeRuntime runtime;
    runtime.runtimeGeneration = "installed";
    runtime.build = {11, 22, 33, 44};
    const auto source = Json::parse(R"({
        "room":{"runtimeGeneration":"installed","seats":[{"loadout":1},{"loadout":4}],
                "difficulty":4,"adonisMode":0,"inputDelay":8,"inputDelayAuto":false,
                "challengeMode":true,"challengeKeepBullets":true},
        "code":"123456","run":2,"seat":1,"spectator":false,"client":"tester_123",
        "gameplay":"ws://127.0.0.1/?room=th14mp-123456&run=2&player=1"
    })");
    const LauncherRoom player(source, runtime);
    // Little-endian session words for "th14mp:th14mp-123456:2", as in sdl-runtime/shell.mjs.
    check(player.words == std::array<unsigned, 20>{
        2, 2, 1, 4, 57920, 3472527115u, 2433937700u, 8, 0, 1, 2, 0, 0, 0, 11, 22, 33, 44, 12, 3},
        "two-player rollback launch");
    check(!*player.viewer(), "player has no viewer identifier");

    auto watch = source;
    watch["room"]["seats"].push_back({{"loadout", 5u}});
    watch["room"]["adonisMode"] = 1u;
    watch["room"]["inputDelay"] = 9u;
    watch["room"]["challengeKeepBullets"] = false;
    watch["spectator"] = true;
    watch["gameplay"] = "ws://127.0.0.1/?room=th14mp-123456&run=2&spectator=tester_123";
    const LauncherRoom spectator(watch, runtime);
    check(spectator.words == std::array<unsigned, 20>{
        2, 3, 0, 4, 57920, 3472527115u, 2433937700u, 9, 0, 1, 2, 0, 2, 1, 11, 22, 33, 44, 0, 1},
        "three-player delay launch for a spectator");
    check(std::string_view(spectator.viewer()) == "tester_123", "viewer identity");

    auto reject = [&](const char* name, const Json& value) {
        auto invalid = source;
        invalid["room"][name] = value;
        try {
            const LauncherRoom room(invalid, runtime);
        } catch (const std::exception&) {
            return;
        }
        throw std::runtime_error(name);
    };
    reject("runtimeGeneration", "old");
    reject("inputDelay", 9u);
    reject("inputDelayAuto", true);
    reject("challengeMode", false);
    reject("adonisMode", 2u);
    reject("seats", Json::parse(R"([{"loadout":6},{"loadout":0}])"));
    return 0;
} catch (const std::exception& error) {
    std::fprintf(stderr, "%s\n", error.what());
    return 1;
}
