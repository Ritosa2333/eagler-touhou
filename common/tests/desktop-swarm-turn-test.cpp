#include "../platform/native/netplay/DesktopSwarmTurn.hpp"
#include <eagler/netplay/NativeRoomTransport.hpp>
#include <nlohmann/json.hpp>
#include <rtc/websocketserver.hpp>
#include <SDL3/SDL_init.h>
#include <chrono>
#include <filesystem>
#include <iostream>
#include <mutex>
#include <stdexcept>
#include <thread>

namespace
{
using Clock = std::chrono::steady_clock;
std::string utf8(const std::filesystem::path &path)
{
    const auto bytes = path.u8string();
    return {bytes.begin(), bytes.end()};
}
void require(bool value, const char *message)
{
    if (!value) throw std::runtime_error(message);
}
void closed(const std::string &marker)
{
    const auto deadline = Clock::now() + std::chrono::seconds(2);
    while (!std::filesystem::exists(std::filesystem::u8path(marker + ".closed")) && Clock::now() < deadline)
        std::this_thread::sleep_for(std::chrono::milliseconds(10));
    require(std::filesystem::exists(std::filesystem::u8path(marker + ".closed")), "helper did not exit after stdin closed");
}
}

int main(int argc, char **argv)
{
    try {
        if (argc == 2 && std::string(argv[1]) == "--missing-helper") {
            const auto start = Clock::now();
            Netplay::DesktopSwarmTurn helper;
            require(helper.Start({}, nullptr).empty(), "missing helper produced a TURN URL");
            require(Clock::now() - start < std::chrono::seconds(1), "missing helper blocked");
            std::cout << "missing helper rejected\n";
            return 0;
        }
        const auto root = std::filesystem::current_path() / "swarm-turn-cases";
        std::filesystem::create_directories(root);
        for (const std::string mode : {"valid", "fragmented", "invalid-port", "invalid-prefix", "overlong", "exit", "stall", "cancel"}) {
            const auto marker = utf8(root / mode);
            std::filesystem::remove(std::filesystem::u8path(marker + ".started"));
            std::filesystem::remove(std::filesystem::u8path(marker + ".closed"));
            const nlohmann::json grant = {{"mode", mode}, {"marker", marker}};
            std::atomic_bool cancelled{false};
            const auto start = Clock::now();
            std::thread cancellation;
            if (mode == "cancel") cancellation = std::thread([&] {
                std::this_thread::sleep_for(std::chrono::milliseconds(100));
                cancelled.store(true, std::memory_order_relaxed);
            });
            std::string url;
            {
                Netplay::DesktopSwarmTurn helper;
                url = helper.Start(grant, &cancelled);
                if (cancellation.joinable()) cancellation.join();
                const bool valid = mode == "valid" || mode == "fragmented";
                require(valid ? url == "turn:127.0.0.1:34951?transport=udp" : url.empty(), "unexpected readiness result");
                if (valid) require(!std::filesystem::exists(std::filesystem::u8path(marker + ".closed")), "helper was released before the room");
            }
            const auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - start).count();
            require(elapsed < (mode == "stall" ? 3000 : 1500), "helper cancellation or exit blocked");
            if (mode == "stall") require(elapsed >= 1900, "helper timeout ended early");
            closed(marker);
            std::cout << mode << " " << elapsed << " ms\n";
        }
        const auto marker = utf8(root / "pre-cancel");
        std::filesystem::remove(std::filesystem::u8path(marker + ".started"));
        std::atomic_bool cancelled{true};
        Netplay::DesktopSwarmTurn helper;
        require(helper.Start({{"mode", "valid"}, {"marker", marker}}, &cancelled).empty(), "pre-cancelled helper started");
        require(!std::filesystem::exists(std::filesystem::u8path(marker + ".started")), "pre-cancellation launched a process");
        require(helper.Start({{"oversize", std::string(2048, 'x')}}, nullptr).empty(), "oversized grant accepted");
        std::cout << "pre-cancel and oversized grant rejected\n";

        const auto shutdownMarker = utf8(root / "room-shutdown");
        std::filesystem::remove(std::filesystem::u8path(shutdownMarker + ".started"));
        std::filesystem::remove(std::filesystem::u8path(shutdownMarker + ".closed"));
        struct Client { std::mutex mutex; std::shared_ptr<rtc::WebSocket> socket; };
        const auto client = std::make_shared<Client>();
        rtc::WebSocketServer::Configuration config;
        config.port = 0;
        config.bindAddress = "127.0.0.1";
        rtc::WebSocketServer server(config);
        server.onClient([client](std::shared_ptr<rtc::WebSocket> socket) {
            std::lock_guard lock(client->mutex);
            client->socket = std::move(socket);
        });
        Netplay::NativeRoomTransport room;
        room.Connect("ws://127.0.0.1:" + std::to_string(server.port()), "swarm-shutdown-test", 0, 2);
        bool sent = false;
        const auto deadline = Clock::now() + std::chrono::seconds(5);
        while (!std::filesystem::exists(std::filesystem::u8path(shutdownMarker + ".started"))) {
            require(Clock::now() < deadline, "room did not launch its helper");
            {
                std::lock_guard lock(client->mutex);
                if (!sent && client->socket && client->socket->isOpen()) {
                    client->socket->send(nlohmann::json{{"type", "peers"}, {"peers", nlohmann::json::array()},
                        {"swarmGrant", {{"mode", "valid"}, {"marker", shutdownMarker},
                            {"username", "test"}, {"credential", "test"}}}}.dump());
                    sent = true;
                }
            }
            std::this_thread::sleep_for(std::chrono::milliseconds(5));
        }
        const auto shutdownStart = Clock::now();
        room.Shutdown();
        require(Clock::now() - shutdownStart < std::chrono::milliseconds(1500), "room shutdown blocked");
        closed(shutdownMarker);
        SDL_Quit();
        room.Shutdown();
        std::cout << "room helper released before SDL shutdown\n";
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
