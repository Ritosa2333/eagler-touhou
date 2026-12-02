#include "Host.hpp"
#include <eagler/io/NativeRuntime.hpp>
#include <nlohmann/json.hpp>
#include <iomanip>
#include <sstream>
#include <stdexcept>

namespace th09::desktop {

const RoomRuntime& room_runtime() {
    static const auto result = [] {
        const auto runtime = eagler::io::ReadDesktopNativeRuntime("th09mp", EAGLER_NATIVE_TARGET);
        std::ostringstream build;
        build << std::hex << std::setfill('0');
        for (unsigned i = 0; i < 3; ++i) build << std::setw(8) << runtime.build[i];
        return RoomRuntime{build.str(), runtime.generation, runtime.runtimeGeneration};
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

}
