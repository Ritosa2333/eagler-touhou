#include "NativeRoomSession.hpp"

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
}

#ifndef EAGLER_ROOM_WEBRTC
std::unique_ptr<NativeRoomTransport::Impl> NativeRoomTransport::Impl::create(
    bool, bool, std::string_view, bool, std::string &)
{
    return std::make_unique<Impl>();
}
#endif

void NativeRoomTransport::Impl::openSignal()
{
    socket = std::make_unique<NativeRoomSocket>(signalUrl);
}

void NativeRoomTransport::Impl::send(const Json &message)
{
    try {
        socket->Send(message.dump());
    } catch (const std::runtime_error &) {
        // The receive thread can close signaling between isOpen and send.
        // An established route either reopens signaling or fails recovery.
        if (!route || !replaceCapable || socket->IsOpen()) throw;
    }
}

bool NativeRoomTransport::Impl::sendService(const std::string &message)
{
    if (!socket->IsOpen()) return false;
    try { socket->Send(message); return true; }
    catch (const std::exception &) { return false; }
}

void NativeRoomTransport::Impl::reconnectSignal()
{
    const auto now = Clock::now();
    if (!socket->IsClosed()) return;
    if (nextSignalAttempt == Clock::time_point{}) {
        nextSignalAttempt = now + signalRetry;
        return;
    }
    if (now < nextSignalAttempt) return;
    socket->Reconnect();
    nextSignalAttempt = now + signalRetry;
    signalRetry = (std::min)(signalRetry * 2, std::chrono::milliseconds(1500));
}

std::unique_ptr<NativeUdpTransport> NativeRoomTransport::Impl::openNative(const Json &message)
{
    const auto identity = tag + ":" + message.at("roomKey").get<std::string>();
    const auto runNumber = message.at("runNumber").get<std::uint32_t>();
    if (message.contains("rendezvous")) {
        const NativeUdpPunchConfig punch{message.at("rendezvous").get<std::string>(),
            message.at("roomKey").get<std::string>(), {}, {}, message.at("registration").get<std::string>()};
        return std::make_unique<NativeUdpTransport>(player == 0, punch, identity, runNumber);
    }
    NativeUdpSwarmGrant grant{message.at("address").get<std::string>(),
        message.at("code").get<std::uint32_t>(), message.at("peer").get<std::string>()};
    return std::make_unique<NativeUdpTransport>(player == 0, std::move(grant), identity, runNumber);
}

void NativeRoomTransport::Impl::nativeSignal(const Json &message, const std::string &type)
{
    if (!nativeUdpCapable || Active() || route) return;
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
    if (service) service->Negotiated(message);
    try {
        roomUdp = openNative(message);
    } catch (const std::exception &error) {
        std::fprintf(stderr, "Native UDP setup: %s\n", error.what());
        nativeFailed = true;
        send({{"type", "native-udp-failed"}});
    }
}

void NativeRoomTransport::Impl::manualSignal(const Json &message, const std::string &type)
{
    if (!nativeMode || !route || !roomUdp || disconnected || relayReleased) return;
    const auto worker = [&]() -> std::int64_t {
        const auto &id = message.at("worker");
        return id.is_null() ? Routes::direct : id.get<std::int64_t>();
    };
    if (type == "udp-routes") {
        routes.choices.clear();
        if (message.value("direct", false)) routes.choices.push_back(Routes::direct);
        for (const auto &value : message.at("workers")) {
            if (value.is_number_unsigned() && routes.choices.size() < 25)
                routes.choices.push_back(value.get<std::int64_t>());
        }
        // A list queued before the handoff can arrive after the peer's UDP
        // marker. Only the initial path needs its worker from signaling.
        if (!revision) routes.current = worker();
        return;
    }
    if (type == "udp-switch-rejected") {
        if (!routes.busy) {
            routes.result = Routes::Result::Busy;
            ++routes.notice;
        }
        return;
    }
    const auto id = message.value("id", 0u);
    if (!id) return;
    if (type == "udp-switch-start") {
        // A new offer may already be queued on resume. The old route
        // gets its final pump below, but only blocks offers until its deadline.
        const auto now = Clock::now();
        if (routes.busy || (draining && now < drainUntil)) {
            sendService(Json{{"type","udp-switch-failed"},{"id",id}}.dump());
            return;
        }
        attempt = id;
        target = worker();
        routes.initiator = message.at("player").get<unsigned>();
        routes.busy = true;
        switchDeadline = now + std::chrono::seconds(12);
        return;
    }
    if (id != attempt || !routes.busy) return;
    if (type == "udp-switch-commit" || type == "udp-switch-abort") {
        finishSwitch(type == "udp-switch-commit" && prepared);
        return;
    }
    try {
        if (type == "udp-switch-prepare" && !candidate) {
            // Each path has a fresh room key. The agreed game run must survive
            // both the signaling offer and the host's ENet handshake.
            if (message.at("runNumber") != roomUdp->Run()) return finishSwitch(false);
            candidate = openNative(message);
        }
        if (type == "udp-switch-peer" && candidate)
            candidate->SetPunchPeer(message.at("endpoint").get<std::string>());
    } catch (const std::exception &) {
        finishSwitch(false);
    }
}

