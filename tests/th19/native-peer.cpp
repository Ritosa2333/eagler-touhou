#include "../../ports/th19-mp/OrderedOutput.hpp"

#include <chrono>
#include <cstdio>
#include <iostream>
#include <stdexcept>
#include <string>
#include <thread>

int main(int argc, char **argv) try {
    using namespace std::chrono_literals;
    using Clock = std::chrono::steady_clock;
    if (argc != 4 || std::string_view(argv[1]).find("ws://127.0.0.1:") != 0 ||
        (std::string_view(argv[2]) != "0" && std::string_view(argv[2]) != "1"))
        throw std::runtime_error("Expected local signaling URL and seat");
    const auto seat = unsigned(argv[2][0] - '0');
    th19::native::OrderedOutput output;
    auto &room = output.transport;
    const bool departure = std::string_view(argv[3]) == "departure";
    const bool waitForBrowser = std::string_view(argv[3]) == "browser-departure";
    Netplay::RoomCapabilities capabilities;
    capabilities.singleOrderedChannel = waitForBrowser || departure || std::string_view(argv[3]) == "ordered";
    room.Connect(argv[1], "th19", seat, 2, false, {}, capabilities);
    const auto deadline = Clock::now() + 20s;
    unsigned sent = 0, received = 0;
    bool echoed = false;
    while (Clock::now() < deadline) {
        if (!output.pump()) {
            if ((waitForBrowser || (departure && seat == 1)) && received == 64) {
                std::puts("TH19 peer departure confirmed");
                return 0;
            }
            throw std::runtime_error("Unexpected departure after " + std::to_string(received) + " packets");
        }
        if (output.ready()) {
            while (sent < 64) {
                const std::vector<std::uint8_t> message{'T', '1', '9', 'N', 1, 8, std::uint8_t(sent),
                                                        0,   0,   0,   1,   0};
                output.send(message);
                ++sent;
            }
            std::vector<std::uint8_t> message;
            while (room.Poll(&message)) {
                if (message != std::vector<std::uint8_t>{'T', '1', '9', 'N', 1, 8, std::uint8_t(received),
                                                         0, 0, 0, 1, 0})
                    throw std::runtime_error("TH19 ordered selection input lost or duplicated");
                ++received;
            }
            if (!echoed && received == 64 && sent == 64) {
                std::puts("TH19 echo complete");
                std::fflush(stdout);
                echoed = true;
                if (waitForBrowser)
                    continue;
                // Hold the transport open until the harness verifies both peers.
                std::string command;
                if (!(std::cin >> command) || command != "finish")
                    throw std::runtime_error("Missing TH19 finish barrier");
                if (departure && seat == 1) {
                    // Sample a frame after the other seat leaves, before pumping again.
                    output.send({'T', '1', '9', 'N', 1, 8, 64, 0, 0, 0, 1, 0});
                    continue;
                }
                std::printf("TH19 seat %u sent and received 64 ordered packets\n", seat);
                return 0;
            }
        }
        std::this_thread::sleep_for(2ms);
    }
    throw std::runtime_error("TH19 RTC peer timed out");
} catch (const std::exception &e) {
    std::fprintf(stderr, "%s\n", e.what());
    return 1;
}
