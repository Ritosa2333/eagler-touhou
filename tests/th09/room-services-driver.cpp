#include <eagler/netplay/NativeRoomTransport.hpp>
#include "MatchServices.hpp"
#include <nlohmann/json.hpp>
#include <rtc/websocketserver.hpp>

#include <algorithm>
#include <array>
#include <chrono>
#include <cstdio>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <iterator>
#include <mutex>
#include <stdexcept>
#include <thread>
#include <utility>
#include <vector>

namespace {
using Json = nlohmann::json;
using Clock = std::chrono::steady_clock;
unsigned submitted = 0;
bool submit(th09::desktop::MatchReplayUpload &job) noexcept
{
    if (!th09::desktop::upload_match_replay(job)) return false;
    ++submitted;
    return true;
}
struct Signals {
    std::mutex mutex;
    std::array<std::shared_ptr<rtc::WebSocket>, 2> clients;
    std::vector<std::shared_ptr<rtc::WebSocket>> incoming;
    std::vector<std::string> receipts;
    bool sentPeers = false;
};
void require(bool value, const char *message) { if (!value) throw std::runtime_error(message); }
}

int main(int argc, char **argv)
{
    try {
        require(argc == 2, "expected fixture configuration");
        std::ifstream configuration(std::filesystem::u8path(argv[1]));
        const auto config = Json::parse(configuration);
        std::ifstream input(std::filesystem::u8path(config.at("file").get<std::string>()), std::ios::binary);
        require(bool(input), "cannot read replay input");
        const std::vector<std::uint8_t> bytes((std::istreambuf_iterator<char>(input)), {});
        const auto signals = std::make_shared<Signals>();
        rtc::WebSocketServer::Configuration serverConfig;
        serverConfig.port = 0;
        serverConfig.bindAddress = "127.0.0.1";
        rtc::WebSocketServer server(serverConfig);
        server.onClient([weakSignals = std::weak_ptr<Signals>(signals)](std::shared_ptr<rtc::WebSocket> socket) {
            const auto owner = weakSignals.lock();
            if (!owner) return;
            socket->onMessage([weakSignals, weakSocket = std::weak_ptr<rtc::WebSocket>(socket)](rtc::message_variant message) {
                const auto signals = weakSignals.lock();
                const auto socket = weakSocket.lock();
                if (!signals || !socket) return;
                const auto seat = socket->path().value_or("").find("seat=1") != std::string::npos ? 1u : 0u;
                const auto text = std::get_if<std::string>(&message);
                if (!text) return;
                auto data = Json::parse(*text);
                if (data.value("type", "") == "signal") {
                    std::shared_ptr<rtc::WebSocket> target;
                    { std::lock_guard lock(signals->mutex); target = signals->clients[1 - seat]; }
                    data["from"] = seat;
                    if (target && target->isOpen()) target->send(data.dump());
                } else if (data.value("type", "") == "th09-replay-saved") {
                    std::lock_guard lock(signals->mutex);
                    signals->receipts.push_back(data.at("receipt").get<std::string>());
                }
            });
            std::lock_guard lock(owner->mutex);
            owner->incoming.push_back(std::move(socket));
        });
        std::array<Netplay::NativeRoomTransport, 2> rooms;
        std::array<std::shared_ptr<th09::desktop::MatchServices>, 2> services;
        for (unsigned seat = 0; seat < rooms.size(); ++seat) {
            services[seat] = std::make_shared<th09::desktop::MatchServices>(
                config.at("origin").get<std::string>(), config.value("uploader", true) ? submit : nullptr);
            rooms[seat].Connect("ws://127.0.0.1:" + std::to_string(server.port()) + "/?seat=" + std::to_string(seat),
                "replay-upload-test", std::uint8_t(seat), 2, false, {}, {}, services[seat]);
        }
        const auto pump = [&] { for (auto &room : rooms) room.Pump(); };
        const auto start = Clock::now();
        while (!rooms[0].IsOpen() || !rooms[1].IsOpen()) {
            require(Clock::now() - start < std::chrono::seconds(12), "local room did not open");
            {
                std::lock_guard lock(signals->mutex);
                for (const auto &socket : signals->incoming) if (socket->isOpen()) {
                    const auto seat = socket->path().value_or("").find("seat=1") != std::string::npos ? 1u : 0u;
                    signals->clients[seat] = socket;
                }
                if (!signals->sentPeers && signals->clients[0] && signals->clients[1] &&
                    signals->clients[0]->isOpen() && signals->clients[1]->isOpen()) {
                    for (unsigned seat = 0; seat < 2; ++seat)
                        signals->clients[seat]->send(Json{{"type", "peers"}, {"peers", Json::array({1 - seat})},
                            {"route", "rtc"}, {"th09ReplayUpload", config.value("enabled", true)}}.dump());
                    signals->sentPeers = true;
                }
            }
            pump();
            for (auto &room : rooms) require(!room.Failed(), room.LastError().c_str());
            std::this_thread::sleep_for(std::chrono::milliseconds(2));
        }
        const auto enabled = services[0]->MatchReplayEnabled();
        const auto count = config.value("uploads", 1u);
        const bool closeEarly = config.value("closeEarly", false);
        std::uint64_t maximumPumpUs = 0;
        for (unsigned number = 1; number <= count; ++number) {
            const auto publish = [&] { services[0]->PublishMatchReplay(number, bytes); };
            if (config.value("fileFirst", false)) publish();
            const auto now = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();
            {
                std::lock_guard lock(signals->mutex);
                signals->clients[0]->send(Json{{"type", "th09-replay-upload"}, {"start", number},
                    {"token", config.value("token", "local_test_token")},
                    {"expiresAt", std::uint64_t(now + config.value("expiresMs", 2500))},
                    {"notify", config.value("notify", true)}}.dump());
            }
            if (count > 1 || closeEarly) {
                if (!config.value("fileFirst", false)) publish();
                const auto deadline = Clock::now() + std::chrono::seconds(2);
                while (submitted < number && Clock::now() < deadline) {
                    pump();
                    std::this_thread::sleep_for(std::chrono::milliseconds(2));
                }
                require(submitted == number, "upload submission did not reach the uploader");
                continue;
            }
            const auto until = Clock::now() + std::chrono::milliseconds(40);
            while (Clock::now() < until) { pump(); std::this_thread::sleep_for(std::chrono::milliseconds(2)); }
            if (!config.value("fileFirst", false)) publish();
            if (config.value("duplicate", false)) publish();
        }
        if (closeEarly) {
            std::weak_ptr<th09::desktop::MatchServices> prior = services[0];
            rooms[0].Shutdown();
            services[0].reset();
            require(prior.expired(), "closed service is still retained");
        }
        if (count > 1 || closeEarly) std::cout << "submissions-complete" << std::endl;
        const auto end = Clock::now() + std::chrono::milliseconds(config.value("waitMs", 1000));
        while (Clock::now() < end) {
            const auto before = Clock::now();
            pump();
            maximumPumpUs = (std::max)(maximumPumpUs, std::uint64_t(std::chrono::duration_cast<std::chrono::microseconds>(Clock::now() - before).count()));
            std::this_thread::sleep_for(std::chrono::milliseconds(2));
        }
        Json receipts;
        { std::lock_guard lock(signals->mutex); receipts = signals->receipts; }
        for (auto &room : rooms) room.Shutdown();
        std::cout << Json{{"enabled", enabled}, {"receipts", receipts}, {"maximumPumpUs", maximumPumpUs},
            {"closeEarly", closeEarly}, {"inputBytes", bytes.size()}}.dump() << '\n';
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
