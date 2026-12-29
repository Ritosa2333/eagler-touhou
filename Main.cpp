#include "NativeHost.hpp"
#include "Versus.hpp"

#include <SDL3/SDL_main.h>
#include <SDL3/SDL.h>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/NativeTouch.hpp>
#include <eagler/io/NativeRuntime.hpp>
#include <eagler/netplay/CooperativeRoomLaunch.hpp>
#include <eagler/netplay/NativeRoomSocket.hpp>
#include <eagler/netplay/NativeRoomTransport.hpp>
#include <eagler/netplay/RoomHost.hpp>
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <deque>
#include <stdexcept>
#include <string_view>

namespace th19::native {
namespace {
using Json = nlohmann::json;
using Launch = eagler::netplay::CooperativeRoomLaunch;
using Host = eagler::netplay::RoomHost;
extern "C" void th19_touch_side(Word);
extern "C" std::uintptr_t th19_touch_sample(Word);
Input sample(Word side) {
    if (eagler::touch::CapturesInput())
        return {};
    const auto *keys = physical_keys();
    Input input;
    static_assert(sizeof(Input) == 16);
    std::memcpy(&input, reinterpret_cast<const void *>(th19_touch_sample(side)), sizeof(input));
    constexpr SDL_Scancode mapping[] = {SDL_SCANCODE_Z,      SDL_SCANCODE_X,    SDL_SCANCODE_C,
                                        SDL_SCANCODE_LSHIFT, SDL_SCANCODE_UP,   SDL_SCANCODE_DOWN,
                                        SDL_SCANCODE_LEFT,   SDL_SCANCODE_RIGHT};
    for (unsigned i = 0; i < 8; ++i)
        if (keys[mapping[i]])
            input.keys |= 1u << i;
    if (keys[SDL_SCANCODE_RETURN] || keys[SDL_SCANCODE_KP_ENTER])
        input.keys |= 1;
    if (keys[SDL_SCANCODE_RSHIFT])
        input.keys |= 8;
    if (keys[SDL_SCANCODE_ESCAPE])
        input.keys |= 1024;
    const auto pad = eagler::input::GameplayPad(-1);
    if (pad >= 0) {
        constexpr Word actions[] = {1, 4, 8, 1024, 16, 32, 64, 128, 0, 1, 2, 0};
        for (unsigned i = 0; i < 12; ++i)
            if (pad & (1u << i))
                input.keys |= actions[i];
    }
    return input;
}

class Room final : public FrameSource {
    Launch launch;
    Match match;
    std::string signal;
    std::unique_ptr<Host> host;
    std::unique_ptr<Netplay::NativeRoomTransport> connection;
    std::unique_ptr<Netplay::NativeRoomSocket> relay;
    std::unique_ptr<Netplay::NativeSpectatorSender> sender;
    std::unique_ptr<Versus> players;
    std::unique_ptr<Observer> observer;
    std::deque<Packet> pending;
    Uint64 received = 0;
    bool publishing = false;

    void stopPublishing() {
        publishing = false;
        pending.clear();
        sender.reset();
        relay.reset();
        SDL_LogWarn(SDL_LOG_CATEGORY_APPLICATION, "TH19 spectator upload stopped");
    }
    void publish(const Packet &packet) {
        if (!publishing)
            return;
        if (pending.size() >= 256) {
            stopPublishing();
            return;
        }
        Packet wire(1, 0xe8);
        wire.insert(wire.end(), packet.begin(), packet.end());
        pending.push_back(std::move(wire));
    }
    void flush() {
        if (!publishing)
            return;
        try {
            if (relay->IsClosed() || (sender && sender->Failed())) {
                stopPublishing();
                return;
            }
            if (!relay->IsOpen())
                return;
            if (!sender)
                sender = std::make_unique<Netplay::NativeSpectatorSender>(*relay);
            for (int i = 0; i < 16 && relay->Receive(); ++i) {
            }
            while (!pending.empty()) {
                if (!sender->Enqueue(std::move(pending.front())))
                    break;
                pending.pop_front();
            }
        } catch (const std::exception &) {
            stopPublishing();
        }
    }
    void start() {
        received = SDL_GetTicks();
        host = std::make_unique<Host>("th19mp", launch.relay, launch.client, launch.run);
        if (launch.spectator) {
            observer = std::make_unique<Observer>(match);
            relay = std::make_unique<Netplay::NativeRoomSocket>(launch.relay);
            return;
        }
        th19_touch_side(launch.seat);
        players = std::make_unique<Versus>(
            match, launch.seat,
            [this](const Packet &p) {
                if (connection->BufferedAmount() > 256 * 1024 ||
                    !connection->SendControl(p.data(), p.size()))
                    throw std::runtime_error("TH19 ordered channel unavailable");
            },
            [this](const Packet &p) { publish(p); });
        connection = std::make_unique<Netplay::NativeRoomTransport>();
        Netplay::RoomCapabilities capabilities;
        capabilities.singleOrderedChannel = true;
        connection->Connect(signal, "th19", launch.seat, 2, false, {}, capabilities);
        if (launch.seat == 0) {
            try {
                relay = std::make_unique<Netplay::NativeRoomSocket>(launch.relay);
                publishing = true;
            } catch (const std::exception &) {
                stopPublishing();
            }
        }
    }
    bool watch() {
        host->Pump(relay->IsOpen());
        for (int i = 0; i < 256; ++i) {
            auto message = relay->Receive();
            if (!message)
                break;
            const auto *binary = std::get_if<Netplay::NativeRoomSocket::Binary>(&*message);
            if (!binary || binary->size() > 2060)
                throw std::runtime_error("Invalid TH19 spectator message");
            const auto *p = reinterpret_cast<const std::uint8_t *>(binary->data());
            observer->receive(Packet(p, p + binary->size()));
            received = SDL_GetTicks();
        }
        if (relay->IsClosed() && observer->frame() == observer->received())
            return false;
        const auto remaining = observer->received() - observer->frame();
        const auto ticks = std::clamp(remaining > 8 ? remaining - 8 : 1u, 1u, 8u);
        for (unsigned i = 0; i < ticks; ++i)
            if (!observer->step(i + 1 == ticks))
                return false;
        return true;
    }

