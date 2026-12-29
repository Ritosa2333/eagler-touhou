// A test peer for rtc-room-browser.mjs. Only connects to the local test Relay.
#include <eagler/netplay/NativeRoomTransport.hpp>

#include <chrono>
#include <cstdio>
#include <stdexcept>
#include <thread>

int main(int argc, char **argv) try {
    using namespace std::chrono_literals;
    using Room = Netplay::NativeRoomTransport;
    const bool udp = argc == 4 && std::string_view(argv[3]) == "udp";
    if ((!udp && argc != 3) || std::string_view(argv[1]).rfind("ws://127.0.0.1:", 0) != 0 ||
        (std::string_view(argv[2]) != "0" && std::string_view(argv[2]) != "1"))
        throw std::invalid_argument("expected local signaling URL and seat");
    const auto local = static_cast<std::uint8_t>(argv[2][0] - '0');
    const auto remote = static_cast<std::uint8_t>(1 - local);
    // The browser drives mixed games. In an all-native room seat 0 starts
    // each exchange and waits for the peer to consume the final control.
    const bool initiator = udp && local == 0;
    Room room;
    room.Connect(argv[1], "th09", local, 2, false, {}, Netplay::RoomCapabilities::InteractiveUdp(false));
    unsigned expected = 1;
    bool started = false;
    const auto send = [&](unsigned sequence) {
        const std::uint8_t bytes[]{static_cast<std::uint8_t>(sequence), local};
        const bool sent = sequence == 2 ? room.SendTo(remote, bytes, sizeof bytes)
                        : udp && sequence == 3 ? room.SendRepairTo(remote, bytes, sizeof bytes)
                        : room.SendControl(bytes, sizeof bytes);
        if (!sent) throw std::runtime_error("packet rejected");
    };
    std::uint64_t firstRevision = 0;
    const auto deadline = std::chrono::steady_clock::now() + 45s;
    while (std::chrono::steady_clock::now() < deadline) {
        room.Pump();
        if (initiator && expected == 4 && room.PeerDisconnected()) return 0;
        if (room.Failed() || room.Disconnected())
            throw std::runtime_error("peer stopped: " + room.LastError());
        if (room.IsOpen()) {
            room.SetAdaptiveRouteActive(true);
            if (initiator && !started) {
                send(1);
                started = true;
            }
            std::vector<std::uint8_t> packet;
            while (room.Poll(&packet)) {
                if (packet.size() != 2 || packet[0] != expected || packet[1] != remote)
                    throw std::runtime_error("wrong seat, order or duplicate packet");
                const auto link = room.LinkStatus(remote);
                if (expected == 1) firstRevision = link.revision;
                if (link.route != (udp ? Room::Route::Nat4 : Room::Route::Direct) ||
                    (link.revision != firstRevision) != (!udp && expected >= 3))
                    throw std::runtime_error("unexpected route or generation");
                if (expected == 4) {
                    if (initiator) throw std::runtime_error("unexpected final reply");
                    std::puts(udp ? "control, input and repair via direct UDP" : "same run, new WebRTC connection");
                    room.Shutdown();
                    return 0;
                }
                send(initiator ? expected + 1 : expected);
                ++expected;
            }
        }
        std::this_thread::sleep_for(1ms);
    }
    throw std::runtime_error("timed out waiting for local peer");
} catch (const std::exception &error) {
    std::fprintf(stderr, "%s\n", error.what());
    return 1;
}