void NativeRoomTransport::Impl::finishSwitch(bool commit)
{
    if (commit && candidate && candidate->IsOpen()) {
        routes.previousMs = roomUdp->RoundTripMs();
        routes.nextMs = candidate->RoundTripMs();
        roomUdp->FinishSending();
        draining = std::move(roomUdp);
        drainUntil = Clock::now() + std::chrono::seconds(5);
        roomUdp = std::move(candidate);
        if (waitOnInputLoss) roomUdp->RetainWhileWaiting();
        routes.current = target;
        ++revision;
        routes.result = Routes::Result::Switched;
    } else {
        sendService(Json{{"type","udp-switch-failed"},{"id",attempt}}.dump());
        candidate.reset();
        routes.result = Routes::Result::Failed;
    }
    ++routes.notice;
    routes.busy = prepared = false;
    attempt = 0;
}

void NativeRoomTransport::Impl::pumpSwitch()
{
    if (draining) {
        draining->Pump();
        if (Clock::now() >= drainUntil) draining.reset();
    }
    if (!routes.busy) return;
    if (candidate) {
        candidate->Pump();
        if (candidate->Failed() || candidate->Disconnected()) return finishSwitch(false);
        if (!prepared && candidate->IsOpen()) {
            if (candidate->Run() != roomUdp->Run()) return finishSwitch(false);
            if (!sendService(Json{{"type","udp-switch-ready"},{"id",attempt}}.dump()))
                return finishSwitch(false);
            prepared = true;
        }
        // The peer sends this ordered marker only after committing. Waiting for
        // a stalled WebSocket to close can outlast the old path's drain window.
        if (prepared && roomUdp->PeerFinished()) return finishSwitch(true);
    }
    if (Clock::now() >= switchDeadline || (!prepared && !socket->IsOpen())) finishSwitch(false);
}

void NativeRoomTransport::Impl::pumpNative()
{
    if (roomUdp) roomUdp->Pump();
    if (route) pumpSwitch();
    if (roomUdp && !nativeFailed && (roomUdp->Failed() || roomUdp->Disconnected())) {
        nativeFailed = true;
        if (!route && socket->IsOpen()) send({{"type", "native-udp-failed"}});
        if (route) {
            disconnected = true;
            peerDisconnected = roomUdp->Disconnected() && !roomUdp->Failed();
            if (socket->IsOpen()) send({{"type", "peer-disconnected"}});
            error = roomUdp->LastError().empty() ? "Native UDP peer disconnected" : roomUdp->LastError();
        }
    } else if (!ready && !nativeFailed && roomUdp && roomUdp->IsOpen()) {
        ready = true;
        send({{"type", "native-udp-ready"}, {"path", roomUdp->UsesSwarm() ? "swarm" : "direct"}});
    }
    if (!route && (socket->IsClosed() || Clock::now() >= deadline))
        error = "The room did not establish a native UDP connection";
}

void NativeRoomTransport::Impl::receive(const Json &message, const std::atomic_bool* cancelled)
{
    const auto type = message.value("type", "");
    if (type == "error" || type == "route-error") {
        error = message.value("error", "The room rejected the connection");
    } else if (type == "native-udp-start" || type == "native-udp-peer" || type == "native-udp-swarm") {
        nativeSignal(message, type);
    } else if (type == "udp-routes" || type.rfind("udp-switch-", 0) == 0) {
        manualSignal(message, type);
    } else if (type == "route" && nativeMode) {
        route = message.value("mode", "") == "native-udp" && ready;
        if (!route) error = message.value("reason", "The room did not select native UDP");
        else if (waitOnInputLoss && roomUdp) roomUdp->RetainWhileWaiting();
    } else if (type == "peer-disconnected") {
        error = "The remote player disconnected";
        disconnected = true;
        peerDisconnected = true;
    } else {
        receiveRoute(message, type, cancelled);
    }
}

