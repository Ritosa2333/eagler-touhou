#include "SpectatorStream.hpp"
#include <rtc/websocketserver.hpp>

#include <algorithm>
#include <array>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <thread>

namespace {
using Bytes = std::vector<std::uint8_t>;
using Clock = std::chrono::steady_clock;
using namespace std::chrono_literals;
namespace Stream = th09::desktop;
constexpr char build[] = "e37d8f5e5d1d610e8badcae4";
constexpr std::array<std::uint8_t, 12> buildBytes{0xe3,0x7d,0x8f,0x5e,0x5d,0x1d,0x61,0x0e,0x8b,0xad,0xca,0xe4};
std::vector<double> pumpTimes;

void require(bool valid, const char* message) {
    if (!valid) throw std::runtime_error(message);
}

template<class Predicate> void wait(Predicate ready, const char* message) {
    const auto deadline = Clock::now() + 5s;
    while (!ready()) {
        require(Clock::now() < deadline, message);
        const auto began = Clock::now();
        Stream::pumpSpectatorStream();
        pumpTimes.push_back(std::chrono::duration<double, std::milli>(Clock::now() - began).count());
        std::this_thread::sleep_for(1ms);
    }
}

struct Peer {
    std::shared_ptr<rtc::WebSocket> socket;
    std::mutex mutex;
    std::vector<Bytes> received;
};

struct Relay {
    std::mutex mutex;
    std::shared_ptr<Peer> peer;
    rtc::WebSocketServer server;

