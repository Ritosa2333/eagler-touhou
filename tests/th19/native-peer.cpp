#include <eagler/netplay/NativeRoomTransport.hpp>

#include <array>
#include <chrono>
#include <cstdio>
#include <stdexcept>
#include <thread>

int main(int argc, char **argv) try {
    using namespace std::chrono_literals;
    using Clock = std::chrono::steady_clock;
    if (argc != 4 || std::string_view(argv[1]).find("ws://127.0.0.1:") != 0 ||
        (std::string_view(argv[2]) != "0" && std::string_view(argv[2]) != "1"))
        throw std::runtime_error("Expected local signaling URL and seat");
    const auto seat = unsigned(argv[2][0] - '0');
    Netplay::NativeRoomTransport room;
    Netplay::RoomCapabilities capabilities;
    capabilities.singleOrderedChannel = std::string_view(argv[3]) == "ordered";
    room.Connect(argv[1], "th19", seat, 2, false, {}, capabilities);
    const auto deadline = Clock::now() + 20s;
    unsigned sent = 0, received = 0;
    while (Clock::now() < deadline) {
        room.Pump();
        if (room.Failed() || room.Disconnected())
            throw std::runtime_error("RTC peer failed: " + room.LastError());
        if (room.IsOpen()) {
            while (sent < 64) {
                const std::array<std::uint8_t, 12> message{'T', '1', '9', 'N', 1, 8, std::uint8_t(sent),
                                                           0,   0,   0,   1,   0};
                if (!room.SendControl(message.data(), message.size()))
                    break;
                ++sent;
            }
            std::vector<std::uint8_t> message;
            while (room.Poll(&message)) {
                if (message != std::vector<std::uint8_t>{'T', '1', '9', 'N', 1, 8, std::uint8_t(received),
                                                         0, 0, 0, 1, 0})
                    throw std::runtime_error("TH19 ordered selection input lost or duplicated");
                ++received;
            }
            if (received == 64 && sent == 64) {
                std::this_thread::sleep_for(200ms);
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
