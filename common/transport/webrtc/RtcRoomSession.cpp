#include "NativeRoomSession.hpp"
#include "NativePeerTransport.hpp"
#include "DesktopSwarmTurn.hpp"
#include "NativeAdaptiveRoute.hpp"

#include <algorithm>
#include <cstdio>
#include <utility>

namespace Netplay
{
namespace
{
using Json = nlohmann::json;
using Clock = std::chrono::steady_clock;

rtc::Configuration iceConfiguration(const Json &servers, bool preferTurn)
{
    rtc::Configuration config;
    if (preferTurn) config.iceTransportPolicy = rtc::TransportPolicy::Relay;
    for (const auto &server : servers) {
        const auto &urls = server.at("urls");
        const auto list = urls.is_string() ? Json::array({urls}) : urls;
        for (const auto &url : list) {
            rtc::IceServer entry(url.get<std::string>());
            if (entry.type == rtc::IceServer::Type::Turn) {
                entry.username = server.value("username", "");
                entry.password = server.value("credential", "");
            }
            config.iceServers.push_back(std::move(entry));
        }
    }
    return config;
}
}

struct NativeRoomTransport::Impl::Rtc final : Impl
{
    struct RetiredRoute final : Retired {
        // Adaptive borrows the primary. Destroy it first, on the connection worker.
        std::unique_ptr<NativePeerTransport> transport;
        std::unique_ptr<NativeAdaptiveRoute> adaptive;
    };

    void retireTransport(std::unique_ptr<NativePeerTransport> peer, std::unique_ptr<NativeAdaptiveRoute> route)
    {
        auto retired = std::make_unique<RetiredRoute>();
        retired->transport = std::move(peer);
        retired->adaptive = std::move(route);
        retire(std::move(retired));
    }

    struct IceTraffic {
        unsigned descriptions = 0, host = 0, reflexive = 0, relay = 0, observations = 0, other = 0;
        void candidate(rtc::Candidate::Type type)
        {
            using Type = rtc::Candidate::Type;
            if (type == Type::Host) ++host;
            else if (type == Type::ServerReflexive) ++reflexive;
            else if (type == Type::Relayed) ++relay;
            else ++other;
        }
    };
    DesktopSwarmTurn swarm;
    std::unique_ptr<NativePeerTransport> transport;
    std::unique_ptr<NativeAdaptiveRoute> adaptive;
    Json iceServers = Json::array();
#ifdef RTC_HAS_STUN_OBSERVATIONS
    bool observeStun = false;
#endif
    bool preferTurn = false;
    bool manualRouteConfirmation = false;
    bool initialIceRelayOnly = false;
    Json fallbackIceServers = nullptr;
    bool localSwarm = false;
    bool swarmRoom = false;
    bool adaptiveSwarm = false, onDemandTurn = false;
    bool startupActive = false;
    bool startupPrimaryFailed = false;
    Json startupTurnIce = Json::array();
    std::string initialRelayRoute;
    bool adaptiveActive = false;
    bool replacementRequested = false;
    bool waitForRetry = false, failureReported = false;
    bool waitForReconnect = false, interruptedReplacement = false;
    unsigned generation = 0;
    IceTraffic outgoingIce, incomingIce;
    Clock::time_point iceStarted{}, firstRemoteSdp{}, firstLocalSdp{};
    Clock::time_point departureDeadline{};

    bool sendSurvey(Json message)
    {
        if ((!route && !startupActive) || (!adaptiveSwarm && !startupActive) || replacing || !socket->IsOpen()) return false;
        message["generation"] = generation;
        try { socket->Send(message.dump()); return true; }
        catch (const std::exception &) { return false; }
    }

    void requestReplacement()
    {
        if (socket->IsOpen()) send({{"type", "rtc-replace-request"}, {"generation", generation}});
    }

    void replacementFailed()
    {
        if (!failureReported && socket->IsOpen()) {
            failureReported = true;
            send({{"type", "rtc-replace-failed"}, {"generation", generation}});
        }
        // Only the relay can authorize another attempt for both seats.
        // A closed signaling socket is handled after draining its messages.
        if (waitForRetry && socket->IsClosed()) return;
        if (!waitForRetry || !socket->IsOpen()) {
            error = "WebRTC transport replacement failed";
            return;
        }
        ready = false;
        if (transport) retireTransport(std::move(transport), std::move(adaptive));
    }