    static rtc::WebSocketServer::Configuration config() {
        rtc::WebSocketServer::Configuration result;
        result.port = 0;
        result.bindAddress = "127.0.0.1";
        return result;
    }
    Relay(): server(config()) {
        server.onClient([this](std::shared_ptr<rtc::WebSocket> socket) {
            auto accepted = std::make_shared<Peer>();
            accepted->socket = std::move(socket);
            accepted->socket->onMessage([weak = std::weak_ptr<Peer>(accepted)](rtc::message_variant message) {
                if (const auto owner = weak.lock()) {
                    if (const auto* binary = std::get_if<rtc::binary>(&message)) {
                        const auto* bytes = reinterpret_cast<const std::uint8_t*>(binary->data());
                        std::lock_guard lock(owner->mutex);
                        owner->received.emplace_back(bytes, bytes + binary->size());
                    }
                }
            });
            std::lock_guard lock(mutex);
            peer = std::move(accepted);
        });
    }
    ~Relay() {
        Stream::closeSpectatorStream();
        server.stop();
    }
    std::shared_ptr<Peer> open(bool viewer = false) {
        require(Stream::openSpectatorStream("ws://127.0.0.1:" + std::to_string(server.port()), build, viewer), "stream open failed");
        std::shared_ptr<Peer> result;
        wait([&] {
            std::lock_guard lock(mutex);
            result = peer;
            return result && result->socket->isOpen();
        }, "server did not accept stream");
        return result;
    }
};

std::uint32_t word(const Bytes& bytes, std::size_t offset) {
    std::uint32_t value = 0;
    for (unsigned i = 0; i < 4; ++i) value |= std::uint32_t(bytes.at(offset + i)) << (8 * i);
    return value;
}

float coordinate(const Bytes& packet, std::size_t offset) {
    const auto bits = word(packet, offset);
    float value;
    static_assert(sizeof(value) == sizeof(bits));
    std::memcpy(&value, &bits, sizeof(value));
    return value;
}

void verifyPublisher(const char* wirePath) {
    Relay relay;
    const auto peer = relay.open();
    std::array<std::uint8_t, 78> begin;
    std::array<std::uint8_t, 80> charge;
    for (unsigned i = 0; i < begin.size(); ++i) begin[i] = std::uint8_t(i * 3);
    for (unsigned i = 0; i < charge.size(); ++i) charge[i] = std::uint8_t(255 - i);
    // A frame outside an open match must never enter the live stream.
    Stream::publishInput(0, 1, 2, 0, 0, 0, 0, 0, 0, nullptr, 0);
    Stream::publishBegin(0, begin.data(), begin.size());
    constexpr unsigned frames = 2048;
    for (unsigned frame = 1; frame <= frames; ++frame)
        Stream::publishInput(frame, 0x1234, 0x5678, 1, 12.5f, 24.75f, 2, 48.5f, 96.25f, charge.data(), charge.size());
    Stream::publishRound(frames + 1, 3);
    Stream::publishEnd(frames + 2);
    Stream::publishInput(frames + 3, 1, 2, 0, 0, 0, 0, 0, 0, nullptr, 0);
    std::array<std::uint32_t, 16> startup{};
    startup[1] = 4; startup[5] = 3; startup[6] = 5; startup[7] = 7; startup[8] = 11;
    startup[9] = 17; startup[10] = 1; startup[11] = 2; startup[13] = 3; startup[14] = 19; startup[15] = 23;
    Stream::publishTiming(startup.data(), true);
    wait([&] { std::lock_guard lock(peer->mutex); return peer->received.size() >= frames + 4; }, "publisher tail was not delivered");
    require(!Stream::spectatorStreamFailed(), "publisher failed");
    {
        std::lock_guard lock(peer->mutex);
        const auto& packets = peer->received;
        require(packets.size() == frames + 4, "duplicate publisher packets");
        for (const auto& packet : packets)
            require(packet.size() >= 25 && packet[0] == 0xe8 && std::equal(buildBytes.begin(), buildBytes.end(), packet.begin() + 13), "publisher build envelope differs");
        const auto& timing = packets.front();
        require(timing.size() == 41 && std::memcmp(timing.data() + 1, "T9TM", 4) == 0 && word(timing, 9) == 17 &&
                word(timing, 25) == 5 && word(timing, 29) == 18 && word(timing, 33) == 1 && word(timing, 37) == 19, "timing priority or fields differ");
        require(packets[1].size() == 103 && std::memcmp(packets[1].data() + 1, "T9BG", 4) == 0 &&
                std::equal(begin.begin(), begin.end(), packets[1].begin() + 25), "begin payload differs");
        for (unsigned frame = 1; frame <= frames; ++frame) {
            const auto& packet = packets[frame + 1];
            require(packet.size() == 127 && std::memcmp(packet.data() + 1, "T9SP", 4) == 0 && word(packet, 9) == frame &&
                    std::equal(charge.begin(), charge.end(), packet.begin() + 47), "input order or payload differs");
            require(packet[25] == 0x34 && packet[26] == 0x12 && packet[27] == 1 &&
                    coordinate(packet, 28) == 12.5f && coordinate(packet, 32) == 24.75f, "left input differs");
            require(packet[36] == 0x78 && packet[37] == 0x56 && packet[38] == 2 &&
                    coordinate(packet, 39) == 48.5f && coordinate(packet, 43) == 96.25f, "right input differs");
        }
        const auto& round = packets[frames + 2];
        require(round.size() == 29 && std::memcmp(round.data() + 1, "T9RD", 4) == 0 &&
                word(round, 9) == frames + 1 && word(round, 25) == 3, "round marker differs");
        require(packets.back().size() == 25 && std::memcmp(packets.back().data() + 1, "T9SE", 4) == 0 &&
                word(packets.back(), 9) == frames + 2, "end frame differs");
        if (wirePath) {
            const auto output = std::unique_ptr<std::FILE, decltype(&std::fclose)>(std::fopen(wirePath, "wb"), &std::fclose);
            require(bool(output), "wire output failed");
            for (const auto& packet : packets) {
                for (const auto byte : packet) std::fprintf(output.get(), "%02x", unsigned(byte));
                std::fputc('\n', output.get());
            }
        }
    }
    const auto began = Clock::now();
    Stream::closeSpectatorStream();
    std::sort(pumpTimes.begin(), pumpTimes.end());
    std::printf("publisher packets=%u pump_samples=%zu pump_p99_ms=%.6f pump_max_ms=%.6f close_ms=%.6f\n",
                frames + 4, pumpTimes.size(), pumpTimes[(pumpTimes.size() - 1) * 99 / 100], pumpTimes.back(),
                std::chrono::duration<double, std::milli>(Clock::now() - began).count());
}

void verifyOverflow() {
    Relay relay;
    const auto peer = relay.open();
    const std::array<std::uint8_t, 50> begin{};
    Stream::publishBegin(0, begin.data(), begin.size());
    for (unsigned frame = 1; frame <= 8192; ++frame)
        Stream::publishInput(frame, 1, 2, 0, 0, 0, 0, 0, 0, nullptr, 0);
    require(Stream::spectatorStreamFailed(), "publisher overflow not reported");
    const Bytes stop{0xe8, 'S', 'T', 'O', 'P', 1};
    wait([&] { std::lock_guard lock(peer->mutex); return std::find(peer->received.begin(), peer->received.end(), stop) != peer->received.end(); }, "overflow stop not received");
    std::printf("overflow terminal_received=1\n");
}

void verifyViewer() {
    Relay relay;
    const auto peer = relay.open(true);
    Bytes expected(31, 0x5a);
    std::copy(buildBytes.begin(), buildBytes.end(), expected.begin() + 12);
    peer->socket->send(reinterpret_cast<const rtc::byte*>(expected.data()), expected.size());
    Bytes received;
    wait([&] { return Stream::takeSpectatorPacket(received); }, "viewer did not receive packet");
    require(received == expected, "viewer packet changed");
    expected[12] ^= 1;
    peer->socket->send(reinterpret_cast<const rtc::byte*>(expected.data()), expected.size());
    wait([] { return Stream::spectatorStreamFailed(); }, "viewer accepted wrong build");
    std::printf("viewer exact_packet=1 wrong_build_rejected=1\n");
}
}

int main(int argc, char** argv) {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    try { verifyPublisher(argc > 1 ? argv[1] : nullptr); verifyOverflow(); verifyViewer(); }
    catch (const std::exception& error) { Stream::closeSpectatorStream(); std::fprintf(stderr, "%s\n", error.what()); return 1; }
}
