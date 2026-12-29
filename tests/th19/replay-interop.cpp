#include "Replay.hpp"
#include <iostream>
#include <nlohmann/json.hpp>
#include <stdexcept>

using namespace th19::native;
int main(int argc, char **argv) try {
    if (argc != 3)
        return 2;
    const auto frames = nlohmann::json::parse(std::cin).get<std::vector<Packet>>();
    Replay early;
    early.append(frames.at(0));
    early.append(frames.at(1));
    if (!early.save(argv[1]).empty())
        throw std::runtime_error("menu-only input created a replay");
    try {
        early.append(frames.at(3));
        return 3;
    } catch (const std::runtime_error &) {
    }
    for (const bool complete : {false, true}) {
        Replay replay;
        const auto count = frames.size() - (complete ? 0 : 1);
        for (std::size_t i = 0; i < count; ++i)
            replay.append(frames.at(i));
        try {
            replay.save(argv[2]); // Deliberately a file, not a replay directory.
            return 4;
        } catch (const std::exception &) {
        }
        const auto saved = replay.save(argv[1]);
        if (saved.empty() || replay.save(argv[1]) != saved)
            throw std::runtime_error("repeated shutdown wrote a second replay");
    }
    return 0;
} catch (const std::exception &error) {
    std::cerr << error.what() << '\n';
    return 1;
}
