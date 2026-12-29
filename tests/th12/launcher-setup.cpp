#include "LauncherSetup.hpp"
#include <iostream>

int main() {
    using Json = nlohmann::json;
    try {
        const auto input = Json::parse(std::cin);
        eagler::io::NativeRuntime installed;
        installed.runtimeGeneration = input.at("generation").get<std::string>();
        installed.build = input.at("build").get<std::array<std::uint32_t, 4>>();
        const eagler::netplay::CooperativeRoomLaunch room(input.at("launch"), "th12mp");
        const auto setup = th12host::launcher_setup(room, installed);
        std::cout << Json(th12::multiplayer::EncodeSessionSetup(setup)).dump() << '\n';
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
