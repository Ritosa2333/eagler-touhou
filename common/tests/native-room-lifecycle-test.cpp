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
enum class Notice { Delayed, Missing, Error, Retry, Reconnect, Legacy, Resume };

// A mesh receives notices on both sides of the SCTP close. A pair can
// also leave while a replacement is pending after unsuccessful attempts.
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
    const int count = notice == Notice::Retry || notice == Notice::Legacy ? 2 : 3;
    const bool resume = notice == Notice::Resume;
    const bool interactive = count == 2 || notice == Notice::Reconnect || resume;
    const auto capabilities = interactive
        ? Netplay::RoomCapabilities::InteractiveRtc() : Netplay::RoomCapabilities{};
    for (int seat = 0; seat < count; ++seat) {
        const auto url = "ws://127.0.0.1:" + std::to_string(server.port()) + "/" + std::to_string(seat) + "?signal=1";
        rooms[seat].Connect(url, "exit-order", seat, count, false, {}, capabilities);
    }
    wait([&] {
        std::lock_guard lock(endpoints->mutex);
        for (auto &socket : endpoints->sockets)
            if (socket->isOpen()) sockets.at(socket->path().value().at(1)-'0') = socket;
        return sockets[0] && sockets[1] && (count == 2 || sockets[2]);
    },"RTC signaling did not open");
    const auto send = [&](int seat, const Json &row) { sockets[seat]->send(row.dump()); };
    for (int seat = 0; seat < count; ++seat) {
        const bool mesh = sockets[seat]->path().value().find("rtcWaitReconnect=1") != std::string::npos;
        if (mesh != (interactive && count == 3)) throw std::runtime_error("unexpected mesh signaling URL");
        Json peers = Json::array({(seat+1)%count});
        if (count == 3) peers.push_back((seat+2)%count);
        send(seat, {{"type","peers"},{"peers",peers},{"rtcReplace",interactive}});
    }
    const auto exchange = [&](unsigned generation) {
        std::array<bool,3> ready{};
        wait([&] {
            for (int seat = 0; seat < count; ++seat) {
                auto &room = rooms[seat];
                room.Pump();
                if (room.Failed()) throw std::runtime_error(room.LastError());
                while (auto raw = sockets[seat]->receive()) {
                    auto row = Json::parse(std::get<std::string>(*raw));
                    if (row.value("generation",0u) != generation) continue;
                    if (row.at("type") == "rtc-ready") {
                        if (!generation && row.value("rtcWait",false) != interactive)
                            throw std::runtime_error("unexpected RTC wait advertisement");
                        if (!generation && row.value("rtcWaitReconnect",false) != (interactive && count == 3))
                            throw std::runtime_error("unexpected mesh recovery advertisement");
                        ready[seat] = true;
                    }
                    if (row.at("type") == "signal") {
                        row["from"] = seat;
                        send(row.at("to").get<int>(),row);
                    }
                }
            }
            return ready[0] && ready[1] && (count == 2 || ready[2]);
        },"RTC data channels did not open");
        for (int seat = 0; seat < count; ++seat) {
            if (generation) send(seat, {{"type","rtc-replaced"},{"generation",generation}});
            else send(seat, {{"type","route"},{"mode","rtc"}});
        }
        wait([&] {
            for (int seat = 0; seat < count; ++seat) rooms[seat].Pump();
            return rooms[0].IsOpen() && rooms[1].IsOpen() && (count == 2 || rooms[2].IsOpen());
        },"RTC route did not start");
    };
    exchange(0);
    const Json left{{"type","peer-disconnected"},{"from",1}};
    if (notice == Notice::Reconnect || notice == Notice::Legacy || resume) {
        const bool recover = notice != Notice::Legacy;
        Json replacing{{"type","rtc-replacing"},{"generation",1},{"rtcWait",recover}};
        if (resume) replacing["rtcWaitReconnect"] = true;
        for (int seat = 0; seat < count; ++seat) send(seat,replacing);
        wait([&] {
            for (int seat = 0; seat < count; ++seat) {
                rooms[seat].Pump();
                if (!rooms[seat].Recovering()) return false;
            }
            return true;
        }, "no replacement before signaling loss");
        for (int seat = 0; seat < count; ++seat) sockets[seat]->close();
        if (recover) {
            const auto previous = sockets;
            wait([&] {
                for (auto &room : rooms) room.Pump();
                std::lock_guard lock(endpoints->mutex);
                for (auto &socket : endpoints->sockets) {
                    if (!socket->isOpen()) continue;
                    const auto seat = socket->path().value().at(1)-'0';
                    if (socket != previous.at(seat)) sockets.at(seat) = socket;
                }
                return sockets[0]!=previous[0] && sockets[1]!=previous[1] && sockets[2]!=previous[2];
            }, "no attempt to recover the missed departure");
            if (resume) {
                // The restored socket may replay the frozen generation. A
                // stale ready barrier cannot reopen it, even after a second.
                for (int seat = 0; seat < count; ++seat) {
                    send(seat,replacing);
                    send(seat,{{"type","rtc-replaced"},{"generation",1}});
                }
                const auto until = std::chrono::steady_clock::now() + 1200ms;
                wait([&] {
                    for (auto &room : rooms) {
                        room.Pump();
                        if (!room.Recovering()) throw std::runtime_error("left incomplete mesh");
                    }
                    return std::chrono::steady_clock::now() >= until;
                }, "mesh wait did not run");
                replacing["generation"] = 2;
                for (int seat = 0; seat < count; ++seat) {
                    send(seat,replacing);
                    send(seat,{{"type","rtc-replace"},{"generation",2},{"rtcWait",true}});
                }
                exchange(2);
                send(0,{{"type","route-error"},{"error","Room session unavailable"}});
                wait([&] { rooms[0].Pump(); return rooms[0].Failed(); }, "missed membership loss");
                if (rooms[0].PeerDisconnected()) throw std::runtime_error("membership loss became departure");
                return;
            }
            send(0,left);
            // The other two connections get silence and a rejected handoff.
            sockets[2]->close();
        }
        wait([&] {
            for (int seat = 0; seat < count; ++seat) {
                rooms[seat].Pump();
                if (!rooms[seat].Failed()) return false;
            }
            return true;
        }, "unbounded wait after losing signaling");
        for (int seat = 0; seat < count; ++seat)
            if (rooms[seat].PeerDisconnected() != (recover && seat == 0))
                throw std::runtime_error("unconfirmed departure during replacement");
        if (recover) {
            send(1,left);
            rooms[1].Pump();
            if (rooms[1].PeerDisconnected()) throw std::runtime_error("late departure changed a closed run");
        }
        std::lock_guard lock(endpoints->mutex);
        if (endpoints->sockets.size() != std::size_t(count * (recover ? 2 : 1)))
            throw std::runtime_error("unexpected reconnect count");
        return;
    }
    if (notice == Notice::Retry) {
        // A local setup failure or unusable SDP leaves both players waiting
        // for the next generation, with one failure report from each seat.
        for (unsigned generation : {1u,2u,3u,4u}) {
            for (int seat : {0,1}) {
                send(seat, {{"type","rtc-replacing"},{"generation",generation},{"rtcWait",true}});
                if (generation == 4) continue;
                send(seat, {{"type","rtc-replace"},{"generation",generation},{"rtcWait",true},
                    {"iceServers",generation == 1 ? Json::array({Json::object()}) : Json::array()}});
                if (generation == 2)
                    send(seat, {{"type","signal"},{"generation",generation},{"from",1-seat},
                        {"description",{{"type","offer"},{"sdp","v=0\r\n"}}}});
            }
            if (generation == 3) { exchange(generation); continue; }
            if (generation == 4) break;
            std::array<int,2> reports{};
            wait([&] {
                for (int seat : {0,1}) {
                    auto &room = rooms[seat];
                    room.Pump();
                    if (room.Failed() || room.Disconnected()) throw std::runtime_error("retry ended the run");
                    while (auto raw = sockets[seat]->receive()) {
                        auto row = Json::parse(std::get<std::string>(*raw));
                        if (row.at("type") != "rtc-replace-failed") continue;
                        if (row.at("generation") != generation || ++reports[seat] != 1 || !room.Recovering())
                            throw std::runtime_error("incorrect replacement failure report");
                    }
                }
                return reports[0] && reports[1];
            }, "missing replacement failure");
        }
        wait([&] { rooms[0].Pump(); return rooms[0].Recovering(); }, "no replacement wait");
        send(0,left);
        wait([&] { rooms[0].Pump(); return rooms[0].PeerDisconnected(); }, "departure lost during retry");
        return;
    }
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
    departure(Notice::Retry);
    departure(Notice::Legacy);
    departure(Notice::Reconnect);
    departure(Notice::Resume);
    departure(Notice::Delayed);
#endif
} catch (const std::exception &error) {
    std::fprintf(stderr,"%s\n",error.what());
    return 1;
}