    void createTransport(const Json &message, const std::atomic_bool* cancelled)
    {
        iceStarted = Clock::now();
        firstRemoteSdp = firstLocalSdp = {};
        outgoingIce = incomingIce = {};
        adaptive.reset();
        auto servers = iceServers;
        localSwarm = false;
        const auto grant = message.find("swarmGrant");
        if (grant != message.end() && grant->is_object()) {
            auto url = swarm.Start(*grant, cancelled);
            if (cancelled && cancelled->load(std::memory_order_relaxed)) return;
            if (!url.empty()) {
                servers.push_back({{"urls", std::move(url)}, {"username", grant->at("username")},
                                   {"credential", grant->at("credential")}});
                localSwarm = true;
            } else std::fputs("Swarm local TURN failed to start\n", stderr);
        }
        auto config = iceConfiguration(servers, preferTurn || initialIceRelayOnly);
#ifdef RTC_HAS_STUN_OBSERVATIONS
        config.enableStunObservations = observeStun && !preferTurn;
#endif
        transport = std::make_unique<NativePeerTransport>(tag, player, count, std::move(config), singleOrderedChannel);
        // The adaptive route's extra channels and latency probes are not part
        // of a single ordered application stream.
        if (count == 2 && !singleOrderedChannel) {
            // Each desktop grant permits one allocation. A seat without
            // public TURN credentials uses the other seat's relay.
            auto standby = iceConfiguration(fallbackIceServers.is_array() ? fallbackIceServers : iceServers, false);
            if (std::any_of(standby.iceServers.begin(), standby.iceServers.end(),
                            [](const auto &server) { return server.type == rtc::IceServer::Type::Turn; }))
                standby.iceTransportPolicy = rtc::TransportPolicy::Relay;
            adaptive = std::make_unique<NativeAdaptiveRoute>(*transport, tag, player, std::move(standby), swarmRoom,
                !preferTurn, manualRouteConfirmation);
            if (!preferTurn)
                adaptive->ConfigureSurvey(initialRelayRoute, message.value("surveyInitialSwarm", false),
                    [this](const Json &message) { return sendSurvey(message); },
                    [this](std::unique_ptr<NativePeerTransport> peer) { retireTransport(std::move(peer), nullptr); },
                    onDemandTurn);
        }
    }

    NativePeerTransport *Active() const override { return adaptive ? &adaptive->Active() : transport.get(); }

    void logIceTraffic() const
    {
        const auto elapsed = [this](Clock::time_point time) {
            return time == Clock::time_point{} ? -1LL :
                static_cast<long long>(std::chrono::duration_cast<std::chrono::milliseconds>(time - iceStarted).count());
        };
        std::fprintf(stderr, "ICE signaling P%u: elapsed=%lldms sent-sdp=%u first=%lldms host=%u srflx=%u relay=%u obs=%u other=%u "
            "received-sdp=%u first=%lldms host=%u srflx=%u relay=%u other=%u\n",
            unsigned(player) + 1, elapsed(Clock::now()), outgoingIce.descriptions, elapsed(firstLocalSdp),
            outgoingIce.host, outgoingIce.reflexive, outgoingIce.relay, outgoingIce.observations, outgoingIce.other,
            incomingIce.descriptions, elapsed(firstRemoteSdp), incomingIce.host, incomingIce.reflexive,
            incomingIce.relay, incomingIce.other);
    }

    void receiveRoute(const Json &message, const std::string &type, const std::atomic_bool *cancelled) override
    {
        try {
            receiveRtc(message, type, cancelled);
        } catch (const std::exception &) {
            // A failed ICE setup or SDP exchange belongs to this attempt.
            // Protocol and service errors outside the replacement still end the run.
            if (!replacing || !waitForRetry || (type != "rtc-replace" && type != "signal")) throw;
            replacementFailed();
        }
    }

