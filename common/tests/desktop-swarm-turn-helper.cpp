#include <nlohmann/json.hpp>
#include <chrono>
#include <fstream>
#include <filesystem>
#include <iostream>
#include <limits>
#include <thread>

int main(int argc, char **argv)
{
    if (argc != 2 || std::string(argv[1]) != "--desktop") return 1;
    std::string line;
    if (!std::getline(std::cin, line)) return 2;
    const auto grant = nlohmann::json::parse(line);
    const auto marker = grant.at("marker").get<std::string>();
    const auto mode = grant.at("mode").get<std::string>();
    { std::ofstream started(std::filesystem::u8path(marker + ".started")); started << "started"; }
    if (mode == "valid" || mode == "fragmented") {
        std::cout << "Swarm TURN listening on 127.0.0.1:" << std::flush;
        if (mode == "fragmented") std::this_thread::sleep_for(std::chrono::milliseconds(40));
        std::cout << "34951\r\n" << std::flush;
    } else if (mode == "invalid-port") {
        std::cout << "Swarm TURN listening on 127.0.0.1:65536\n" << std::flush;
    } else if (mode == "invalid-prefix") {
        std::cerr << "not a TURN helper\n" << std::flush;
    } else if (mode == "overlong") {
        std::cout << std::string(300, 'x') << std::flush;
    }
    if (mode != "exit") std::cin.ignore(std::numeric_limits<std::streamsize>::max());
    { std::ofstream closed(std::filesystem::u8path(marker + ".closed")); closed << "closed"; }
}
