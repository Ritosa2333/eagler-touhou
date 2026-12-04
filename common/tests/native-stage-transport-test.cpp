#include <eagler/netplay/NativeStagePeerTransport.hpp>
#include <rtc/websocketserver.hpp>

#include <algorithm>
#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <cstring>
#include <mutex>
#include <stdexcept>
#include <thread>
#include <variant>

namespace {
using Clock = std::chrono::steady_clock;
using Bytes = std::vector<std::uint8_t>;
using namespace std::chrono_literals;
const char* tlsCertificate = nullptr;
const char* tlsKey = nullptr;

rtc::WebSocketServer::Configuration serverConfiguration() {
    rtc::WebSocketServer::Configuration config;
    config.port = 0;
    config.bindAddress = "127.0.0.1";
    if (tlsCertificate) {
        config.enableTls = true;
        config.certificatePemFile = tlsCertificate;
        config.keyPemFile = tlsKey;
    }
    return config;
}

std::string serverUrl(std::uint16_t port) {
    return std::string(tlsCertificate ? "wss://localhost:" : "ws://127.0.0.1:") + std::to_string(port);
}

void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

struct Stream {
    std::shared_ptr<rtc::WebSocket> socket;
    std::mutex mutex;
    std::condition_variable changed;
    std::vector<rtc::message_variant> messages;
    bool closed = false;
};

struct Collector {
    std::mutex mutex;
    std::vector<std::shared_ptr<Stream>> streams;
};

std::uint32_t word(const rtc::binary& bytes, std::size_t offset) {
    std::uint32_t value = 0;
    for (unsigned i = 0; i != 4; ++i)
        value |= std::uint32_t(std::to_integer<unsigned>(bytes[offset + i])) << (8 * i);
    return value;
}

template<class Predicate> void wait(Predicate predicate, const char* message) {
    const auto deadline = Clock::now() + 5s;
    while (!predicate()) {
        require(Clock::now() < deadline, message);
        std::this_thread::sleep_for(1ms);
    }
}

void verifyTlsRejection() {
    auto collector = std::make_shared<Collector>();
    rtc::WebSocketServer server(serverConfiguration());
    server.onClient([collector](std::shared_ptr<rtc::WebSocket> socket) {
        auto stream = std::make_shared<Stream>();
        stream->socket = std::move(socket);
        std::lock_guard lock(collector->mutex);
        collector->streams.push_back(std::move(stream));
    });
    Netplay::NativeRoomSocket socket(serverUrl(server.port()));
    wait([&] { return socket.IsOpen() || socket.IsClosed(); }, "TLS certificate rejection timed out");
    require(socket.IsClosed() && !socket.IsOpen(), "untrusted TLS connection was accepted");
    std::puts("TLS certificate rejected");
}

void verifyUnreadClose() {
    auto collector = std::make_shared<Collector>();
    rtc::WebSocketServer server(serverConfiguration());
    server.onClient([collector](std::shared_ptr<rtc::WebSocket> socket) {
        const auto reference = std::weak_ptr<rtc::WebSocket>(socket);
        socket->onOpen([reference] {
            if (const auto target = reference.lock()) {
                const rtc::binary packet(64, rtc::byte{1});
                for (unsigned i = 0; i != 4096; ++i) target->send(packet);
            }
        });
        auto stream = std::make_shared<Stream>();
        stream->socket = std::move(socket);
        std::lock_guard lock(collector->mutex);
        collector->streams.push_back(std::move(stream));
    });
    const auto url = serverUrl(server.port());
    auto socket = std::make_unique<Netplay::NativeRoomSocket>(url);
    // The current SDK polling queue holds 1024 messages. Leave it unread.
    wait([&] { return socket->AvailableAmount() >= 1024 * 64; }, "unread queue did not fill");
    const auto began = Clock::now();
    socket.reset();
    require(Clock::now() - began < 2s, "unread socket close took too long");
    std::printf("unread close_ms=%.3f\n", std::chrono::duration<double, std::milli>(Clock::now() - began).count());
    server.stop();
}

void verify(bool releasePresence, bool graceful = true) {
    auto collector = std::make_shared<Collector>();
    rtc::WebSocketServer server(serverConfiguration());
    server.onClient([weak = std::weak_ptr<Collector>(collector)](std::shared_ptr<rtc::WebSocket> socket) {
        const auto owner = weak.lock();
        if (!owner) return;
        auto stream = std::make_shared<Stream>();
        stream->socket = std::move(socket);
        const auto reference = std::weak_ptr<Stream>(stream);
        stream->socket->onMessage([reference](rtc::message_variant message) {
            if (const auto target = reference.lock()) {
                { std::lock_guard lock(target->mutex); target->messages.push_back(std::move(message)); }
                target->changed.notify_all();
            }
        });
        stream->socket->onClosed([reference] {
            if (const auto target = reference.lock()) {
                { std::lock_guard lock(target->mutex); target->closed = true; }
                target->changed.notify_all();
            }
        });
        std::lock_guard lock(owner->mutex);
        owner->streams.push_back(std::move(stream));
    });

    Netplay::NativeStagePeerTransport publisher("native-stage-test");
    const auto url = serverUrl(server.port()) + "/?case=tail";
    require(publisher.Connect(url.c_str(), 0, 2, true), "publisher rejected connection");
    wait([&] { publisher.Pump(); return publisher.SpectatorState() == 1; }, "stage socket did not open");
    std::shared_ptr<Stream> stream;
    wait([&] {
        std::lock_guard lock(collector->mutex);
        for (const auto& candidate : collector->streams) {
            if (!candidate->socket->isOpen()) continue;
            const auto path = candidate->socket->path();
            if (path && path->find("signal=1") == std::string::npos) { stream = candidate; break; }
        }
        return bool(stream);
    }, "collector did not accept stage socket");

    constexpr std::uint64_t session = 0x8877665544332211ull;
    constexpr unsigned frameCount = 32;
    publisher.BeginSpectatorSession(session, 1234);
    std::vector<Bytes> frames;
    for (unsigned frame = 0; frame != frameCount; ++frame) {
        Bytes bytes(1024);
        for (unsigned n = 0; n != bytes.size(); ++n) bytes[n] = std::uint8_t(frame + n);
        require(publisher.SendSpectator(bytes.data(), bytes.size()), "bounded stage frame was rejected");
        frames.push_back(std::move(bytes));
    }
    Bytes replay(2 * 1024 * 1024 + 17);
    for (std::size_t n = 0; n != replay.size(); ++n) replay[n] = std::uint8_t(n * 31);
    publisher.StopSpectators(graceful);
    publisher.ShareSpectatorReplay(replay.data(), replay.size(), true);
    require(publisher.HasPendingSpectatorReplay(), "final replay should still be pending");
    const auto began = Clock::now();
    if (releasePresence) publisher.ReleaseRelayPresence();
    else publisher.Close();
    const auto closeMs = std::chrono::duration<double, std::milli>(Clock::now() - began).count();
    require(closeMs < 15000, "stage close exceeded the existing deadline");

    std::unique_lock lock(stream->mutex);
    require(stream->changed.wait_for(lock, 5s, [&] { return stream->closed; }), "stage socket did not close");
    if (!graceful) {
        for (const auto& message : stream->messages)
            if (const auto* packet = std::get_if<rtc::binary>(&message))
                require(packet->empty() || (*packet)[0] != rtc::byte{0xe9}, "cancellation flushed the pending replay");
        std::printf("cancel close_ms=%.3f\n", closeMs);
        lock.unlock();
        publisher.Close();
        server.stop();
        return;
    }
    const std::size_t expectedMessages = 1 + frameCount + 1 + (replay.size() + 32767) / 32768;
    stream->changed.wait_for(lock, 1s, [&] { return stream->messages.size() >= expectedMessages; });
    if (stream->messages.size() != expectedMessages)
        std::fprintf(stderr, "expected %zu messages, received %zu\n", expectedMessages, stream->messages.size());
    require(stream->messages.size() == expectedMessages, "closing discarded the final publication");
    const auto* sessionMessage = std::get_if<std::string>(&stream->messages[0]);
    require(sessionMessage && sessionMessage->find("\"type\":\"spectator-session\"") != std::string::npos,
            "session identity must precede stage frames");
    for (unsigned frame = 0; frame != frameCount; ++frame) {
        const auto* packet = std::get_if<rtc::binary>(&stream->messages[frame + 1]);
        require(packet && packet->size() == frames[frame].size() + 1 && (*packet)[0] == rtc::byte{0xe8},
                "invalid stage frame envelope");
        require(std::equal(frames[frame].begin(), frames[frame].end(), packet->begin() + 1,
                           [](auto a, auto b) { return a == std::to_integer<unsigned>(b); }),
                "stage frames changed or arrived out of order");
    }
    const rtc::binary stop{rtc::byte{0xe8}, rtc::byte{'S'}, rtc::byte{'T'}, rtc::byte{'O'}, rtc::byte{'P'}, rtc::byte{1}};
    require(std::get<rtc::binary>(stream->messages[frameCount + 1]) == stop, "missing stage end packet");
    Bytes restored;
    for (std::size_t n = frameCount + 2; n != stream->messages.size(); ++n) {
        const auto& packet = std::get<rtc::binary>(stream->messages[n]);
        require(packet.size() > 20 && packet[0] == rtc::byte{0xe9} && packet[1] == rtc::byte{1} &&
                packet[2] == rtc::byte{1} && packet[3] == rtc::byte{0}, "invalid replay envelope");
        require(word(packet, 4) == std::uint32_t(session) && word(packet, 8) == std::uint32_t(session >> 32) &&
                word(packet, 12) == replay.size() && word(packet, 16) == restored.size(), "invalid replay order or identity");
        for (std::size_t i = 20; i != packet.size(); ++i) restored.push_back(std::to_integer<std::uint8_t>(packet[i]));
    }
    require(restored == replay, "final replay bytes differ");
    std::printf("%s frames=%u replay_bytes=%zu close_ms=%.3f\n", releasePresence ? "release" : "close", frameCount, restored.size(), closeMs);
    lock.unlock();
    publisher.Close();
    server.stop();
}
}

int main(int argc, char** argv) {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    try {
        if (argc != 1) {
            require(argc == 4 && (!std::strcmp(argv[1], "--tls") || !std::strcmp(argv[1], "--tls-reject")),
                    "expected --tls or --tls-reject followed by certificate and key");
            tlsCertificate = argv[2];
            tlsKey = argv[3];
            if (!std::strcmp(argv[1], "--tls-reject")) { verifyTlsRejection(); return 0; }
        }
        verify(false); verify(true); verify(false, false); verifyUnreadClose();
    }
    catch (const std::exception& error) { std::fprintf(stderr, "%s\n", error.what()); return 1; }
}