    void receiveRtc(const Json &message, const std::string &type, const std::atomic_bool *cancelled)
    {
        // A restored socket must wait for the relay's next generation. Old
        // setup messages cannot bring back the interrupted data path.
        if (interruptedReplacement && type != "rtc-replacing" && type != "rtc-replace-failed") return;
        if (type == "peers") {
            if (route && message.value("route", Json(nullptr)) != "rtc") {
                error = "The room no longer owns this WebRTC connection";
                return;
            }
            nextSignalAttempt = {};
            signalRetry = std::chrono::milliseconds(500);
            if (service) service->Negotiated(message);
            replaceCapable = replaceCapable || message.value("rtcReplace", false);
            if (!transport) {
                iceServers = message.value("iceServers", Json::array());
                initialIceRelayOnly = message.value("initialIceRelayOnly", false);
                fallbackIceServers = message.value("fallbackIceServers", Json(nullptr));
                swarmRoom = message.value("turnMode", "") == "swarm";
                adaptiveSwarm = message.value("adaptiveSwarm", false);
                onDemandTurn = message.value("onDemandTurn", false);
                initialRelayRoute = swarmRoom ? "swarm" : "turn";
                const auto worker = message.find("initialSwarmWorker");
                if (swarmRoom && worker != message.end() && worker->is_number_unsigned())
                    initialRelayRoute += "-" + worker->dump();
#ifdef RTC_HAS_STUN_OBSERVATIONS
                const auto observers = message.find("nat4Observers");
                observeStun = observers != message.end() && observers->is_array() && observers->size() == 3;
                if (observeStun) std::fputs("NAT4 STUN observers enabled\n", stderr);
#endif
                createTransport(message, cancelled);
                if (!transport) return;
            }
            for (const auto &peer : message.at("peers"))
                transport->AddPeer(peer.get<std::uint8_t>());
            if (message.value("route", Json(nullptr)) == "rtc") route = true;
            if (replacementRequested) requestReplacement();
        } else if (type == "route") {
            const auto mode = message.value("mode", "");
            route = mode == "rtc";
            if (!route) {
                error = message.value("reason", "The room did not select WebRTC");
                if (transport) {
                    std::fprintf(stderr, "ICE route rejected (local ready=%d)%s\n", ready, transport->ConnectionSummary().c_str());
                    logIceTraffic();
                }
            }
        } else if (type == "rtc-startup" && adaptive && !route && !preferTurn) {
            startupActive = true;
            adaptive->BeginStartup();
        } else if (type == "rtc-startup-select" && startupActive && adaptive) {
            const auto serial = message.value("serial", 2u);
            if (!adaptive->SelectStartup(serial, message.value("keepPrimary", false))) return;
            startupActive = false;
            ready = true;
            if (serial == 1) {
                swarmRoom = localSwarm = false;
                initialRelayRoute = "turn";
                auto stun = iceServers;
                iceServers = std::move(startupTurnIce);
                for (const auto &entry : stun) {
                    const auto &urls = entry.at("urls");
                    const auto list = urls.is_string() ? Json::array({urls}) : urls;
                    if (std::all_of(list.begin(), list.end(), [](const auto &url) {
                        const auto &value = url.template get_ref<const std::string &>();
                        return value.rfind("stun:", 0) == 0 || value.rfind("stuns:", 0) == 0;
                    })) iceServers.push_back(entry);
                }
            }
            startupTurnIce = Json::array();
            Json selected{{"type", "rtc-startup-selected"}, {"serial", serial}, {"rtcReplace", true},
                {"rtcRouteSurvey", adaptiveSwarm}};
            if (waitOnInputLoss) selected["rtcWait"] = true;
            send(selected);
        } else if ((type == "rtc-standby" || type == "rtc-standby-signal") && adaptive &&
                   (startupActive || (adaptiveSwarm && route)) && !preferTurn &&
                   !replacing && message.value("generation", 0u) == generation) {
            try {
                const auto servers = message.value("iceServers", Json::array());
                if (startupActive && type == "rtc-standby" && message.value("serial", 0u) == 1)
                    startupTurnIce = servers;
                const auto route = message.value("route", std::string{});
                auto ice = iceConfiguration(servers, route != "direct");
#ifdef RTC_HAS_LOCAL_TURN_RELAY
                ice.requireLocalTurnRelay = onDemandTurn && route == "turn";
#endif
                adaptive->RelayStandby(message, std::move(ice));
            } catch (const std::exception &) {
                if (message.value("phase", "") == "measure")
                    sendSurvey({{"type", startupActive ? "rtc-startup-quality" : "rtc-route-report"},
                        {"serial", message.value("serial", 0u)}, {"quality", nullptr}});
            }
        } else if (type == "rtc-replace-capable") {
            replaceCapable = true;
        } else if (type == "rtc-replacing" && route && replaceCapable && message.value("generation", 0u) == generation + 1) {
            ++generation;
            replacing = true;
            replacementRequested = failureReported = interruptedReplacement = false;
            waitForRetry = waitOnInputLoss && message.value("rtcWait", false);
            waitForReconnect = waitForRetry && count == 3 && message.contains("rtcWaitReconnect") &&
                               message["rtcWaitReconnect"] == true;
            nextSignalAttempt = {};
            signalRetry = std::chrono::milliseconds(500);
            ready = false;
            deadline = Clock::now() + std::chrono::seconds(17);
            std::fprintf(stderr, "Replacing WebRTC transport (generation %u)\n", generation);
            retireTransport(std::move(transport), std::move(adaptive));
        } else if (type == "rtc-replace" && replacing && !transport && message.value("generation", 0u) == generation) {
            if (replacementRequested || failureReported) return;
            waitForRetry |= waitOnInputLoss && message.value("rtcWait", false);
            if (message.contains("iceServers")) iceServers = message.at("iceServers");
            if (message.contains("fallbackIceServers")) fallbackIceServers = message.at("fallbackIceServers");
            createTransport(message, cancelled);
            if (transport) {
                for (std::uint8_t seat = 0; seat < count; ++seat)
                    if (seat != player) transport->AddPeer(seat);
            }
        } else if (type == "rtc-replaced" && replacing && ready && message.value("generation", 0u) == generation) {
            replacing = waitForRetry = false;
            std::fprintf(stderr, "WebRTC transport restored (generation %u)\n", generation);
        } else if (type == "rtc-replace-failed" && replacing && message.value("generation", 0u) == generation) {
            error = "WebRTC transport replacement failed";
        } else if (transport && type == "peer-join") {
            transport->AddPeer(message.at("player").get<std::uint8_t>());
        } else if (transport && type == "signal") {
            if (message.value("generation", 0u) != generation) return;
            const auto peer = message.at("from").get<std::uint8_t>();
            const auto description = message.value("description", Json(nullptr));
            if (!description.is_null()) {
                if (!incomingIce.descriptions++) firstRemoteSdp = Clock::now();
                transport->SetRemoteDescription(peer, rtc::Description(
                    description.at("sdp").get<std::string>(), description.at("type").get<std::string>()));
            }
            const auto candidate = message.value("candidate", Json(nullptr));
            if (!candidate.is_null()) {
                const auto mid = candidate.value("sdpMid", Json(nullptr));
                rtc::Candidate value(candidate.at("candidate").get<std::string>(), mid.is_string() ? mid.get<std::string>() : "0");
                incomingIce.candidate(value.type());
                transport->AddRemoteCandidate(peer, std::move(value));
            }
        } else if (service) {
            service->Receive(message);
        }
    }

