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

nlohmann::json roomSnapshot(bool scoped, const char* phase, unsigned serial) {
    nlohmann::json room = {{"phase",phase},{"startSerial",serial}};
    if (scoped) room["roomInstance"] = "fixture-room-1";
    return room;
}

void verifyRoomHandoff(bool scoped) {
    using Lobby = Netplay::NativeLobby;
    using Json = nlohmann::json;
    const std::string ticket(43,'x');
    struct Connections {
        std::mutex mutex;
        std::vector<std::shared_ptr<rtc::WebSocket>> clients;
        std::atomic_bool ticketReceived{false};
        std::atomic_bool joinScoped{false}, instanceReceived{false};
        std::atomic_uint directories{0};
    };
    auto connections = std::make_shared<Connections>();
    rtc::WebSocketServer::Configuration options;
    options.port = 0;
    options.bindAddress = "127.0.0.1";
    rtc::WebSocketServer server(options);
    server.onClient([connections,ticket,scoped](std::shared_ptr<rtc::WebSocket> socket) {
        const auto reference = std::weak_ptr<rtc::WebSocket>(socket);
        const auto owner = std::weak_ptr<Connections>(connections);
        socket->onOpen([reference,owner,scoped] {
            if (auto socket = reference.lock()) {
                const auto path = socket->path().value_or("");
                if (path.find("directory=1") != std::string::npos)
                    if (auto state = owner.lock()) ++state->directories;
                if (path.find("intent=join") != std::string::npos) {
                    if (auto state = owner.lock())
                        state->joinScoped = path.find("roomInstance=fixture-room-1") != std::string::npos;
                    socket->send(Json{{"type","state"},{"room",roomSnapshot(scoped,"running",7)}}.dump());
                }
            }
        });
        socket->onMessage([reference,owner,ticket,scoped](rtc::message_variant packet) {
            const auto* text = std::get_if<std::string>(&packet);
            auto socket = reference.lock();
            if (!socket || !text) return;
            const auto action = Json::parse(*text,nullptr,false);
            if (!action.is_object()) return;
            const auto type = action.value("type",std::string{});
            if (type == "prepare-room-handoff" && action.value("owner",std::string{}) == "game" &&
                action.value("serial",0) == 7) {
                socket->send(Json{{"type","room-handoff-ready"},{"ticket",ticket},
                    {"owner","game"},{"serial",7},{"expiresAt",2000000000000LL}}.dump());
            } else if (type == "complete-room-handoff" && action.value("ticket",std::string{}) == ticket) {
                const auto path = socket->path().value_or("");
                if (path.find("intent=handoff") == std::string::npos || path.find(ticket) != std::string::npos)
                    return;
                if (auto state = owner.lock()) {
                    state->ticketReceived = true;
                    state->instanceReceived = path.find("roomInstance=fixture-room-1") != std::string::npos;
                }
                if (scoped) {
                    auto wrong = roomSnapshot(scoped,"running",7);
                    wrong["roomInstance"] = "earlier";
                    socket->send(Json{{"type","state"},{"room",wrong}}.dump());
                }
                socket->send(Json{{"type","state"},{"room",roomSnapshot(scoped,"running",7)}}.dump());
                socket->send(Json{{"type","room-handoff-result"},{"ok",true},{"owner","game"},{"serial",7}}.dump());
                socket->send(Json{{"type","chat-status"},{"registered",true}}.dump());
            }
        });
        std::lock_guard lock(connections->mutex);
        connections->clients.push_back(std::move(socket));
    });
    const Lobby::Config config{
        "ws://127.0.0.1:" + std::to_string(server.port()),"th10mp","handoff-test-client","handoff-test-member",2,""};
    const auto wait = [](auto ready, const char* reason) {
        const auto deadline = std::chrono::steady_clock::now() + 5s;
        while (!ready()) {
            if (std::chrono::steady_clock::now() >= deadline) throw std::runtime_error(reason);
            std::this_thread::sleep_for(5ms);
        }
    };
    {
        Lobby front(config);
        Json join = {{"type","join"},{"code","345671"}};
        if (scoped) join["roomInstance"] = "fixture-room-1";
        front.Send(join);
        wait([&] {
            const auto view = front.TakeSnapshot();
            return view.is_object() && view["room"].is_object();
        },"source room not ready");
        if (connections->joinScoped != scoped) throw std::runtime_error("wrong join instance");
        front.PrepareRoomHandoff(Lobby::RoomOwner::Game,7);
        std::optional<Lobby::RoomHandoffOffer> offer;
        wait([&] { offer = front.TakeRoomHandoffOffer(); return offer.has_value(); },"no room handoff offer");
        if (offer->code != "345671" || offer->serial != 7 || offer->owner != Lobby::RoomOwner::Game)
            throw std::runtime_error("unexpected room handoff offer");
        wait([&] { return connections->directories == 1; },"standalone directory missing");
        std::atomic_uint closed{0}, starts{0}, chats{0}, states{0};
        auto game = Lobby::AdoptGameRoom(config.product,config.relay + "/?room=" + config.product +
            "-" + offer->code + "&member=" + config.member + (scoped ? "&roomInstance=fixture-room-1" : ""),
            config.client,std::move(offer->ticket),[&](const Json& frame) {
                if (frame.is_null()) ++closed;
                else if (frame["type"] == "state") ++states;
                else if (frame["type"] == "start" || frame["type"] == "spectator-start") ++starts;
                else if (frame["type"] == "quick-chat" || frame["type"] == "free-chat") ++chats;
            });
        wait([&] {
            const auto view = game->TakeSnapshot();
            return view.is_object() && view.value("registered",false) &&
                view.value("roomHandoffResult",Json::object()).value("ok",false);
        },"game did not receive room or chat permissions");
        if (game->CanSignIn() || connections->directories != 1)
            throw std::runtime_error("game duplicated launcher login or discovery");
        game->Send({{"type","directory"}});
        wait([&] { return connections->directories == 2; },"standalone directory did not resume on demand");
        if (connections->instanceReceived != scoped) throw std::runtime_error("wrong handoff instance");
        if (!connections->ticketReceived) throw std::runtime_error("handoff ticket did not travel in a text message");
        std::shared_ptr<rtc::WebSocket> adopted;
        {
            std::lock_guard lock(connections->mutex);
            for (const auto& socket : connections->clients)
                if (socket->path().value_or("").find("intent=handoff") != std::string::npos) adopted = socket;
        }
        if (!adopted) throw std::runtime_error("missing handoff socket");

        // A restart reuses this connection. The HUD reads its next outgoing
        // chat serial from the snapshot, while the launcher receives callbacks.
        const auto next = roomSnapshot(scoped,"starting",8);
        const auto previous = roomSnapshot(scoped,"running",7);
        adopted->send(Json{{"type","start"},{"serial",8},{"room",next}}.dump());
        adopted->send(Json{{"type","quick-chat"},{"serial",8},{"phrase","1"}}.dump());
        adopted->send(Json{{"type","start"},{"serial",7},{"room",previous}}.dump());
        adopted->send(Json{{"type","spectator-start"},{"serial",9},{"room",next}}.dump());
        adopted->send(Json{{"type","state"},{"room",previous}}.dump());
        auto invalid = roomSnapshot(true,"starting",9);
        invalid["roomInstance"] = "other&room=changed";
        adopted->send(Json{{"type","start"},{"serial",9},{"room",invalid}}.dump());
        if (scoped) {
            invalid["roomInstance"] = "other";
            adopted->send(Json{{"type","start"},{"serial",9},{"room",invalid}}.dump());
            adopted->send(Json{{"type","state"},{"room",roomSnapshot(false,"running",9)}}.dump());
        }
        adopted->send(Json{{"type","quick-chat"},{"serial",7},{"phrase","wait"}}.dump());
        adopted->send(Json{{"type","free-chat"},{"serial",7},{"text","late"}}.dump());
        adopted->send(Json{{"type","chat-status"},{"registered",false}}.dump());
        Json result;
        wait([&] {
            result = game->TakeSnapshot();
            return result.is_object() && !result.value("registered",true);
        },"missing chat status after restart");
        if (states != 1) throw std::runtime_error("accepted a stale or unrelated room state");
        if (result["room"] != next || result["start"]["serial"] != 8 || starts != 1)
            throw std::runtime_error("old state or mismatched start displaced the new round");
        if (result["chat"].size() != 1 || result["chat"][0]["serial"] != 8 || chats != 1)
            throw std::runtime_error("wrong round for chat after restart");
        const auto update = [&](const char* phase, unsigned serial, bool expectStart) {
            adopted->send(Json{{"type","state"},{"room",roomSnapshot(scoped,phase,serial)}}.dump());
            wait([&] {
                result = game->TakeSnapshot();
                return result.is_object() && result["room"]["phase"] == phase &&
                       result["room"]["startSerial"] == serial;
            },"missing room transition");
            if (result.contains("start") != expectStart)
                throw std::runtime_error("start outlived its run or disappeared during startup");
        };
        update("running",8,true);
        update("running",9,false);
        update("starting",10,true);
        update("lobby",10,false);
        adopted->send(Json{{"type","start"},{"serial",10},{"room",roomSnapshot(scoped,"starting",10)}}.dump());
        adopted->send(Json{{"type","state"},{"room",roomSnapshot(scoped,"running",10)}}.dump());
        adopted->send(Json{{"type","chat-status"},{"registered",true}}.dump());
        wait([&] {
            result = game->TakeSnapshot();
            return result.is_object() && result.value("registered",false);
        },"missing chat status after returning");
        if (result["room"]["phase"] != "lobby" || result.contains("start") || starts != 1)
            throw std::runtime_error("late start revived a completed game");
        update("starting",11,true);
        adopted->close();
        wait([&] { return closed == 1; },"game did not learn its room connection closed");
    }
    server.stop();
}

struct Collector {
    std::mutex mutex;
    std::vector<std::shared_ptr<rtc::WebSocket>> clients;
    std::atomic<unsigned> sent{0};
};

int main() {
    try {
        verifyRoomHandoff(false);
        verifyRoomHandoff(true);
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
                url, "th09mp", "native_lobby_test", "native_lobby_member", 2, ""});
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
