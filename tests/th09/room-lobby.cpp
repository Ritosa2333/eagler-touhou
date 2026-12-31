#include "RoomLobby.hpp"
#include <eagler/io/NativeRuntime.hpp>
#include <rtc/websocketserver.hpp>
#include <chrono>
#include <mutex>
#include <stdexcept>
#include <thread>
#include <vector>

namespace eagler::io {
// Only the installed build is synthetic. Use the real socket, roster and
// desktop launch conversion for both the player and spectator.
NativeRuntime ReadDesktopNativeRuntime(std::string_view, std::string_view) {
    NativeRuntime runtime;
    runtime.runtimeGeneration = std::string(64, 'a');
    return runtime;
}
}

namespace {
using Json = nlohmann::json;
using namespace std::chrono_literals;

void require(bool valid, const char* message) {
    if (!valid) throw std::runtime_error(message);
}

template<class Predicate> void wait(Predicate ready, const char* message) {
    const auto deadline = std::chrono::steady_clock::now() + 5s;
    while (!ready()) {
        require(std::chrono::steady_clock::now() < deadline, message);
        std::this_thread::sleep_for(5ms);
    }
}

struct Relay {
    std::mutex mutex;
    std::vector<std::shared_ptr<rtc::WebSocket>> sockets;
    rtc::WebSocketServer server;
    th09::desktop::RoomLobby lobby;
    std::shared_ptr<rtc::WebSocket> room;
    std::string scope;
    unsigned version = 0;

    static rtc::WebSocketServer::Configuration address() {
        rtc::WebSocketServer::Configuration config;
        config.port = 0;
        config.bindAddress = "127.0.0.1";
        return config;
    }
    Relay() : server(address()) {
        server.onClient([this](auto socket) {
            std::lock_guard lock(mutex);
            sockets.push_back(std::move(socket));
        });
    }

    void join(std::string instance, unsigned serial) {
        scope = std::move(instance);
        auto url = "ws://127.0.0.1:" + std::to_string(server.port()) +
            "/?room=th09mp-1234&member=localmember&player=0&run=" + std::to_string(serial);
        if (!scope.empty()) url += "&roomInstance=" + scope;
        size_t before;
        { std::lock_guard lock(mutex); before = sockets.size(); }
        lobby.Adopt({{"netplayUrl",url},{"lobbyClientId","localclient"},{"run",serial}});
        wait([&] {
            std::lock_guard lock(mutex);
            for (auto i = before; i < sockets.size(); ++i) {
                const auto& socket = sockets[i];
                if (socket->isOpen() && socket->path().value_or("").find("room=th09mp-1234") != std::string::npos) {
                    room = socket;
                    return true;
                }
            }
            return false;
        }, "same code and serial in a new room did not reconnect");
        checkScope(room->path().value());
    }

    void checkScope(const std::string& url) const {
        require(scope.empty() ? url.find("roomInstance=") == std::string::npos :
            (url + "&").find("&roomInstance=" + scope + "&") != std::string::npos,
            "wrong room instance in the desktop connection");
    }

    void start(unsigned serial, bool spectator, bool seated, bool listed, bool allowed) {
        const Json me = {{"clientId","localclient"}};
        Json state = {{"phase","starting"},{"startSerial",serial},{"runtimeGeneration",std::string(64,'a')},
                      {"seats",Json::array({seated ? me : Json{{"clientId","anotherplayer"}},Json{{"clientId","opponent"}}})},
                      {"spectators",listed ? Json::array({me}) : Json::array()},{"settingsVersion",++version}};
        if (!scope.empty()) state["roomInstance"] = scope;
        room->send(Json{{"type",spectator ? "spectator-start" : "start"},{"serial",serial},{"room",state}}.dump());
        wait([&] {
            return lobby.Poll() && lobby.Snapshot()["room"].is_object() &&
                lobby.Snapshot()["room"]["settingsVersion"] == version;
        }, "desktop did not receive the roster");
        const auto start = lobby.TakeStart();
        if (bool(start) != allowed)
            throw std::runtime_error("unexpected desktop start for " + scope + " run " + std::to_string(serial));
        if (!allowed) return;
        const auto options = Json::parse(start->options);
        require(options.at("netplaySpectator") == spectator && options.at("run") == serial, "wrong role or run");
        for (const auto key : {"signalUrl","netplayUrl"}) {
            const auto url = options.at(key).get<std::string>();
            checkScope(url);
            require(url.find(spectator ? "&spectator=localclient" : "&player=0") != std::string::npos,
                "wrong identity for room connection");
        }
    }
};
}

int main() {
    Relay relay;
    relay.join("alpha",2);
    relay.start(1,false,true,false,false);
    relay.start(2,false,true,false,false);
    relay.join("second",1);
    relay.start(2,false,true,false,true);
    relay.start(2,false,true,false,false);
    relay.start(3,true,false,false,false);
    relay.start(3,true,true,true,false);
    relay.start(3,false,true,true,false);
    relay.start(3,true,false,true,true);
    relay.join("bravo",3);
    relay.start(4,false,true,false,true);
    relay.join("",4);
    relay.start(5,false,true,false,true);
    relay.scope = "newly-bound";
    relay.start(5,false,true,false,false);
    relay.start(6,false,true,false,true);
}