    void pumpRoute() override
    {
        auto &state = *this;
        // A suspended player may lose a confirmed departure or interrupt
        // an unfinished replacement. Only a relay with all three players'
        // consent can resume an interrupted replacement.
        if (state.replacing && state.waitForRetry && !state.replacementRequested &&
            (state.interruptedReplacement || state.socket->IsClosed())) {
            if (state.waitForReconnect) {
                if (!state.interruptedReplacement) {
                    state.interruptedReplacement = true;
                    state.ready = false;
                    state.retireTransport(std::move(state.transport), std::move(state.adaptive));
                }
                state.reconnectSignal();
                return;
            }
            // Earlier relays only repeat an already confirmed departure.
            if (!state.interruptedReplacement) {
                state.interruptedReplacement = true;
                state.deadline = Clock::now() + std::chrono::seconds(1);
                state.socket->Reconnect();
            }
            if (Clock::now() >= state.deadline) state.error = "WebRTC transport replacement failed";
            return;
        }
        if (state.route && state.replaceCapable && (!state.replacing || state.replacementRequested))
            state.reconnectSignal();
        if (state.transport && state.socket->IsOpen()) {
            std::uint8_t player;
            rtc::variant<rtc::Description, rtc::Candidate> signal{rtc::Candidate{}};
            while (state.transport->PollSignal(player, signal)) {
                Json message{{"type", "signal"}, {"to", player}};
                if (state.generation) message["generation"] = state.generation;
                if (auto *description = std::get_if<rtc::Description>(&signal)) {
                    if (!state.outgoingIce.descriptions++) state.firstLocalSdp = Clock::now();
                    message["description"] = {{"type", description->typeString()}, {"sdp", std::string(*description)}};
                } else {
                    const auto &candidate = std::get<rtc::Candidate>(signal);
                    auto line = candidate.candidate();
                    if (line.rfind("candidate:natobs ", 0) == 0) {
                        const auto marker = line.rfind(" observer ");
                        if (marker == std::string::npos) continue;
                        ++state.outgoingIce.observations;
                        message["observer"] = "stun:" + line.substr(marker + 10);
                        line.resize(marker);
                    } else state.outgoingIce.candidate(candidate.type());
                    message["candidate"] = {{"candidate", std::move(line)}, {"sdpMid", candidate.mid()}};
                }
                state.send(message);
            }
            if (!state.ready && state.transport->IsOpen()) {
                const auto swarmSelected = state.localSwarm && state.transport->UsesRelay(true);
                Json ready{{"type", "rtc-ready"}};
                if (state.generation) ready["generation"] = state.generation;
                else {
                    ready["rtcReplace"] = state.count == 2 || (state.count == 3 && state.waitOnInputLoss);
                    if (state.waitOnInputLoss) ready["rtcWait"] = true;
                    if (state.waitOnInputLoss && state.count == 3) ready["rtcWaitReconnect"] = true;
                    if (state.adaptiveSwarm && state.adaptive && !state.preferTurn) ready["rtcRouteSurvey"] = true;
                }
                if (state.localSwarm) {
                    ready["swarmDirect"] = swarmSelected;
                }
                std::fprintf(stderr, "ICE ready (P%u, desktop Swarm=%d)%s\n", unsigned(state.player) + 1,
                             swarmSelected, state.transport->ConnectionSummary().c_str());
                state.logIceTraffic();
                state.send(ready);
                state.ready = true;
            }
        }
        // Recovery temporarily closes the game's start gate. Keep probing
        // the current and standby paths until one answers or recovery expires.
        if ((state.route || state.startupActive) && state.adaptive && !state.replacing)
            state.adaptive->Pump(state.adaptiveActive || (state.waitOnInputLoss && state.adaptive->Recovering()));
        const auto *active = state.Active();
        const bool adaptiveFailed = state.adaptive && state.adaptive->Failed();
        const bool silentStall = state.adaptive && state.adaptive->Stalled();
        const bool closed = active && active->Disconnected();
        const bool unhealthy = active && (active->Failed() || closed || adaptiveFailed || silentStall);
        if (!closed || state.replacing) state.departureDeadline = {};
        if (state.startupActive && !state.socket->IsClosed() && Clock::now() < state.deadline) {
            if (state.transport && state.transport->Failed() && !state.startupPrimaryFailed) {
                state.send({{"type", "rtc-startup-quality"}, {"serial", 0}, {"quality", nullptr}});
                state.startupPrimaryFailed = true;
            }
        } else if (state.replacing) {
            if ((!state.replacementRequested && state.socket->IsClosed()) ||
                (!state.failureReported && ((!state.replacementRequested && unhealthy) || Clock::now() >= state.deadline)))
                state.replacementFailed();
        } else if (state.route && unhealthy && state.adaptive && state.adaptive->Recover()) {
            state.departureDeadline = {};
            return;
        } else if (state.route && unhealthy && state.replaceCapable) {
            if (silentStall) std::fputs("RTC path stopped responding; requesting replacement\n", stderr);
            state.requestReplacement();
            state.replacing = state.replacementRequested = true;
            state.deadline = Clock::now() + std::chrono::seconds(17);
        } else if (active && (active->Failed() || adaptiveFailed)) {
            if (!state.route && state.socket->IsOpen()) state.send({{"type", "rtc-failed"}});
            if (!state.route) std::fprintf(stderr, "ICE failed%s\n", active->ConnectionSummary().c_str());
            state.error = "WebRTC connection failed";
        } else if (!state.route && (state.socket->IsClosed() || Clock::now() >= state.deadline)) {
            state.error = "The room did not establish a WebRTC connection";
        }
        if (state.route && !state.replacing && closed && !state.disconnected) {
            // The data channel can close before the relay forwards the other
            // player's exit. Keep pumping signaling without echoing our own
            // disconnect as evidence of a remote departure.
            if (state.error.empty() && state.socket->IsOpen()) {
                const auto now = Clock::now();
                if (state.departureDeadline == Clock::time_point{})
                    state.departureDeadline = now + std::chrono::seconds(1);
                if (now < state.departureDeadline) return;
            }
            state.disconnected = true;
            if (state.error.empty()) state.error = "WebRTC channel closed without a peer departure";
            if (state.socket->IsOpen()) state.send({{"type", "peer-disconnected"}});
        }
    }

