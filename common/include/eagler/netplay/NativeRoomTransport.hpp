#pragma once

#include "PeerTransport.hpp"
#include "TransportProfile.hpp"

#include <cstddef>
#include <cstdint>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace Netplay
{
class NativeUdpTransport;
struct NativeUdpPunchConfig;

struct RouteSwitchStatus {
    const char *from = nullptr;
    const char *to = nullptr;
    int fromMs = -1;
    int toMs = -1;
    bool switching = false;
};

struct RoomService;

class NativeRoomTransport final : public PeerTransport
{
public:
    NativeRoomTransport();
    ~NativeRoomTransport() override;

    // signalUrl is the room's player URL with signal=1. The worker owns initial
    // signaling and teardown. Pump adopts the ready route on the game thread.
    void Connect(const std::string &signalUrl, std::string tag, std::uint8_t localPlayer,
                 std::uint8_t playerCount, bool preferTurn = false, std::string_view initialRoute = {},
                 RoomCapabilities capabilities = {}, std::shared_ptr<RoomService> service = {});
    bool SendServiceMessage(const RoomService &source, const std::string &message);
    void ConnectUdp(bool host, std::string_view endpoint, std::string identity, std::uint32_t run);
    void ConnectUdp(bool host, const NativeUdpPunchConfig &punch, std::string identity, std::uint32_t run);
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
        std::optional<unsigned> lossPermille;
    };
    Link LinkStatus(std::uint8_t remote) const;
    struct Routes {
        // -1 is the direct N4 path. Zero is a valid Swarm worker ID.
        static constexpr std::int64_t direct = -1;
        std::int64_t current = direct;
        std::vector<std::int64_t> choices;
        bool busy = false;
        enum class Result { None, Switched, Failed, Busy };
        Result result = Result::None;
        unsigned initiator = 0;
        std::optional<unsigned> previousMs, nextMs;
        std::uint64_t notice = 0;
    };
    const Routes *ManualRoutes(std::uint8_t remote) const;
    void RefreshRoutes(std::uint8_t remote);
    bool SelectRoute(std::uint8_t remote, std::int64_t worker);
    RouteSwitchStatus SwitchStatus() const;
    bool ConfirmRouteSwitch();
    const std::string &LastError() const;

    bool IsOpen() const override;
    bool Failed() const override;
    bool Recovering() const override;
    bool Disconnected() const override;
    // Distinguishes a lost peer from signaling, handshake and local transport errors.
    bool PeerDisconnected() const;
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
