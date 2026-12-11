#include <eagler/netplay/NativeRoomTransport.hpp>
#include "NativePeerTransport.hpp"
#include "DesktopSwarmTurn.hpp"
#include "NativeAdaptiveRoute.hpp"
#include "NativeWebSocket.hpp"
#include <eagler/netplay/NativeUdpTransport.hpp>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <deque>
#include <mutex>
#include <optional>
#include <stdexcept>
#include <thread>
#include <utility>
#include <variant>

namespace Netplay
{
namespace
{
using Json = nlohmann::json;
using Clock = std::chrono::steady_clock;

std::int64_t unixMillis()
{
    return std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::system_clock::now().time_since_epoch()).count();
}

struct ReplayReceipts {
    std::mutex mutex;
    std::deque<std::string> pending;
};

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

struct NativeRoomTransport::Impl
{
    struct ReplayUpload {
        std::uint32_t start = 0;
        std::int64_t expiresAt = 0;
        std::string token, origin;
        bool notify = false;
        std::vector<std::uint8_t> file;
    };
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
    bool open() const {
        return route && error.empty() && !replacing && Gameplay() && Gameplay()->IsOpen();
    }

    void pump(const std::atomic_bool* cancelled = nullptr);
    void close();

    std::string signalUrl;
    rtc::WebSocket::Configuration signalConfig;
    std::unique_ptr<rtc::WebSocket> socket;
    bool relayReleased = false;
    DesktopSwarmTurn swarm;
    std::shared_ptr<ReplayReceipts> replayReceipts = std::make_shared<ReplayReceipts>();
    std::unique_ptr<NativePeerTransport> transport;
    std::unique_ptr<NativeUdpTransport> roomUdp;
    bool nativeUdpCapable = false, nativeMode = false, nativeFailed = false;
    std::unique_ptr<NativeAdaptiveRoute> adaptive;
    Json iceServers = Json::array();
#ifdef RTC_HAS_STUN_OBSERVATIONS
    bool observeStun = false;
#endif
    std::string tag;
    std::uint8_t player = 0;
    std::uint8_t count = 0;
    bool preferTurn = false;
    bool manualRouteConfirmation = false;
    bool initialIceRelayOnly = false;
    Json fallbackIceServers = nullptr;
    bool ready = false;
    bool localSwarm = false;
    bool swarmRoom = false;
    bool adaptiveSwarm = false, onDemandTurn = false;
    bool startupActive = false;
    bool startupPrimaryFailed = false;
    Json startupTurnIce = Json::array();
    std::string initialRelayRoute;
    std::function<void(std::unique_ptr<NativePeerTransport>, std::unique_ptr<NativeAdaptiveRoute>)> retireTransport;
    bool adaptiveActive = false;
    bool reportMatch = false;
    MatchReplayUploader replayUploader = nullptr;
    bool replayUploadEnabled = false;
    std::optional<ReplayUpload> replayUpload;
    std::optional<std::uint32_t> replayCompleted;
    bool route = false;
    bool disconnected = false;
    bool replaceCapable = false;
    bool replacing = false;
    bool replacementRequested = false;
    unsigned generation = 0;
    std::string error;
    IceTraffic outgoingIce, incomingIce;
    Clock::time_point iceStarted{}, firstRemoteSdp{}, firstLocalSdp{};
    Clock::time_point deadline = Clock::now() + std::chrono::seconds(45);
    Clock::time_point nextSignalAttempt{};
    std::chrono::milliseconds signalRetry{500};

    ReplayUpload *replayFor(std::uint32_t start)
    {
        if ((replayCompleted && start <= *replayCompleted) ||
            (replayUpload && start < replayUpload->start)) return nullptr;
        if (!replayUpload || start != replayUpload->start) {
            replayUpload = ReplayUpload{};
            replayUpload->start = start;
        }
        return &*replayUpload;
    }

    void uploadReplay()
    {
        if (!replayUploader || !replayUpload || replayUpload->token.empty() || replayUpload->file.empty()) return;
        auto upload = std::move(*replayUpload);
        replayCompleted = upload.start;
        replayUpload.reset();
        try {
            MatchReplayUpload job{std::move(upload.origin), std::move(upload.token), upload.expiresAt, std::move(upload.file), {}};
            if (upload.notify) {
                job.onReceipt = [receipts = replayReceipts](std::string receipt) {
                    if (receipt.empty() || receipt.size() > 160) return;
                    std::lock_guard<std::mutex> lock(receipts->mutex);
                    if (receipts->pending.size() < 16) receipts->pending.push_back(std::move(receipt));
                };
            }
            replayUploader(std::move(job));
        } catch (const std::exception &) {}
    }

