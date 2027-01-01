#include "NativeHost.hpp"
#include "Renderer.hpp"
#include "Versus.hpp"
#include "Replay.hpp"
#include "OrderedOutput.hpp"
#include "RoomSetup.hpp"

#include <SDL3/SDL_main.h>
#include <SDL3/SDL.h>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/NativeTouch.hpp>
#include <eagler/io/NativeRuntime.hpp>
#include <eagler/netplay/NativeRoomSocket.hpp>
#include <eagler/netplay/RoomHost.hpp>
#include <eagler/overlay/RoomChat.hpp>
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <deque>
#include <stdexcept>
#include <string_view>

namespace th19::native {
namespace {
using Json = nlohmann::json;
using Host = eagler::netplay::RoomHost;
namespace hud = eagler::overlay;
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
    RoomSetup setup;
    std::unique_ptr<Host> host;
    OrderedOutput output;
    std::unique_ptr<Netplay::NativeRoomSocket> relay;
    std::unique_ptr<Netplay::NativeSpectatorSender> sender;
    std::unique_ptr<Replay> replay;
    std::unique_ptr<Versus> players;
    std::unique_ptr<Observer> observer;
    std::deque<Packet> pending;
    RoomWait wait;
    bool showingWait = false;
    bool publishing = false;
    Word reported = 0;

    void progress(Word confirmed) {
        if (confirmed >= reported + 60) {
            reported = confirmed;
            SDL_LogDebug(SDL_LOG_CATEGORY_APPLICATION, "TH19_ROOM_FRAME %s %u",
                         observer ? "observer" : "player", confirmed);
        }
    }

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
        wait.received = SDL_GetTicks();
        host = std::make_unique<Host>("th19mp", setup.launch.relay, setup.launch.client, setup.launch.run);
        if (setup.launch.spectator) {
            observer = std::make_unique<Observer>(setup.match);
            relay = std::make_unique<Netplay::NativeRoomSocket>(setup.launch.relay);
            return;
        }
        th19_touch_side(setup.launch.seat);
        replay = std::make_unique<Replay>();
        players = std::make_unique<Versus>(
            setup.match, setup.launch.seat, [this](const Packet &p) { output.send(p); },
            [this](const Packet &p) { publish(p); },
            [this](const Packet &p) {
                if (!replay)
                    return;
                try {
                    replay->append(p);
                } catch (const std::exception &error) {
                    SDL_LogWarn(SDL_LOG_CATEGORY_APPLICATION, "TH19 recording stopped: %s", error.what());
                    replay.reset();
                }
            });
        Netplay::RoomCapabilities capabilities;
        capabilities.singleOrderedChannel = true;
        output.transport.Connect(setup.signal, "th19", setup.launch.seat, 2, false, {}, capabilities);
        if (setup.launch.seat == 0) {
            try {
                relay = std::make_unique<Netplay::NativeRoomSocket>(setup.launch.relay);
                publishing = true;
            } catch (const std::exception &) {
                stopPublishing();
            }
        }
    }
    void dismissWait() {
        if (!showingWait)
            return;
        showingWait = false;
        hud::DetachRoomChat();
        // The menu used mapped gameplay buttons. Require release on both
        // physical devices so its final choice cannot fire on the next tick.
        eagler::input::Keyboard().CaptureTextInput(SDL_GetKeyboardState(nullptr));
        eagler::input::Gamepads().CaptureMenu(true);
        eagler::input::Gamepads().CaptureMenu(false);
        eagler::touch::Cancel();
        th19_touch_cancel();
    }
    static void repaint(touhou::sdl::Renderer::Overlay overlay) {
        auto *renderer = touhou::sdl::current();
        if (!renderer || !renderer->repaint(overlay))
            throw std::runtime_error("TH19 could not repaint the game window");
    }
    void displayWait(bool advanced) {
        const bool battle = players->phase() == Versus::Phase::Battle;
        if (!battle || !wait.waiting(players->confirmed(), advanced, SDL_GetTicks())) {
            if (showingWait) {
                dismissWait();
                // A correction can confirm one predicted frame but still
                // block the next step. Remove the old question on screen too.
                if (battle && !advanced)
                    repaint(nullptr);
            }
            return;
        }
        if (!showingWait) {
            hud::AttachNativeRoomChat(*host, host_path("/unifont.otf"), hud::RoomChatLayout::Versus);
            hud::SetWaitingForPeer(true);
            showingWait = true;
            eagler::touch::Cancel();
            th19_touch_cancel();
        }
        repaint(hud::DrawRoomHud);
        if (!hud::RoomHudReady().value_or(false))
            throw std::runtime_error("TH19 could not initialize the waiting display");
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
            wait.received = SDL_GetTicks();
        }
        if (relay->IsClosed() && observer->frame() == observer->received())
            return false;
        const auto remaining = observer->received() - observer->frame();
        const auto ticks = std::clamp(remaining > 8 ? remaining - 8 : 1u, 1u, 8u);
        for (unsigned i = 0; i < ticks; ++i)
            if (!observer->step(i + 1 == ticks))
                return false;
        progress(observer->frame());
        return true;
    }

  public:
    Room(const Json &request, const std::string &generation) : setup(request, generation) {}
    bool handleEvent(const SDL_Event &event) override {
        return showingWait && hud::HandleRoomChatEvent(event);
    }
    bool advance(bool focused) override {
        if (!host)
            start();
        const bool battle = players && players->phase() == Versus::Phase::Battle;
        if (wait.expired(battle, SDL_GetTicks()))
            throw std::runtime_error("TH19 peer timed out");
        if (observer)
            return watch();
        if (!output.pump())
            return false;
        const bool ready = output.ready();
        host->Pump(ready);
        // The handoff can arrive after the first game frames. Once granted,
        // a temporary lobby outage must not reinstate the packet deadline.
        if (battle && !wait.managed && host->CanAbandon(setup.launch.run))
            wait.managed = true;
        if (showingWait) {
            constexpr hud::RoomMenuBindings menu{16, 32, 64, 128, 1, 2 | 1024};
            const auto keys = focused && !hud::RoomChatCapturesKeyboard() ? sample(setup.launch.seat).keys : 0;
            hud::FilterRoomMenuInput(keys, menu);
            if (hud::TakeRoomReturnRequest())
                return false;
        } else if (host->PollAbandon(false).value_or(false)) {
            return false;
        }
        if (!ready) {
            displayWait(false);
            return true;
        }
        Packet packet;
        for (int i = 0; i < 256 && output.transport.Poll(&packet); ++i) {
            players->receive(packet);
            wait.received = SDL_GetTicks();
        }
        const bool advanced = players->step(focused && !showingWait ? sample(setup.launch.seat) : Input{});
        displayWait(advanced);
        progress(players->confirmed());
        if (auto report = setup.takeStats(players->stats(), host->OwnsRoom()); !report.is_null())
            host->Connection()->Send(std::move(report));
        flush();
        return players->phase() != Versus::Phase::Complete;
    }
    void close() override {
        dismissWait();
        players.reset();
        observer.reset();
        output.transport.Shutdown();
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
        if (replay) {
            try {
                replay->save(host_path("/save/replay"));
            } catch (const std::exception &error) {
                SDL_LogWarn(SDL_LOG_CATEGORY_APPLICATION, "TH19 replay not saved: %s", error.what());
            }
            replay.reset();
        }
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
