// Real room sockets, ENet, N4 and a loopback Swarm forwarder. The signaling
// fixture controls which seat sees the commit and can issue a stale run.
#include <eagler/netplay/NativeRoomTransport.hpp>
#include <enet/enet.h>
#include <nlohmann/json.hpp>
#include <rtc/websocketserver.hpp>

#include <algorithm>
#include <array>
#include <chrono>
#include <cstdio>
#include <mutex>
#include <stdexcept>
#include <thread>

namespace {
using namespace std::chrono_literals;
using Room = Netplay::NativeRoomTransport;
using Json = nlohmann::json;
using Bytes = std::vector<std::uint8_t>;

void check(bool ok, const char *reason) {
    if (!ok) throw std::runtime_error(reason);
}

struct Datagram {
    ENetSocket socket = enet_socket_create(ENET_SOCKET_TYPE_DATAGRAM);
    ENetAddress address{};
    Datagram() {
        check(socket != ENET_SOCKET_NULL && enet_address_set_host_ip(&address, "127.0.0.1") == 0 &&
              enet_socket_bind(socket, &address) == 0 && enet_socket_get_address(socket, &address) == 0 &&
              enet_socket_set_option(socket, ENET_SOCKOPT_NONBLOCK, 1) == 0, "UDP fixture bind failed");
    }
    ~Datagram() { enet_socket_destroy(socket); }
    std::string endpoint() const { return "127.0.0.1:" + std::to_string(address.port); }
    template<class Receive>
    void pump(Receive receive) {
        std::array<std::uint8_t, 2048> data{};
        ENetBuffer buffer{};
        buffer.data = data.data();
        for (int i = 0; i < 32; ++i) {
            ENetAddress from{};
            buffer.dataLength = data.size();
            const auto n = enet_socket_receive(socket, &from, &buffer, 1);
            if (n <= 0) return;
            buffer.dataLength = n;
            receive(from, buffer, data.data());
        }
    }
};

// A registered pair on one local worker. Both grants point at the same
// socket, so the peer address in the Swarm header needs no translation.
struct Forwarder {
    Datagram relay;
    ENetAddress endpoints[2]{};
    Bytes dropOnce;
    unsigned forwarded = 0;
    void pump() {
        relay.pump([&](ENetAddress from, ENetBuffer buffer, std::uint8_t *data) {
            if (buffer.dataLength == 8 && data[0] == 0x10 && data[1] == 0x27) {
                check(data[4] < 2, "wrong Swarm registration");
                endpoints[data[4]] = from;
            } else if (buffer.dataLength > 12 && data[0] == 0x12 && data[1] == 0x27) {
                const auto end = data + buffer.dataLength;
                if (!dropOnce.empty() && std::search(data + 12, end, dropOnce.begin(), dropOnce.end()) != end) {
                    dropOnce.clear();
                    return;
                }
                from = endpoints[from.port == endpoints[0].port ? 1 : 0];
                if (!from.port) return;
                ++forwarded;
            } else return;
            check(enet_socket_send(relay.socket, &from, &buffer, 1) > 0, "UDP forward failed");
        });
    }
};

struct Signals {
    std::mutex mutex;
    std::vector<std::shared_ptr<rtc::WebSocket>> incoming;
};

enum class GuestSignal { Closed, Delayed };

void verify(GuestSignal signal, Room::Route initial) {
    rtc::WebSocketServer::Configuration config;
    config.port = 0;
    config.bindAddress = "127.0.0.1";
    const auto signals = std::make_shared<Signals>();
    rtc::WebSocketServer server(config);
    server.onClient([signals](std::shared_ptr<rtc::WebSocket> socket) {
        std::lock_guard lock(signals->mutex);
        signals->incoming.push_back(std::move(socket));
    });
    Room players[2];
    std::shared_ptr<rtc::WebSocket> sockets[2];
    Datagram rendezvous;
    Forwarder first, swarm;
    for (int seat : {0, 1}) {
        const auto url = "ws://127.0.0.1:" + std::to_string(server.port()) + "/" +
                         std::to_string(seat) + "?signal=1&run=7";
        players[seat].Connect(url, "fixture", seat, 2, false, {}, {true, false});
    }
    const auto wait = [&](auto ready, const char *reason) {
        const auto deadline = std::chrono::steady_clock::now() + 6s;
        do {
            for (auto &player : players) {
                player.Pump();
                if (player.Failed()) throw std::runtime_error(std::string(reason) + ": " + player.LastError());
            }
            first.pump();
            swarm.pump();
            if (ready()) return;
            std::this_thread::sleep_for(1ms);
        } while (std::chrono::steady_clock::now() < deadline);
        throw std::runtime_error(reason);
    };
    wait([&] {
        std::lock_guard lock(signals->mutex);
        for (const auto &socket : signals->incoming) if (socket->isOpen()) {
            const auto path = socket->path().value_or("");
            check(path.find("nativeUdp=1") != std::string::npos &&
                  path.find("udpSwitch=1") != std::string::npos, "missing UDP capabilities");
            check(path.size() >= 2 && (path[1] == '0' || path[1] == '1'), "invalid seat");
            sockets[path[1] - '0'] = socket;
        }
        return sockets[0] && sockets[1];
    }, "room signaling did not open");
    const auto send = [&](int seat, Json signal) { sockets[seat]->send(signal.dump()); };
    const auto receive = [&](int seat, const char *type) {
        Json message;
        wait([&] {
            while (auto data = sockets[seat]->receive()) {
                message = Json::parse(std::get<std::string>(*data));
                if (message.at("type") == type) return true;
                check(message.at("type") != "udp-switch-ready", "wrong-run candidate declared ready");
                check(message.at("type") != "udp-switch-failed", "valid candidate unexpectedly failed");
            }
            return false;
        }, type);
        return message;
    };
    const bool fromSwarm = initial == Room::Route::Swarm;
    const Json initialWorker = fromSwarm ? Json(1) : Json(nullptr);
    if (fromSwarm) {
        for (int seat : {0, 1}) send(seat, {{"type","native-udp-swarm"}, {"runNumber",77},
            {"roomKey","123456"}, {"address",first.relay.endpoint()}, {"peer",first.relay.endpoint()}, {"code",seat}});
    } else {
        for (int seat : {0, 1}) send(seat, {{"type","native-udp-start"}, {"runNumber", 77},
            {"roomKey","123456"}, {"rendezvous", rendezvous.endpoint()}, {"registration",std::to_string(seat)}});
        unsigned ports[2]{};
        wait([&] {
            rendezvous.pump([&](ENetAddress from, ENetBuffer buffer, std::uint8_t *data) {
                check(buffer.dataLength == 1 && (data[0] == '0' || data[0] == '1'), "unexpected mapping");
                ports[data[0] - '0'] = from.port;
            });
            return ports[0] && ports[1];
        }, "missing direct registrations");
        for (int seat : {0, 1}) send(seat, {{"type","native-udp-peer"},
            {"endpoint", "127.0.0.1:" + std::to_string(ports[1-seat])}});
    }
    for (int seat : {0, 1})
        check(receive(seat, "native-udp-ready").at("path") == (fromSwarm ? "swarm" : "direct"),
              "wrong initial route");
    for (int seat : {0, 1}) {
        send(seat, {{"type","route"}, {"mode","native-udp"}});
        send(seat, {{"type","udp-routes"}, {"direct",true}, {"workers",{0,1}}, {"worker",initialWorker}});
    }
    wait([&] { return players[0].ManualRoutes(1) && players[1].ManualRoutes(0); }, "no route choices");
    for (int seat : {0, 1})
        check(players[seat].ManualRoutes(1-seat)->current == (fromSwarm ? 1 : Room::Routes::direct),
              "initial route list did not identify the active worker");
    const auto request = [&](unsigned id, unsigned run) {
        check(players[0].SelectRoute(1, 0), "worker zero not selectable");
        check(receive(0, "udp-switch").at("worker") == 0, "wrong worker");
        for (int seat : {0, 1}) {
            send(seat, {{"type","udp-switch-start"}, {"id",id}, {"worker",0}, {"player",0}});
            send(seat, {{"type","udp-switch-prepare"}, {"id",id}, {"roomKey","654321"},
                {"runNumber",run}, {"address",swarm.relay.endpoint()}, {"peer",swarm.relay.endpoint()}, {"code",seat}});
        }
    };
    request(1, 78);
    for (int seat : {0, 1}) {
        check(receive(seat,"udp-switch-failed").at("id") == 1, "changed run accepted");
        check(players[seat].LinkStatus(1-seat).route == initial, "lost old route on failed switch");
    }
    request(2, 77);
    for (int seat : {0, 1}) {
        check(receive(seat,"udp-switch-ready").at("id") == 2, "candidate not prepared");
        check(players[seat].LinkStatus(1-seat).revision == 0, "readiness alone switched the route");
    }
    const Bytes old{7,8,17,18,27,28}, next{9,10,20,30,40,50,60,70}, input{11,12};
    // Vary the advertised choices to observe when the guest has consumed
    // both the list and any preceding decision on that WebSocket.
    const auto guestList = [&](Json worker, Json workers) {
        send(1, {{"type","udp-routes"}, {"direct",true}, {"workers",workers}, {"worker",worker}});
        const Room::Routes *routes = nullptr;
        wait([&] {
            routes = players[1].ManualRoutes(0);
            return routes && routes->choices.size() == workers.size() + 1;
        }, "guest stopped receiving route lists");
        return routes;
    };
    send(1, {{"type","udp-switch-commit"}, {"id",1}}); // rejected offer
    const auto *pending = guestList(initialWorker, {0,1,2});
    check(pending->busy && players[1].LinkStatus(0).revision == 0,
          "stale commit switched the pending candidate");
    if (signal == GuestSignal::Delayed) {
        players[1].RefreshRoutes(0);
        receive(1, "udp-routes"); // its reply will be held ahead of the commit
    }
    if (fromSwarm) first.dropOnce = old;
    check(players[0].SendControl(old.data(), old.size()), "old control rejected");
    // The guest must recover via the old channel's ordered finish marker,
    // including when its WebSocket has stalled without reporting a close.
    send(0, {{"type","udp-switch-commit"}, {"id",2}});
    if (signal == GuestSignal::Closed) sockets[1]->close();
    wait([&] { return players[0].LinkStatus(1).revision && players[1].LinkStatus(0).revision; },
         signal == GuestSignal::Closed ? "closed signaling stranded the guest"
                                       : "delayed signaling stranded the guest");
    for (int seat : {0, 1}) {
        const auto link = players[seat].LinkStatus(1-seat);
        check(link.route == Room::Route::Swarm && link.revision == 1, "switch committed more than once");
    }
    swarm.dropOnce = next;
    check(players[0].SendRepairTo(1, next.data(), next.size()), "new repair rejected");
    Bytes packet;
    wait([&] { return players[1].Poll(&packet); }, "old control lost");
    check(packet == old && first.dropOnce.empty(), "new repair overtook old control");
    wait([&] { return players[1].Poll(&packet); }, "repair did not survive packet loss");
    check(packet == next && swarm.dropOnce.empty() && swarm.forwarded, "wrong repair after loss");
    check(players[1].SendTo(0, input.data(), input.size()), "guest input rejected");
    wait([&] { return players[0].Poll(&packet); }, "guest input lost");
    check(packet == input && !players[1].Poll(&packet), "input mismatch or duplicate repair");
    if (signal == GuestSignal::Delayed) {
        const auto *routes = players[1].ManualRoutes(0);
        check(routes && !routes->busy && routes->current == 0 && routes->result == Room::Routes::Result::Switched,
              "guest did not finish the switch with live signaling");
        const auto notice = routes->notice;
        const auto *refreshed = guestList(initialWorker, {0,1});
        check(!players[1].SelectRoute(0, 0) && refreshed->current == 0,
              "delayed route list made the active worker selectable again");
        send(1, {{"type","udp-switch-commit"}, {"id",2}});
        const auto *after = guestList(0, {0,1,2});
        check(after->notice == notice && players[1].LinkStatus(0).revision == 1,
              "late commit applied the same handoff twice");
        if (fromSwarm) {
            // The Relay permits another choice after 5.5 s. Leave the game
            // loop suspended until that offer is queued on the signaling socket.
            std::this_thread::sleep_for(5500ms);
            send(1, {{"type","udp-switch-start"}, {"id",3}, {"worker",1}, {"player",0}});
            std::this_thread::sleep_for(200ms);
            check(guestList(0, {0,1})->busy, "expired drain blocked the next offer on resume");
            send(1, {{"type","udp-switch-abort"}, {"id",3}});
            const auto *aborted = guestList(0, {0,1,2});
            check(!aborted->busy && aborted->current == 0 && aborted->result == Room::Routes::Result::Failed &&
                  aborted->notice == notice + 1, "failed retry changed the active route");
        }
    }
    for (auto &player : players) player.Shutdown();
    server.stop();
}
}

int main() {
    if (enet_initialize() != 0) return 1;
    try {
        verify(GuestSignal::Closed, Room::Route::Nat4);
        verify(GuestSignal::Delayed, Room::Route::Nat4);
        verify(GuestSignal::Delayed, Room::Route::Swarm);
    } catch (const std::exception &error) {
        std::fprintf(stderr, "%s\n", error.what());
        enet_deinitialize();
        return 1;
    }
    enet_deinitialize();
}