    void openSignal(bool reconnect = false)
    {
        auto config = signalConfig;
        if (reconnect) config.connectionTimeout = std::chrono::milliseconds(2500);
        auto next = std::make_unique<rtc::WebSocket>(std::move(config));
        next->open(signalUrl);
        socket = std::move(next);
    }

    void send(const Json &message)
    {
        try {
            socket->send(message.dump());
        } catch (const std::runtime_error &) {
            // The receive thread can close signaling between isOpen and send.
            // An established route either reopens signaling or fails recovery.
            if (!route || !replaceCapable || socket->isOpen()) throw;
        }
    }

    bool sendSurvey(Json message)
    {
        if ((!route && !startupActive) || (!adaptiveSwarm && !startupActive) || replacing || !socket->isOpen()) return false;
        message["generation"] = generation;
        try { socket->send(message.dump()); return true; }
        catch (const std::exception &) { return false; }
    }

    void reconnectSignal()
    {
        const auto now = Clock::now();
        if (!socket->isClosed()) return;
        if (nextSignalAttempt == Clock::time_point{}) {
            nextSignalAttempt = now + signalRetry;
            return;
        }
        if (now < nextSignalAttempt) return;
        openSignal(true);
        nextSignalAttempt = now + signalRetry;
        signalRetry = (std::min)(signalRetry * 2, std::chrono::milliseconds(1500));
    }