    Link link(std::uint8_t remote) const override
    {
        const bool live = adaptive && adaptive->HasLatencyProbes();
        const auto status = Active()->LinkStatus(remote,!live);
        using Path = NativePeerTransport::Route;
        const bool swarm = adaptive ? adaptive->ActiveUsesSwarm() : swarmRoom;
        const Route route = status.route == Path::Relay ? (swarm ? Route::Swarm : Route::Turn) :
            status.route == Path::Nat4 ? Route::Nat4 : status.route == Path::Direct ? Route::Direct : Route::Connecting;
        const auto epoch = adaptive ? adaptive->ActivePathEpoch() : 0;
        return {route, live ? adaptive->ActiveRtt() : status.rttMs, (std::uint64_t(generation) << 32) | epoch,
                live && adaptive->ProbesUnanswered(), live ? adaptive->ActiveProbeLossPermille() : std::nullopt};
    }

    RouteSwitchStatus switchStatus() const override { return adaptive ? adaptive->SwitchStatus() : RouteSwitchStatus{}; }
    bool confirm() override { return adaptive && adaptive->ConfirmOffer(); }
    bool recovering() const override {
        return departureDeadline != Clock::time_point{} || (adaptive && adaptive->Recovering());
    }
    void setActive(bool active) override { adaptiveActive = active; }
    bool sendControl(const std::uint8_t *data, std::size_t size) override
    {
        return adaptive ? adaptive->SendControl(data, size) : Impl::sendControl(data, size);
    }
    bool poll(std::vector<std::uint8_t> *packet) override
    {
        return adaptive ? adaptive->Poll(packet) : Impl::poll(packet);
    }
};

std::unique_ptr<NativeRoomTransport::Impl> NativeRoomTransport::Impl::create(
    bool pair, bool preferTurn, std::string_view initialRoute, bool manualConfirmation, std::string &url)
{
    auto next = std::make_unique<Rtc>();
    if (pair && !preferTurn)
        url += url.find('?') == std::string::npos
            ? "?rtcStartup=1&rtcKeepPrimary=1" : "&rtcStartup=1&rtcKeepPrimary=1";
#ifdef RTC_HAS_LOCAL_TURN_RELAY
    if (pair && !preferTurn && (initialRoute.empty() || initialRoute == "auto"))
        url += "&rtcTurnOnDemand=1";
#endif
    if (pair && !preferTurn &&
        (initialRoute == "auto" || initialRoute == "direct" || initialRoute == "swarm" || initialRoute == "turn")) {
        next->manualRouteConfirmation = true;
        url += "&rtcRoute=";
        url += initialRoute;
    }
    next->manualRouteConfirmation |= manualConfirmation;
    next->preferTurn = preferTurn;
    return next;
}
}
