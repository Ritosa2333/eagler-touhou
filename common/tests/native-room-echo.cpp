// A test peer for rtc-room-browser.mjs. Only connects to the local test Relay.
#include <eagler/netplay/NativeRoomTransport.hpp>

#include <chrono>
#include <cstdio>
#include <stdexcept>
#include <thread>

int main(int argc, char **argv) try {
    using namespace std::chrono_literals;
    using Room = Netplay::NativeRoomTransport;
    if (argc != 3 || std::string_view(argv[1]).rfind("ws://127.0.0.1:", 0) != 0 ||
        (std::string_view(argv[2]) != "0" && std::string_view(argv[2]) != "1"))
        throw std::invalid_argument("expected local signaling URL and seat");
    const auto local = static_cast<std::uint8_t>(argv[2][0] - '0');
    const auto remote = static_cast<std::uint8_t>(1 - local);
    Room room;
    room.Connect(argv[1], "th09", local, 2, false, {}, Netplay::RoomCapabilities::InteractiveUdp(false));
    unsigned expected = 1;
    std::uint64_t firstRevision = 0;
    const auto deadline = std::chrono::steady_clock::now() + 45s;
    while (std::chrono::steady_clock::now() < deadline) {
        room.Pump();
        if (room.Failed() || room.Disconnected())
            throw std::runtime_error("peer stopped: " + room.LastError());
        if (room.IsOpen()) {
            room.SetAdaptiveRouteActive(true);
            std::vector<std::uint8_t> packet;
            while (room.Poll(&packet)) {
                if (packet.size() != 2 || packet[0] != expected || packet[1] != remote)
                    throw std::runtime_error("wrong seat, order or duplicate packet");
                const auto link = room.LinkStatus(remote);
                if (expected == 1) firstRevision = link.revision;
                if (link.route != Room::Route::Direct || (link.revision != firstRevision) != (expected >= 3))
                    throw std::runtime_error("unexpected route or generation");
                if (expected == 4) {
                    std::puts("same run, new WebRTC connection");
                    room.Shutdown();
                    return 0;
                }
                packet[1] = local;
                const bool sent = expected == 2 ? room.SendTo(remote, packet.data(), packet.size())
                                                : room.SendControl(packet.data(), packet.size());
                if (!sent) throw std::runtime_error("reply rejected");
                ++expected;
            }
        }
        std::this_thread::sleep_for(1ms);
    }
    throw std::runtime_error("timed out waiting for local browser");
} catch (const std::exception &error) {
    std::fprintf(stderr, "%s\n", error.what());
    return 1;
}