void NativeRoomTransport::Impl::receiveRoute(const Json &message, const std::string &type, const std::atomic_bool *)
{
    if (type == "peers" || type == "route")
        error = message.value("reason", "This room requires a WebRTC-enabled build");
    else if (service)
        service->Receive(message);
}

void NativeRoomTransport::Impl::pumpRoute()
{
    if (socket->IsClosed() || Clock::now() >= deadline)
        error = "The room did not establish a native UDP connection";
}

void NativeRoomTransport::Impl::close()
{
    if (!socket) return;
    if (route && !relayReleased && !disconnected && socket->IsOpen()) {
        try { socket->Send(Json{{"type", "peer-disconnected"}}.dump()); }
        catch (const std::exception &) {}
    }
    socket.reset();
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

    void retireTransport(std::unique_ptr<Impl::Retired> transport)
    {
        {
            std::lock_guard lock(mutex);
            retiredTransports.push_back(std::move(transport));
        }
        wake.notify_one();
    }

    std::unique_ptr<Impl> take()
    {
        std::unique_lock lock(mutex, std::try_to_lock);
        return lock ? std::move(result) : nullptr;
    }

private:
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
            std::deque<std::unique_ptr<Impl::Retired>> closingTransports;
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
    std::deque<std::unique_ptr<Impl::Retired>> retiredTransports;
    bool stop = false;
    std::thread thread;
};

NativeRoomTransport::NativeRoomTransport() = default;
NativeRoomTransport::~NativeRoomTransport() { Shutdown(); }

