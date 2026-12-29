#pragma once

#include <eagler/netplay/NativeRoomTransport.hpp>
#include <eagler/netplay/NativeRoomSocket.hpp>
#include <eagler/netplay/NativeUdpTransport.hpp>
#include <eagler/netplay/RoomService.hpp>
#include <nlohmann/json.hpp>

#include <atomic>
#include <chrono>
#include <functional>

namespace Netplay
{
// The connection worker owns a session until take(). Only its new owner pumps it.
struct NativeRoomTransport::Impl
{
    using Json = nlohmann::json;
    using Clock = std::chrono::steady_clock;
    struct Rtc;
    struct Retired { virtual ~Retired() = default; };
    std::function<void(std::unique_ptr<Retired>)> retire;
    virtual ~Impl() = default;
    static std::unique_ptr<Impl> create(bool pair, bool preferTurn, std::string_view initialRoute,
                                        bool manualConfirmation, std::string &url);

    bool open() const {
        return route && error.empty() && !replacing && Gameplay() && Gameplay()->IsOpen();
    }

    void pump(const std::atomic_bool* cancelled = nullptr);
    void close();

    std::string signalUrl;
    std::unique_ptr<NativeRoomSocket> socket;
    bool relayReleased = false;
    bool singleOrderedChannel = false;
    bool waitOnInputLoss = false;
    std::unique_ptr<NativeUdpTransport> roomUdp;
    bool nativeUdpCapable = false, nativeMode = false, nativeFailed = false;
    Routes routes;
    std::unique_ptr<NativeUdpTransport> candidate, draining;
    Clock::time_point switchDeadline{}, drainUntil{};
    std::int64_t target = Routes::direct;
    std::uint64_t revision = 0;
    unsigned attempt = 0;
    bool prepared = false;
    void manualSignal(const Json &message, const std::string &type);
    void pumpSwitch();
    void finishSwitch(bool commit);
    std::string tag;
    std::uint8_t player = 0;
    std::uint8_t count = 0;
    bool ready = false;
    std::shared_ptr<RoomService> service;
    bool route = false;
    bool disconnected = false;
    bool peerDisconnected = false;
    bool replaceCapable = false;
    bool replacing = false;
    std::string error;
    Clock::time_point deadline = Clock::now() + std::chrono::seconds(45);
    Clock::time_point nextSignalAttempt{};
    std::chrono::milliseconds signalRetry{500};

    void openSignal();
    void reconnectSignal();
    void send(const Json &message);
    bool sendService(const std::string &message);
    std::unique_ptr<NativeUdpTransport> openNative(const Json &message);
    void nativeSignal(const Json &message, const std::string &type);
    void pumpNative();
    void receive(const Json &message, const std::atomic_bool *cancelled);
    virtual void receiveRoute(const Json &message, const std::string &type, const std::atomic_bool *);
    virtual void pumpRoute();
    virtual PeerTransport *Active() const { return nullptr; }
    virtual Link link(std::uint8_t) const { return {}; }
    virtual RouteSwitchStatus switchStatus() const { return {}; }
    virtual bool confirm() { return false; }
    virtual bool recovering() const { return false; }
    virtual void setActive(bool) {}
    virtual bool sendControl(const std::uint8_t *data, std::size_t size) { return Gameplay()->SendControl(data, size); }
    virtual bool poll(std::vector<std::uint8_t> *packet) { return Gameplay()->Poll(packet); }
    PeerTransport *Gameplay() const { return roomUdp ? static_cast<PeerTransport *>(roomUdp.get()) : Active(); }
};
}
