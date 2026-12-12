#include <eagler/netplay/NativeRoomTransport.hpp>
#include <rtc/websocketserver.hpp>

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
} catch (const std::exception &error) {
    std::fprintf(stderr,"%s\n",error.what());
    return 1;
}