void NativeRoomTransport::Connect(const std::string &signalUrl, std::string tag,
                                  std::uint8_t localPlayer, std::uint8_t playerCount, bool preferTurn,
                                  std::string_view initialRoute, RoomCapabilities capabilities,
                                  std::shared_ptr<RoomService> service)
{
    if (localPlayer >= playerCount || playerCount < 2
        || (signalUrl.rfind("ws://", 0) != 0 && signalUrl.rfind("wss://", 0) != 0))
        throw std::invalid_argument("Invalid native room configuration");
    Close();
    if (!worker_) worker_ = std::make_unique<ConnectionWorker>();
    std::string url = signalUrl;
    const bool nativeUdp = playerCount == 2 && capabilities.nativeUdp;
#ifndef EAGLER_ROOM_WEBRTC
    if (!nativeUdp) throw std::invalid_argument("This build requires a two-player native UDP room");
#endif
    if (nativeUdp) {
        url += url.find('?') == std::string::npos ? "?nativeUdp=1" : "&nativeUdp=1";
        url += "&udpSwitch=1";
    }
    auto next = Impl::create(playerCount == 2 && !capabilities.singleOrderedChannel, preferTurn, initialRoute,
                             capabilities.manualRouteConfirmation, url);
    next->singleOrderedChannel = capabilities.singleOrderedChannel;
    next->waitOnInputLoss = capabilities.waitOnInputLoss;
    if (playerCount == 3 && capabilities.waitOnInputLoss)
        url += url.find('?') == std::string::npos ? "?rtcWaitReconnect=1" : "&rtcWaitReconnect=1";
    next->signalUrl = std::move(url);
    next->nativeUdpCapable = nativeUdp;
    next->service = std::move(service);
    next->tag = std::move(tag);
    next->player = localPlayer;
    next->count = playerCount;
    next->retire = [worker = worker_.get()](auto retired) {
        worker->retireTransport(std::move(retired));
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
    if (impl_->socket) impl_->socket->Close();
}

bool NativeRoomTransport::SendServiceMessage(const RoomService &source, const std::string &message)
{
    return impl_ && impl_->service.get() == &source && !impl_->relayReleased && impl_->sendService(message);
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
        if (draining || routes.busy) pumpSwitch();
        const auto *active = Gameplay();
        disconnected = !active || active->Failed() || active->Disconnected();
        peerDisconnected = active && !active->Failed() && active->Disconnected();
        return;
    }
    try {
        if (service && socket->IsOpen())
            service->Flush([this](const Json &message) { return sendService(message.dump()); });
        for (unsigned i = 0; i < 64; ++i) {
            const auto message = state.socket->Receive();
            if (!message) break;
            if (auto *body = std::get_if<std::string>(&*message)) state.receive(Json::parse(*body), cancelled);
            if (!state.error.empty() || (cancelled && cancelled->load(std::memory_order_relaxed))) return;
        }
        if (state.nativeMode) return state.pumpNative();
        state.pumpRoute();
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

NativeRoomTransport::Link NativeRoomTransport::LinkStatus(std::uint8_t remote) const
{
    if (impl_ && (remote >= impl_->count || remote == impl_->player)) return {};
    if (udp_) return IsOpen() ? Link{udp_->UsesSwarm() ? Route::Swarm : Route::Udp,
        udp_->RoundTripMs(), 0, false, udp_->PacketLossPermille()} : Link{};
    if (Recovering()) return {Route::Reconnecting,{}};
    if (!IsOpen()) return {};
    if (impl_->roomUdp)
        return {impl_->roomUdp->UsesSwarm() ? Route::Swarm : Route::Nat4, impl_->roomUdp->RoundTripMs(),
            impl_->revision, false, impl_->roomUdp->PacketLossPermille()};
    return impl_->link(remote);
}

bool NativeRoomTransport::IsOpen() const
{
    if (udp_) return udp_->IsOpen();
    return impl_ && !Recovering() && impl_->open();
}

const NativeRoomTransport::Routes *NativeRoomTransport::ManualRoutes(std::uint8_t remote) const
{
    if (!IsOpen() || !impl_ || !impl_->roomUdp || impl_->relayReleased ||
        !impl_->socket->IsOpen() || remote >= impl_->count || remote == impl_->player ||
        impl_->routes.choices.empty()) return nullptr;
    return &impl_->routes;
}

void NativeRoomTransport::RefreshRoutes(std::uint8_t remote)
{
    if (ManualRoutes(remote)) impl_->sendService(R"({"type":"udp-routes"})");
}

bool NativeRoomTransport::SelectRoute(std::uint8_t remote, std::int64_t worker)
{
    const auto *routes = ManualRoutes(remote);
    if (!routes || routes->busy || routes->current == worker ||
        std::find(routes->choices.begin(), routes->choices.end(), worker) == routes->choices.end()) return false;
    return impl_->sendService(Json{{"type","udp-switch"},
        {"worker",worker == Routes::direct ? Json(nullptr) : Json(worker)}}.dump());
}

RouteSwitchStatus NativeRoomTransport::SwitchStatus() const
{
    return impl_ && impl_->route && !impl_->replacing && !impl_->disconnected && !Failed()
        ? impl_->switchStatus() : RouteSwitchStatus{};
}

bool NativeRoomTransport::ConfirmRouteSwitch()
{
    return impl_ && impl_->route && !impl_->replacing && !impl_->disconnected && !Failed() && impl_->confirm();
}

bool NativeRoomTransport::Failed() const { return !LastError().empty(); }

bool NativeRoomTransport::Recovering() const
{
    return impl_ && !Failed() && (impl_->replacing || impl_->recovering());
}

void NativeRoomTransport::SetAdaptiveRouteActive(bool active)
{
    if (impl_) impl_->setActive(active);
}

bool NativeRoomTransport::Disconnected() const
{
    if (udp_) return udp_->Disconnected();
    return impl_ && impl_->route && (Failed() || impl_->disconnected);
}

bool NativeRoomTransport::PeerDisconnected() const
{
    if (udp_) return udp_->Disconnected() && !udp_->Failed();
    return impl_ && impl_->peerDisconnected;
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
    return IsOpen() && impl_->sendControl(data, size);
}

bool NativeRoomTransport::Poll(std::vector<std::uint8_t> *packet)
{
    if (udp_) return udp_->Poll(packet);
    if (!IsOpen()) return false;
    // Drain old ordered traffic before new control packets. Fresh gameplay
    // inputs can still advance while the last reliable packet is in flight.
    if (auto *old = impl_->draining.get(); old && old->IsOpen() && !old->FinishedReceiving()) {
        if (old->Poll(packet)) return true;
        return impl_->roomUdp->PollInput(packet);
    }
    return impl_->poll(packet);
}

std::size_t NativeRoomTransport::BufferedAmount() const
{
    if (udp_) return udp_->BufferedAmount();
    return impl_ && impl_->Gameplay() ? impl_->Gameplay()->BufferedAmount() : 0;
}
}
