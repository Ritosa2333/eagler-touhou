#include <eagler/netplay/NativeLobby.hpp>
#include <rtc/websocketserver.hpp>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <thread>
#include <vector>

using namespace std::chrono_literals;

struct Collector {
    std::mutex mutex;
    std::vector<std::shared_ptr<rtc::WebSocket>> clients;
    std::atomic<unsigned> sent{0};
};

int main() {
    try {
        auto collector = std::make_shared<Collector>();
        rtc::WebSocketServer::Configuration config;
        config.port = 0;
        config.bindAddress = "127.0.0.1";
        rtc::WebSocketServer server(config);
        server.onClient([collector](std::shared_ptr<rtc::WebSocket> socket) {
            const auto reference = std::weak_ptr<rtc::WebSocket>(socket);
            socket->onOpen([owner = std::weak_ptr<Collector>(collector), reference] {
                const auto state = owner.lock();
                if (const auto target = reference.lock(); state && target) {
                    const rtc::binary packet(512, rtc::byte{1});
                    for (unsigned i = 0; i != 16384; ++i) target->send(packet);
                    ++state->sent;
                }
            });
            std::lock_guard lock(collector->mutex);
            collector->clients.push_back(std::move(socket));
        });
        const auto url = "ws://127.0.0.1:" + std::to_string(server.port());
        for (unsigned cycle = 0; cycle != 3; ++cycle) {
            auto lobby = std::make_unique<Netplay::NativeLobby>(Netplay::NativeLobby::Config{
                url, "th09mp", "native_lobby_test", "native_lobby_member", 2, "", ""});
            const auto deadline = std::chrono::steady_clock::now() + 5s;
            while (collector->sent <= cycle) {
                if (std::chrono::steady_clock::now() >= deadline) throw std::runtime_error("lobby burst was not sent");
                std::this_thread::sleep_for(1ms);
            }
            // The lobby polls 32 messages per 15 ms. Stop while unread arrivals
            // still exceed the SDK's 1024-message queue, then join its worker.
            std::this_thread::sleep_for(150ms);
            const auto began = std::chrono::steady_clock::now();
            lobby.reset();
            const auto elapsed = std::chrono::steady_clock::now() - began;
            if (elapsed >= 2s) throw std::runtime_error("lobby shutdown exceeded its bound");
            std::printf("lobby cycle=%u close_ms=%.3f\n", cycle,
                std::chrono::duration<double, std::milli>(elapsed).count());
        }
        server.stop();
    } catch (const std::exception& error) {
        std::fprintf(stderr, "%s\n", error.what());
        return 1;
    }
}