  public:
    Room(const Json &request, const std::string &generation) : launch(request, "th19mp") {
        if (launch.generation != generation || launch.count != 2 || launch.difficulty > 3)
            throw std::runtime_error("Invalid TH19 room generation or seat count");
        if (!launch.spectator)
            signal = request.at("signal").get<std::string>();
        const auto &room = request.at("room");
        match.build = generation;
        match.seed = launch.seed ^ (launch.run * 0x9e3779b9u);
        if (!match.seed)
            match.seed = 1;
        match.difficulty = launch.difficulty;
        match.delay = room.contains("inputDelay") ? Launch::Number(room.at("inputDelay"), 8) : 0;
        match.rollback = launch.mode != 1;
        match.characters = {launch.loadouts[0], launch.loadouts[1]};
        if (room.contains("th19Rules")) {
            const auto &rules = room.at("th19Rules");
            if (!rules.is_array() || rules.size() != 9)
                throw std::runtime_error("Invalid TH19 rules");
            for (int i = 0; i < 9; ++i)
                match.rules[i] = Launch::Number(rules[i], 38);
        }
    }
    bool advance(bool focused) override {
        if (!host)
            start();
        const bool battle = players && players->phase() == Versus::Phase::Battle;
        if (SDL_GetTicks() - received > (battle ? 30000u : 180000u))
            throw std::runtime_error("TH19 peer timed out");
        if (observer)
            return watch();
        connection->Pump();
        host->Pump(connection->IsOpen());
        if (connection->Failed() || connection->Disconnected())
            throw std::runtime_error("TH19 peer disconnected");
        if (!connection->IsOpen())
            return true;
        Packet packet;
        for (int i = 0; i < 256 && connection->Poll(&packet); ++i) {
            players->receive(packet);
            received = SDL_GetTicks();
        }
        players->step(focused ? sample(launch.seat) : Input{});
        flush();
        return players->phase() != Versus::Phase::Complete;
    }
    void close() override {
        players.reset();
        observer.reset();
        if (connection)
            connection->Shutdown();
        const auto deadline = SDL_GetTicks() + 500;
        while (publishing && (!pending.empty() || (sender && sender->Pending())) &&
               SDL_GetTicks() < deadline) {
            flush();
            SDL_Delay(1);
        }
        sender.reset();
        relay.reset();
        if (host)
            host->Finish();
        host.reset();
    }
};
} // namespace
int multiplayer(int argc, char **argv) {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
#ifdef __ANDROID__
    const auto runtime = eagler::io::ReadAndroidRoomRuntime("th19mp-room-runtime.json");
#else
    const auto runtime = eagler::io::ReadDesktopNativeRuntime("th19mp", EAGLER_NATIVE_TARGET);
    if (argc == 2 && std::string_view(argv[1]) == "--room-generation")
        return std::puts(runtime.runtimeGeneration.c_str()) < 0 ? 1 : 0;
#endif
    std::string setup;
    int kept = 1;
    for (int i = 1; i < argc; ++i) {
        const std::string_view option = argv[i];
#ifndef __ANDROID__
        if (option == "--launcher-room" && setup.empty()) {
            setup = Host::ReadLaunch();
            continue;
        }
#else
        if (option == "--room-json" && setup.empty() && i + 1 < argc) {
            setup = argv[++i];
            continue;
        }
#endif
        argv[kept++] = argv[i];
    }
    if (setup.empty() || setup.size() > 32768)
        throw std::runtime_error("TH19 expects a valid launcher room");
    Room room(Json::parse(setup), runtime.runtimeGeneration);
    return run(kept, argv, &room);
}
} // namespace th19::native
int main(int argc, char **argv) try {
    return th19::native::multiplayer(argc, argv);
} catch (const nlohmann::json::exception &) {
    SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Invalid TH19 room settings");
    return 1;
} catch (const std::exception &error) {
    SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "%s", error.what());
    return 1;
}
