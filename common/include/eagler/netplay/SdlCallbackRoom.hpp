#pragma once

#include <eagler/io/SdlCallbackLaunch.hpp>
#include <eagler/netplay/CooperativeRoomLaunch.hpp>
#include <eagler/netplay/NativeStagePeerTransport.hpp>
#include <eagler/netplay/RoomHost.hpp>
#include <eagler/overlay/NativeRoomLink.hpp>
#include <eagler/overlay/RoomChat.hpp>
#include <cstdio>

namespace eagler::netplay {

// The launcher owns the lobby until the game's stage transport is ready.
// A shutdown, including one during preconnection, retires both separately.
class SdlCallbackRoom {
    std::unique_ptr<RoomHost> host_;
    std::array<overlay::NativeRoomLink, 3> links_{};
    Uint64 nextLinkSample_ = 0;
    bool attached_ = false;
    bool trace_ = false;
    std::uint32_t nextFrame_ = 0;

public:
    std::unique_ptr<CooperativeRoomLaunch> launch;

    SDL_AppResult Prepare(const std::string& product, const char* target,
                          unsigned maxDifficulty, unsigned loadoutCount) {
        const auto& options = io::callbackLaunch;
        try {
#ifdef __ANDROID__
            const auto installed = io::ReadAndroidRoomRuntime((product + "-room-runtime.json").c_str());
#else
            const auto installed = io::ReadDesktopNativeRuntime(product, target);
#endif
            if (options.generation)
                return std::puts(installed.runtimeGeneration.c_str()) < 0 ? SDL_APP_FAILURE : SDL_APP_SUCCESS;
#ifdef __ANDROID__
            if (!options.roomJson) throw std::runtime_error("Missing Android room");
            const std::string payload = options.roomJson;
#else
            if (!options.launcherRoom) throw std::runtime_error("Missing launcher room");
            const auto payload = RoomHost::ReadLaunch();
#endif
            if (payload.size() > 32 * 1024) throw std::runtime_error("Room launch is too large");
            launch = std::make_unique<CooperativeRoomLaunch>(
                nlohmann::json::parse(payload), product, maxDifficulty);
            if (launch->generation != installed.runtimeGeneration)
                throw std::runtime_error("Room generation does not match this installation");
            for (auto loadout : launch->loadouts)
                if (loadout >= loadoutCount) throw std::runtime_error("Invalid room loadout");
            trace_ = SDL_getenv("EAGLER_CALLBACK_ROOM_TRACE") != nullptr;
            host_ = std::make_unique<RoomHost>(product, launch->relay, launch->client, launch->run);
            return SDL_APP_CONTINUE;
        } catch (const std::exception& error) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot prepare %s: %s", product.c_str(), error.what());
            return SDL_APP_FAILURE;
        }
    }

    SDL_AppResult Pump(Netplay::NativeStagePeerTransport& transport, bool ready, bool active,
                       std::uint32_t frame, std::uint32_t confirmed) {
        if (!attached_) {
            overlay::AttachNativeRoomChat(*host_, io::callbackLaunch.Resource("unifont.otf"),
                                          overlay::RoomChatLayout::Cooperative, &transport.Routes());
            attached_ = true;
        }
        transport.SetAdaptiveRouteActive(active);
        transport.Pump();
        if (transport.PeerDisconnected()) return SDL_APP_SUCCESS;
        if (transport.Failed()) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Room transport: %s", transport.LastError().c_str());
            return SDL_APP_FAILURE;
        }
        if (trace_ && active && frame >= nextFrame_) {
            // Viewers tick the received timeline and have no local rollback confirmation.
            if (launch->spectator) SDL_Log("CALLBACK_ROOM_PLAYBACK %u", frame);
            else SDL_Log("CALLBACK_ROOM_FRAME %u %u", frame, confirmed);
            nextFrame_ = frame + 30;
        }
        host_->Pump(ready);
        if (ready && !launch->spectator && SDL_GetTicks() >= nextLinkSample_) {
            nextLinkSample_ = SDL_GetTicks() + 250;
            for (unsigned i = 0; i < launch->count; ++i) {
                if (i == launch->seat) continue;
                const auto link = transport.LinkStatus(i);
                overlay::SetRoomPeerLink(i, links_[i].Observe(link), link.lossPermille);
            }
        }
        return overlay::TakeRoomReturnRequest() ? SDL_APP_SUCCESS : SDL_APP_CONTINUE;
    }

    void Finish() {
        if (attached_) overlay::DetachRoomChat();
        if (host_) host_->Finish();
        host_.reset();
    }
};

inline SdlCallbackRoom callbackRoom;

}
