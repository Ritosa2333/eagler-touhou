#include <eagler/netplay/NativeRoomTransport.hpp>
#include <nlohmann/json.hpp>
#include <rtc/websocketserver.hpp>

#include <array>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <mutex>
#include <stdexcept>
#include <thread>

using namespace std::chrono_literals;

namespace {
struct Endpoints {
    std::mutex mutex;
    std::vector<std::shared_ptr<rtc::WebSocket>> sockets;
    std::atomic_uint pending{0};
    std::atomic_bool wrongCapabilities{false};
};

template<class Test>
void wait(Test ready, const char *reason) {
    const auto deadline = std::chrono::steady_clock::now() + 5s;
    while (!ready()) {
        if (std::chrono::steady_clock::now() >= deadline) throw std::runtime_error(reason);
        std::this_thread::sleep_for(5ms);
    }
}

#if EXPECT_WEBRTC
enum class Notice { Delayed, Missing, Error };

// A three-player mesh has no pair-only replacement route. Deliver the
// departure to one survivor before SCTP closes and to the other afterwards.
void departure(Notice notice) {
    using Json = nlohmann::json;
    rtc::WebSocketServer::Configuration config;
    config.port = 0;
    config.bindAddress = "127.0.0.1";
    rtc::WebSocketServer server(config);
    auto endpoints = std::make_shared<Endpoints>();
    server.onClient([endpoints](std::shared_ptr<rtc::WebSocket> socket) {
        std::lock_guard lock(endpoints->mutex);
        endpoints->sockets.push_back(std::move(socket));
    });
    std::array<Netplay::NativeRoomTransport,3> rooms;
    std::array<std::shared_ptr<rtc::WebSocket>,3> sockets;
    std::array<bool,3> ready{};
    for (int seat : {0,1,2}) {
        const auto url = "ws://127.0.0.1:" + std::to_string(server.port()) + "/" + std::to_string(seat) + "?signal=1";
        rooms[seat].Connect(url, "exit-order", seat, 3, false, {}, {});
    }
    wait([&] {
        std::lock_guard lock(endpoints->mutex);
        for (auto &socket : endpoints->sockets)
            if (socket->isOpen()) sockets.at(socket->path().value().at(1)-'0') = socket;
        return sockets[0] && sockets[1] && sockets[2];
    },"RTC signaling did not open");
    const auto send = [&](int seat, const Json &row) { sockets[seat]->send(row.dump()); };
    for (int seat : {0,1,2})
        send(seat, {{"type","peers"},{"peers",{(seat+1)%3,(seat+2)%3}}});
    wait([&] {
        for (int seat : {0,1,2}) {
            while (auto raw = sockets[seat]->receive()) {
                auto row = Json::parse(std::get<std::string>(*raw));
                if (row.at("type") == "rtc-ready") ready[seat] = true;
                if (row.at("type") == "signal") {
                    row["from"] = seat;
                    send(row.at("to").get<int>(),row);
                }
            }
        }
        return ready[0] && ready[1] && ready[2];
    },"RTC data channels did not open");
    for (int seat : {0,1,2}) send(seat, {{"type","route"},{"mode","rtc"}});
    wait([&] {
        for (auto &room : rooms) room.Pump();
        return rooms[0].IsOpen() && rooms[1].IsOpen() && rooms[2].IsOpen();
    },"RTC route did not start");

    const Json left{{"type","peer-disconnected"},{"from",1}};
    send(2,left);
    wait([&] { rooms[2].Pump(); return rooms[2].PeerDisconnected(); }, "early notice lost");
    rooms[1].Shutdown();
    auto &survivor = rooms[0];
    wait([&] { survivor.Pump(); return survivor.Disconnected() || survivor.Recovering(); }, "channel still open");
    if (survivor.Failed() || survivor.Disconnected() || survivor.PeerDisconnected())
        throw std::runtime_error("RTC close was classified before relay notice");
    if (notice == Notice::Delayed) send(0,left);
    if (notice == Notice::Error) send(0,{{"type","route-error"},{"error","signaling failed"}});
    wait([&] { survivor.Pump(); return survivor.Disconnected(); }, "unbounded RTC departure wait");
    if (survivor.PeerDisconnected() != (notice == Notice::Delayed) || survivor.Recovering() ||
        !survivor.Failed() || (notice == Notice::Error && survivor.LastError() != "signaling failed"))
        throw std::runtime_error("RTC close misclassified");
}
#endif
}

int main() try {
    rtc::WebSocketServer::Configuration config;
    config.port = 0;
    config.bindAddress = "127.0.0.1";
    auto endpoints = std::make_shared<Endpoints>();
    rtc::WebSocketServer server(config);
    server.onClient([endpoints](std::shared_ptr<rtc::WebSocket> socket) {
        socket->onOpen([weak = std::weak_ptr<rtc::WebSocket>(socket), owner = std::weak_ptr<Endpoints>(endpoints)] {
            const auto socket = weak.lock();
            auto state = owner.lock();
            if (!socket || !state) return;
            const auto path = socket->path().value_or("");
            if (path.find("nativeUdp=1") == std::string::npos ||
                (path.find("rtcStartup=1") != std::string::npos) != bool(EXPECT_WEBRTC))
                state->wrongCapabilities = true;
            if (path.find("/pending") == 0) ++state->pending;
            else if (path.find("/drop") == 0) socket->close();
            else if (path.find("/left") == 0) socket->send(std::string{R"({"type":"peer-disconnected"})"});
            else socket->send(std::string{R"({"type":"route-error","error":"replacement rejected"})"});
        });
        std::lock_guard lock(endpoints->mutex);
        endpoints->sockets.push_back(std::move(socket));
    });

    const auto origin = "ws://127.0.0.1:" + std::to_string(server.port());
    Netplay::NativeRoomTransport room;
    const auto start = [&](const char *path) {
        room.Connect(origin + path + "?signal=1","mock-room",0,2,false,"auto",{true,false});
    };
    const auto failed = [&] { room.Pump(); return room.Failed(); };
    start("/pending");
    wait([&] { return endpoints->pending == 1; },"first worker did not connect");
    start("/replace");
    wait(failed,"replacement was lost");
    if (room.LastError() != "replacement rejected" || room.IsOpen() || room.PeerDisconnected())
        throw std::runtime_error("obsolete attempt was adopted");
    start("/left");
    wait(failed,"peer departure was lost");
    if (!room.PeerDisconnected()) throw std::runtime_error("peer departure misclassified");
    start("/drop");
    wait(failed,"closed signaling was not reported");
    if (room.PeerDisconnected()) throw std::runtime_error("signaling failure classified as peer departure");
    for (int i=0; i<32; ++i) {
        start("/replace");
        room.Close();
        room.Pump();
        if (room.Failed() || room.IsOpen()) throw std::runtime_error("cancelled result resurfaced");
    }
    const auto count = endpoints->pending.load();
    start("/pending");
    wait([&] { return endpoints->pending > count; },"worker did not recover");
    const auto began = std::chrono::steady_clock::now();
    room.Shutdown();
    room.Shutdown();
    if (std::chrono::steady_clock::now()-began >= 2s) throw std::runtime_error("blocked shutdown");
    if (endpoints->wrongCapabilities) throw std::runtime_error("bad protocol advertisement");
    server.stop();
#if EXPECT_WEBRTC
    departure(Notice::Delayed);
    departure(Notice::Missing);
    departure(Notice::Error);
    departure(Notice::Delayed);
#endif
} catch (const std::exception &error) {
    std::fprintf(stderr,"%s\n",error.what());
    return 1;
}