    void requestReplacement()
    {
        if (socket->isOpen()) send({{"type", "rtc-replace-request"}, {"generation", generation}});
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
        transport = std::make_unique<NativePeerTransport>(tag, player, count, std::move(config));
        if (count == 2) {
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

    NativePeerTransport *Active() const { return adaptive ? &adaptive->Active() : transport.get(); }
    PeerTransport *Gameplay() const { return roomUdp ? static_cast<PeerTransport *>(roomUdp.get()) : Active(); }

    void nativeSignal(const Json &message, const std::string &type)
    {
        if (!nativeUdpCapable || transport || route) return;
        if (type == "native-udp-peer") {
            try {
                if (roomUdp) roomUdp->SetPunchPeer(message.at("endpoint").get<std::string>());
            } catch (const std::exception &) {
                send({{"type", "native-udp-failed"}});
                nativeFailed = true;
            }
            return;
        }
        nativeMode = true;
        nativeFailed = ready = false;
        reportMatch = message.value("th09MatchReport", false);
        replayUploadEnabled = replayUploader && message.value("th09ReplayUpload", false);
        try {
            const auto identity = tag + ":" + message.at("roomKey").get<std::string>();
            const auto runNumber = message.at("runNumber").get<std::uint32_t>();
            if (type == "native-udp-start") {
                const NativeUdpPunchConfig punch{message.at("rendezvous").get<std::string>(),
                    message.at("roomKey").get<std::string>(), {}, {}, message.at("registration").get<std::string>()};
                roomUdp = std::make_unique<NativeUdpTransport>(player == 0, punch, identity, runNumber);
            } else {
                NativeUdpSwarmGrant grant{message.at("address").get<std::string>(),
                    message.at("code").get<std::uint32_t>(), message.at("peer").get<std::string>()};
                if (roomUdp) roomUdp->FallBackToSwarm(std::move(grant));
                else roomUdp = std::make_unique<NativeUdpTransport>(player == 0, std::move(grant), identity, runNumber);
            }
        } catch (const std::exception &error) {
            std::fprintf(stderr, "Native UDP setup: %s\n", error.what());
            nativeFailed = true;
            send({{"type", "native-udp-failed"}});
        }
    }

    void pumpNative()
    {
        if (roomUdp) roomUdp->Pump();
        if (roomUdp && !nativeFailed && (roomUdp->Failed() || roomUdp->Disconnected())) {
            nativeFailed = true;
            if (!route && socket->isOpen()) send({{"type", "native-udp-failed"}});
            if (route) {
                disconnected = true;
                if (socket->isOpen()) send({{"type", "peer-disconnected"}});
                error = roomUdp->LastError().empty() ? "Native UDP peer disconnected" : roomUdp->LastError();
            }
        } else if (!ready && !nativeFailed && roomUdp && roomUdp->IsOpen()) {
            ready = true;
            send({{"type", "native-udp-ready"}, {"path", roomUdp->UsesSwarm() ? "swarm" : "direct"}});
        }
        if (!route && (socket->isClosed() || Clock::now() >= deadline))
            error = "The room did not establish a native UDP connection";
    }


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

    void receive(const Json &message, const std::atomic_bool* cancelled)
    {
        const auto type = message.value("type", "");
        if (type == "error" || type == "route-error") {
            error = message.value("error", "The room rejected the connection");
        } else if (type == "th09-replay-upload" && replayUploadEnabled) {
            const auto start = message.find("start");
            const auto token = message.find("token");
            const auto expiresAt = message.find("expiresAt");
            if (start == message.end() || !start->is_number_unsigned() ||
                start->get<std::uint64_t>() > UINT32_MAX || token == message.end() || !token->is_string() ||
                expiresAt == message.end() || !expiresAt->is_number_unsigned()) return;
            const auto &value = token->get_ref<const std::string &>();
            const auto now = static_cast<std::uint64_t>(unixMillis());
            const auto deadline = expiresAt->get<std::uint64_t>();
            if (value.empty() || value.size() > 153 || deadline <= now || deadline > now + 180000 ||
                value.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.:-") != std::string::npos)
                return;
            if (auto *upload = replayFor(start->get<std::uint32_t>())) {
                upload->token = value;
                upload->expiresAt = static_cast<std::int64_t>(deadline);
                upload->notify = message.value("notify", Json(nullptr)) == true;
                uploadReplay();
            }
        } else if (type == "native-udp-start" || type == "native-udp-peer" || type == "native-udp-swarm") {
            nativeSignal(message, type);
        } else if (type == "peers") {
            if (route && message.value("route", Json(nullptr)) != "rtc") {
                error = "The room no longer owns this WebRTC connection";
                return;
            }
            nextSignalAttempt = {};
            signalRetry = std::chrono::milliseconds(500);
            reportMatch = message.value("th09MatchReport", false);
            replayUploadEnabled = replayUploader && message.value("th09ReplayUpload", false);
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
            route = nativeMode ? mode == "native-udp" && ready : mode == "rtc";
            if (!route) {
                error = message.value("reason", nativeMode ? "The room did not select native UDP" : "The room did not select WebRTC");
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
            send({{"type", "rtc-startup-selected"}, {"serial", serial}, {"rtcReplace", true},
                {"rtcRouteSurvey", adaptiveSwarm}});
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
        } else if (type == "peer-disconnected") {
            error = "The remote player disconnected";
            disconnected = true;
        } else if (type == "rtc-replace-capable") {
            replaceCapable = true;
        } else if (type == "rtc-replacing" && route && replaceCapable && message.value("generation", 0u) == generation + 1) {
            ++generation;
            replacing = true;
            replacementRequested = false;
            ready = false;
            deadline = Clock::now() + std::chrono::seconds(17);
            std::fprintf(stderr, "Replacing WebRTC transport (generation %u)\n", generation);
            retireTransport(std::move(transport), std::move(adaptive));
        } else if (type == "rtc-replace" && replacing && !transport && message.value("generation", 0u) == generation) {
            createTransport(message, cancelled);
            if (transport) transport->AddPeer(1 - player);
        } else if (type == "rtc-replaced" && replacing && ready && message.value("generation", 0u) == generation) {
            replacing = false;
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
        }
    }
};

void NativeRoomTransport::Impl::close()
{
    if (!socket) return;
    if (route && !relayReleased && !disconnected && socket->isOpen()) {
        try { socket->send(Json{{"type", "peer-disconnected"}}.dump()); }
        catch (const std::exception &) {}
    }
    try { native::closeWebSocket(*socket); }
    catch (const std::exception &) {}
}

struct NativeRoomTransport::ConnectionWorker
{
    ConnectionWorker() : thread([this] { run(); }) {}
    ~ConnectionWorker()
    {
        {
            std::lock_guard lock(mutex);
            stop = true;
            cancel();
        }
        wake.notify_one();
        thread.join();
    }

    void begin(std::unique_ptr<Impl> state)
    {
        auto token = std::make_shared<std::atomic_bool>(false);
        {
            std::lock_guard lock(mutex);
            active = token;
            pending = {std::move(state), std::move(token)};
        }
        wake.notify_one();
    }

    void retire(std::unique_ptr<Impl> state)
    {
        {
            std::lock_guard lock(mutex);
            cancel();
            if (state) retired.push_back(std::move(state));
        }
        wake.notify_one();
    }

    void retireTransport(std::unique_ptr<NativePeerTransport> transport, std::unique_ptr<NativeAdaptiveRoute> adaptive)
    {
        {
            std::lock_guard lock(mutex);
            retiredTransports.push_back({std::move(transport), std::move(adaptive)});
        }
        wake.notify_one();
    }

    std::unique_ptr<Impl> take()
    {
        std::unique_lock lock(mutex, std::try_to_lock);
        return lock ? std::move(result) : nullptr;
    }

private:
    struct RetiredTransport {
        // The adaptive route borrows the primary transport.
        std::unique_ptr<NativePeerTransport> transport;
        std::unique_ptr<NativeAdaptiveRoute> adaptive;
    };

    struct Attempt {
        std::unique_ptr<Impl> state;
        std::shared_ptr<std::atomic_bool> cancelled;
    };

    void cancel()
    {
        if (active) active->store(true, std::memory_order_relaxed);
        active.reset();
        pending = {};
        if (result) retired.push_back(std::move(result));
    }

    void connect(Attempt attempt)
    {
        auto &state = *attempt.state;
        try {
            state.signalConfig = native::signalConfiguration(state.signalUrl);
            if (!attempt.cancelled->load(std::memory_order_relaxed)) state.openSignal();
            while (!attempt.cancelled->load(std::memory_order_relaxed)) {
                state.pump(attempt.cancelled.get());
                if (!state.error.empty() || state.open()) break;
                std::unique_lock lock(mutex);
                wake.wait_for(lock, std::chrono::milliseconds(4), [&] {
                    return attempt.cancelled->load(std::memory_order_relaxed);
                });
            }
        } catch (const std::exception &error) {
            state.error = error.what();
        }
        {
            std::lock_guard lock(mutex);
            if (!attempt.cancelled->load(std::memory_order_relaxed)) {
                result = std::move(attempt.state);
                return;
            }
        }
        state.close();
    }

    void run()
    {
        for (;;) {
            Attempt attempt;
            std::deque<std::unique_ptr<Impl>> closing;
            std::deque<RetiredTransport> closingTransports;
            {
                std::unique_lock lock(mutex);
                wake.wait(lock, [&] { return stop || pending.state || !retired.empty() || !retiredTransports.empty(); });
                if (stop && retired.empty() && retiredTransports.empty()) return;
                closing.swap(retired);
                closingTransports.swap(retiredTransports);
                attempt = std::move(pending);
            }
            for (auto &state : closing) state->close();
            closing.clear();
            closingTransports.clear();
            if (attempt.state) connect(std::move(attempt));
        }
    }

    std::mutex mutex;
    std::condition_variable wake;
    Attempt pending;
    std::shared_ptr<std::atomic_bool> active;
    std::unique_ptr<Impl> result;
    std::deque<std::unique_ptr<Impl>> retired;
    std::deque<RetiredTransport> retiredTransports;
    bool stop = false;
    std::thread thread;
};

NativeRoomTransport::NativeRoomTransport() = default;
NativeRoomTransport::~NativeRoomTransport() { Shutdown(); }

void NativeRoomTransport::Connect(const std::string &signalUrl, std::string tag,
                                  std::uint8_t localPlayer, std::uint8_t playerCount, bool preferTurn)
{
    Connect(signalUrl, std::move(tag), localPlayer, playerCount, preferTurn, {});
}

void NativeRoomTransport::Connect(const std::string &signalUrl, std::string tag,
                                  std::uint8_t localPlayer, std::uint8_t playerCount, bool preferTurn, std::string_view initialRoute)
{
    Connect(signalUrl, std::move(tag), localPlayer, playerCount, preferTurn, initialRoute, nullptr);
}

void NativeRoomTransport::Connect(const std::string &signalUrl, std::string tag,
                                  std::uint8_t localPlayer, std::uint8_t playerCount, bool preferTurn, std::string_view initialRoute,
                                  MatchReplayUploader uploader)
{
    if (localPlayer >= playerCount || playerCount < 2
        || (signalUrl.rfind("ws://", 0) != 0 && signalUrl.rfind("wss://", 0) != 0))
        throw std::invalid_argument("Invalid native room configuration");
    Close();
    if (!worker_) worker_ = std::make_unique<ConnectionWorker>();
    auto next = std::make_unique<Impl>();
    next->replayUploader = uploader;
    next->signalUrl = signalUrl;
    next->nativeUdpCapable = playerCount == 2 && (tag == "th09" || tag == "th10mp");
    if (next->nativeUdpCapable)
        next->signalUrl += signalUrl.find('?') == std::string::npos ? "?nativeUdp=1" : "&nativeUdp=1";
    if (playerCount == 2 && !preferTurn)
        next->signalUrl += next->signalUrl.find('?') == std::string::npos
            ? "?rtcStartup=1&rtcKeepPrimary=1" : "&rtcStartup=1&rtcKeepPrimary=1";
#ifdef RTC_HAS_LOCAL_TURN_RELAY
    if (playerCount == 2 && !preferTurn && (initialRoute.empty() || initialRoute == "auto"))
        next->signalUrl += "&rtcTurnOnDemand=1";
#endif
    if (playerCount == 2 && !preferTurn &&
        (initialRoute == "auto" || initialRoute == "direct" || initialRoute == "swarm" || initialRoute == "turn")) {
        next->manualRouteConfirmation = true;
        next->signalUrl += "&rtcRoute=";
        next->signalUrl += initialRoute;
    }
    next->manualRouteConfirmation |= tag == "th09";
    next->tag = std::move(tag);
    next->player = localPlayer;
    next->count = playerCount;
    next->preferTurn = preferTurn;
    next->retireTransport = [worker = worker_.get()](auto transport, auto adaptive) {
        worker->retireTransport(std::move(transport), std::move(adaptive));
    };
    worker_->begin(std::move(next));
    opening_ = true;
}

void NativeRoomTransport::ConnectUdp(bool host, std::string_view endpoint, std::string identity, std::uint32_t run)
{
    Close();
    udp_ = std::make_unique<NativeUdpTransport>(host, endpoint, std::move(identity), run);
}

void NativeRoomTransport::ConnectUdp(bool host, const NativeUdpPunchConfig &punch, std::string identity, std::uint32_t run)
{
    Close();
    udp_ = std::make_unique<NativeUdpTransport>(host, punch, std::move(identity), run);
}

std::uint32_t NativeRoomTransport::UdpRun() const
{
    return udp_ ? udp_->Run() : 0;
}

void NativeRoomTransport::Close()
{
    udp_.reset();
    opening_ = false;
    if (worker_) worker_->retire(std::move(impl_));
}

void NativeRoomTransport::Shutdown()
{
    Close();
    worker_.reset();
}

void NativeRoomTransport::ReleaseRelayPresence()
{
    if (!impl_ || !impl_->route || impl_->relayReleased) return;
    impl_->relayReleased = true;
    impl_->replacing = false;
    if (impl_->socket) impl_->socket->close();
}

bool NativeRoomTransport::ReportMatch(std::uint32_t start, std::uint32_t frames, unsigned winner, unsigned first, unsigned second)
{
    if (!impl_ || !impl_->reportMatch || !impl_->socket->isOpen()) return false;
    try {
        impl_->socket->send(Json{{"type", "th09-match"}, {"start", start}, {"frames", frames},
            {"winner", winner}, {"characters", Json::array({first, second})}}.dump());
        return true;
    } catch (const std::exception &) { return false; }
}

bool NativeRoomTransport::MatchReplayEnabled() const
{
    return impl_ && impl_->replayUploadEnabled;
}

void NativeRoomTransport::PublishMatchReplay(std::uint32_t start, std::vector<std::uint8_t> file, std::string origin)
{
    if (!MatchReplayEnabled() || origin.empty() || file.empty() || file.size() > 1024 * 1024) return;
    auto *upload = impl_->replayFor(start);
    if (!upload || !upload->file.empty()) return;
    upload->origin = std::move(origin);
    upload->file = std::move(file);
    impl_->uploadReplay();
}

void NativeRoomTransport::Pump()
{
    if (udp_) udp_->Pump();
    if (opening_) {
        impl_ = worker_->take();
        opening_ = !impl_;
    }
    if (impl_) impl_->pump();
}

void NativeRoomTransport::Impl::pump(const std::atomic_bool* cancelled)
{
    if (!error.empty()) return;
    auto &state = *this;
    if (relayReleased) {
        if (roomUdp) roomUdp->Pump();
        const auto *active = Gameplay();
        disconnected = !active || active->Failed() || active->Disconnected();
        return;
    }
    try {
        if (state.socket->isOpen()) {
            std::deque<std::string> receipts;
            {
                std::lock_guard<std::mutex> lock(state.replayReceipts->mutex);
                receipts.swap(state.replayReceipts->pending);
            }
            for (const auto &receipt : receipts) state.send({{"type", "th09-replay-saved"}, {"receipt", receipt}});
        }
        for (unsigned i = 0; i < 64; ++i) {
            const auto message = state.socket->receive();
            if (!message) break;
            if (auto *body = std::get_if<std::string>(&*message)) state.receive(Json::parse(*body), cancelled);
            if (!state.error.empty() || (cancelled && cancelled->load(std::memory_order_relaxed))) return;
        }
        if (state.nativeMode) return state.pumpNative();
        if (state.route && state.replaceCapable && (!state.replacing || state.replacementRequested))
            state.reconnectSignal();
        if (state.transport && state.socket->isOpen()) {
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
                    ready["rtcReplace"] = state.count == 2;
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
        if ((state.route || state.startupActive) && state.adaptive && !state.replacing)
            state.adaptive->Pump(state.adaptiveActive);
        const auto *active = state.Active();
        const bool adaptiveFailed = state.adaptive && state.adaptive->Failed();
        const bool silentStall = state.adaptive && state.adaptive->Stalled();
        const bool unhealthy = active && (active->Failed() || active->Disconnected() || adaptiveFailed || silentStall);
        if (state.startupActive && !state.socket->isClosed() && Clock::now() < state.deadline) {
            if (state.transport && state.transport->Failed() && !state.startupPrimaryFailed) {
                state.send({{"type", "rtc-startup-quality"}, {"serial", 0}, {"quality", nullptr}});
                state.startupPrimaryFailed = true;
            }
        } else if (state.replacing) {
            if ((!state.replacementRequested && (state.socket->isClosed() || unhealthy)) || Clock::now() >= state.deadline) {
                if (state.socket->isOpen()) state.send({{"type", "rtc-replace-failed"}, {"generation", state.generation}});
                state.error = "WebRTC transport replacement failed";
            }
        } else if (state.route && unhealthy && state.adaptive && state.adaptive->Recover()) {
            return;
        } else if (state.route && unhealthy && state.replaceCapable) {
            if (silentStall) std::fputs("RTC path stopped responding; requesting replacement\n", stderr);
            state.requestReplacement();
            state.replacing = state.replacementRequested = true;
            state.deadline = Clock::now() + std::chrono::seconds(17);
        } else if (active && (active->Failed() || adaptiveFailed)) {
            if (!state.route && state.socket->isOpen()) state.send({{"type", "rtc-failed"}});
            if (!state.route) std::fprintf(stderr, "ICE failed%s\n", active->ConnectionSummary().c_str());
            state.error = "WebRTC connection failed";
        } else if (!state.route && (state.socket->isClosed() || Clock::now() >= state.deadline)) {
            state.error = "The room did not establish a WebRTC connection";
        }
        if (state.route && !state.replacing && active && active->Disconnected() && !state.disconnected) {
            state.disconnected = true;
            if (state.socket->isOpen()) state.send({{"type", "peer-disconnected"}});
        }
    } catch (const std::exception &error) {
        state.error = error.what();
    }
    if (!state.error.empty()) std::fprintf(stderr, "%s\n", state.error.c_str());
}

const std::string &NativeRoomTransport::LastError() const
{
    static const std::string empty;
    return udp_ ? udp_->LastError() : impl_ ? impl_->error : empty;
}

NativeRoomTransport::Link NativeRoomTransport::LinkStatus() const
{
    if (udp_) return IsOpen() ? Link{udp_->UsesSwarm() ? Route::Swarm : Route::Udp,
        udp_->RoundTripMs(), 0, false, udp_->PacketLossPermille()} : Link{};
    if (Recovering()) return {Route::Reconnecting,{}};
    if (!IsOpen()) return {};
    if (impl_->roomUdp)
        return {impl_->roomUdp->UsesSwarm() ? Route::Swarm : Route::Nat4, impl_->roomUdp->RoundTripMs(),
            0, false, impl_->roomUdp->PacketLossPermille()};
    const bool live = impl_->adaptive && impl_->adaptive->HasLatencyProbes();
    const auto status = impl_->Active()->LinkStatus(!live);
    using Path = NativePeerTransport::Route;
    const bool swarm = impl_->adaptive ? impl_->adaptive->ActiveUsesSwarm() : impl_->swarmRoom;
    const Route route = status.route == Path::Relay ? (swarm ? Route::Swarm : Route::Turn) :
        status.route == Path::Nat4 ? Route::Nat4 : status.route == Path::Direct ? Route::Direct : Route::Connecting;
    const auto epoch = impl_->adaptive ? impl_->adaptive->ActivePathEpoch() : 0;
    return {route, live ? impl_->adaptive->ActiveRtt() : status.rttMs, (std::uint64_t(impl_->generation) << 32) | epoch,
            live && impl_->adaptive->ProbesUnanswered(), live ? impl_->adaptive->ActiveProbeLossPermille() : std::nullopt};
}

bool NativeRoomTransport::IsOpen() const
{
    if (udp_) return udp_->IsOpen();
    return impl_ && !Recovering() && impl_->open();
}

RouteSwitchStatus NativeRoomTransport::SwitchStatus() const
{
    return impl_ && impl_->route && !impl_->replacing && !impl_->disconnected && !Failed() && impl_->adaptive
        ? impl_->adaptive->SwitchStatus() : RouteSwitchStatus{};
}

bool NativeRoomTransport::ConfirmRouteSwitch()
{
    return impl_ && impl_->route && !impl_->replacing && !impl_->disconnected && !Failed() && impl_->adaptive &&
        impl_->adaptive->ConfirmOffer();
}

bool NativeRoomTransport::Failed() const { return !LastError().empty(); }

bool NativeRoomTransport::Recovering() const
{
    return impl_ && !Failed() && (impl_->replacing || (impl_->adaptive && impl_->adaptive->Recovering()));
}

void NativeRoomTransport::SetAdaptiveRouteActive(bool active)
{
    if (impl_) impl_->adaptiveActive = active;
}

bool NativeRoomTransport::Disconnected() const
{
    if (udp_) return udp_->Disconnected();
    return impl_ && impl_->route && (Failed() || impl_->disconnected);
}

bool NativeRoomTransport::SendTo(std::uint8_t player, const std::uint8_t *data, std::size_t size)
{
    if (udp_) return udp_->SendTo(player, data, size);
    return IsOpen() && impl_->Gameplay()->SendTo(player, data, size);
}

bool NativeRoomTransport::SendRepairTo(std::uint8_t player, const std::uint8_t *data, std::size_t size)
{
    if (udp_) return udp_->SendRepairTo(player, data, size);
    return IsOpen() && impl_->Gameplay()->SendRepairTo(player, data, size);
}

bool NativeRoomTransport::SendControl(const std::uint8_t *data, std::size_t size)
{
    if (udp_) return udp_->SendControl(data, size);
    return IsOpen() && (impl_->adaptive ? impl_->adaptive->SendControl(data, size) : impl_->Gameplay()->SendControl(data, size));
}

bool NativeRoomTransport::Poll(std::vector<std::uint8_t> *packet)
{
    if (udp_) return udp_->Poll(packet);
    return IsOpen() && (impl_->adaptive ? impl_->adaptive->Poll(packet) : impl_->Gameplay()->Poll(packet));
}

std::size_t NativeRoomTransport::BufferedAmount() const
{
    if (udp_) return udp_->BufferedAmount();
    return impl_ && impl_->Gameplay() ? impl_->Gameplay()->BufferedAmount() : 0;
}
}
