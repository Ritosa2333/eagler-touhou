#pragma once

#include "PeerTransport.hpp"

#include <cstddef>
#include <cstdint>
#include <functional>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <variant>
#include <vector>

namespace Netplay
{
class NativeUdpTransport;

// Room signaling and spectator messages keep their application-owned format.
// Destruction releases polling, including a full unread receive queue.
class NativeRoomSocket final
{
public:
    using Binary = std::vector<std::byte>;
    using Message = std::variant<Binary, std::string>;

    explicit NativeRoomSocket(const std::string &url);
    ~NativeRoomSocket();
    bool IsOpen() const;
    bool IsClosed() const;
    // Request the close handshake. Destruction also releases unread messages.
    void Close();
    void Send(std::string message);
    void Send(const std::uint8_t *data, std::size_t size);
    std::optional<Message> Receive();
    std::size_t BufferedAmount() const;
    std::size_t AvailableAmount() const;

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

// The socket outlives this sender. Destruction cancels queued work and joins
// the worker before the caller closes the socket. A rejected enqueue leaves
// its argument intact so the caller can retry in the original order.
class NativeSpectatorSender final
{
public:
    explicit NativeSpectatorSender(NativeRoomSocket &socket);
    ~NativeSpectatorSender();
    bool Enqueue(std::vector<std::uint8_t> &&packet, bool terminal = false);
    bool Enqueue(std::string &&message);
    bool Failed() const;
    bool Pending() const;

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

struct RouteSwitchStatus {
    const char *from = nullptr;
    const char *to = nullptr;
    int fromMs = -1;
    int toMs = -1;
    bool switching = false;
};

struct MatchReplayUpload {
    std::string origin, token;
    std::int64_t expiresAt = 0;
    std::vector<std::uint8_t> file;
    // The receipt channel belongs to the original room and outlives its close.
    std::function<void(std::string)> onReceipt;
};

// Runs on the connection or game thread; the host takes ownership of the job.
using MatchReplayUploader = void (*)(MatchReplayUpload) noexcept;

class NativeRoomTransport final : public PeerTransport
{
public:
    NativeRoomTransport();
    ~NativeRoomTransport() override;

    // signalUrl is the room's player URL with signal=1. The worker owns initial
    // signaling and teardown. Pump adopts the ready route on the game thread.
    void Connect(const std::string &signalUrl, std::string tag, std::uint8_t localPlayer,
                 std::uint8_t playerCount, bool preferTurn = false);
    void Connect(const std::string &signalUrl, std::string tag, std::uint8_t localPlayer,
                 std::uint8_t playerCount, bool preferTurn, std::string_view initialRoute);
    void Connect(const std::string &signalUrl, std::string tag, std::uint8_t localPlayer,
                 std::uint8_t playerCount, bool preferTurn, std::string_view initialRoute,
                 MatchReplayUploader uploader);
    void ConnectUdp(bool host, std::string_view endpoint, std::string identity, std::uint32_t run);
    std::uint32_t UdpRun() const;
    void Close();
    // Join the connection worker before shutting down the native platform SDK.
    void Shutdown();
    void ReleaseRelayPresence();
    void Pump();
    void SetAdaptiveRouteActive(bool active);

    enum class Route { Connecting, Reconnecting, Direct, Nat4, Swarm, Turn, Udp };
    struct Link {
        Route route = Route::Connecting;
        std::optional<unsigned> rttMs;
        std::uint64_t revision = 0;
        bool probesUnanswered = false;
    };
    Link LinkStatus() const;
    RouteSwitchStatus SwitchStatus() const;
    bool ConfirmRouteSwitch();
    bool ReportMatch(std::uint32_t start, std::uint32_t frames, unsigned winner, unsigned first, unsigned second);
    bool MatchReplayEnabled() const;
    void PublishMatchReplay(std::uint32_t start, std::vector<std::uint8_t> file, std::string origin);
    const std::string &LastError() const;

    bool IsOpen() const override;
    bool Failed() const override;
    bool Recovering() const override;
    bool Disconnected() const override;
    bool SendTo(std::uint8_t player, const std::uint8_t *data, std::size_t size) override;
    bool SendRepairTo(std::uint8_t player, const std::uint8_t *data, std::size_t size) override;
    bool SendControl(const std::uint8_t *data, std::size_t size) override;
    bool Poll(std::vector<std::uint8_t> *packet) override;
    std::size_t BufferedAmount() const override;

private:
    struct Impl;
    struct ConnectionWorker;
    std::unique_ptr<Impl> impl_;
    std::unique_ptr<ConnectionWorker> worker_;
    std::unique_ptr<NativeUdpTransport> udp_;
    bool opening_ = false;
};
}
