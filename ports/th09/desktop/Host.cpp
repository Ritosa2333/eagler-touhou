#include "Host.hpp"
#include <eagler/io/NativeRuntime.hpp>
#include <nlohmann/json.hpp>
#include <iomanip>
#include <sstream>
#include <stdexcept>

namespace th09::desktop {

const RoomRuntime& room_runtime() {
    static const auto result = []() -> RoomRuntime {
#if defined(TH09_APK_ROOM_BUILD)
        return {TH09_APK_ROOM_BUILD, TH09_APK_ROOM_GENERATION, TH09_APK_ROOM_GENERATION};
#elif defined(__ANDROID__)
        throw std::runtime_error("The APK does not declare a th09 room runtime");
#else
        const auto runtime = eagler::io::ReadDesktopNativeRuntime("th09mp", EAGLER_NATIVE_TARGET);
        std::ostringstream build;
        build << std::hex << std::setfill('0');
        for (unsigned i = 0; i < 3; ++i) build << std::setw(8) << runtime.build[i];
        return RoomRuntime{build.str(), runtime.generation, runtime.runtimeGeneration};
#endif
    }();
    return result;
}

void verify_room_runtime(const nlohmann::json& options) {
    const auto& runtime = room_runtime();
    if (options.contains("udp")) return;
    if (options.value("build", std::string{}) != runtime.build ||
        options.value("runtimeGeneration", std::string{}) != runtime.runtimeGeneration)
        throw std::runtime_error("The room does not match this prepared th09 Runtime");
}

nlohmann::json room_start_options(const nlohmann::json& room, unsigned serial, int side,
    bool spectator, const std::string& code, const std::string& client,
    const std::string& gameplay, const std::string& signal) {
    using Json = nlohmann::json;
    const auto& runtime = room_runtime();
    if (serial == 0 || side < 0 || side > 1 || code.size() < 4 || code.size() > 8 ||
        code.find_first_not_of("0123456789") != std::string::npos ||
        room.value("runtimeGeneration", std::string{}) != runtime.runtimeGeneration)
        throw std::runtime_error("Invalid th09 room start or runtime generation");
    const auto seats = room.value("seats", Json::array());
    auto loadouts = Json::array();
    for (unsigned i = 0; i < 2; ++i)
        loadouts.push_back({{"character", i < seats.size() && seats[i].is_object()
            ? seats[i].value("loadout", i) : i}});
    return Json{{"build",runtime.build},{"runtimeGeneration",runtime.runtimeGeneration},
        {"netplayUrl",gameplay},{"signalUrl",signal},{"run",serial},{"lobbyClientId",client},
        {"netplayPlayer",side},{"netplayPlayerCount",2},{"netplaySeed",std::stoul(code) & 0xffffu},
        {"netplayInGameSelection",true},{"netplayLoadouts",loadouts},
        {"netplayDifficulty",room.value("difficulty",1u)},{"netplayAdonisMode",room.value("adonisMode",0u)},
        {"netplayInputDelay",room.value("inputDelay",0u)},{"netplayInputDelayAuto",room.value("inputDelayAuto",false)},
        {"netplayPredictionReserve",room.value("predictionReserve",2u)},
        {"netplayDisableLocalChargePriority",room.value("disableLocalChargePriority",false)},
        {"netplayReworkPoFV",room.value("reworkPoFV",false)},{"netplayPreferTurn",false},
        {"netplaySpectator",spectator},{"netplaySpectatorTimeline",room.value("spectatorTimeline",false)}};
}

}
