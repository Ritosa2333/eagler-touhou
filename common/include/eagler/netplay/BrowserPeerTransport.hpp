#pragma once

#include <eagler/netplay/PeerTransport.hpp>
#include "TransportProfile.hpp"

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace Netplay
{
// Browser-only transport which races a WebRTC DataChannel mesh against the
// existing WebSocket relay. ICE may resolve the RTC path directly or through
// TURN; the game transport does not care which candidate pair won. A small
// signaling barrier selects exactly one route before frame zero, so
// rollback/session code never sees a mixed RTC/WebSocket path.
// Capable peers subsequently compare a low-rate TURN standby with the current
// RTC path. A route handover preserves native session/input identity and adds
// bounded cross-path ordering and replay for reliable control messages.
class BrowserPeerTransport : public PeerTransport
{
public:
    explicit BrowserPeerTransport(TransportProfile profile) : profile_(profile) {}
    ~BrowserPeerTransport() override;

    BrowserPeerTransport(const BrowserPeerTransport &) = delete;
    BrowserPeerTransport &operator=(const BrowserPeerTransport &) = delete;

    // Set only by an adapter that publishes complete stage initializers. P1
    // retains its optional relay lane even before the first viewer arrives.
    bool Connect(const char *relayUrl, std::uint8_t localPlayer, std::uint8_t playerCount,
                 bool stageSpectatorHistory = false);
    bool ConnectSpectator(const char *relayUrl, const char *spectatorId,
                          std::uint8_t playerCount, bool stageSpectatorHistory = false);
    void Close();
    // Leave the relay's run (signaling + relay lane) once the gameplay
    // session is complete, while the RTC data channels stay open. The relay
    // sees this seat finish without any peer losing its final inputs. No
    // signaling reconnect follows; relay-routed gameplay is unaffected.
    void ReleaseRelayPresence();
    bool IsOpen() const override;
    bool Failed() const override;
    bool Recovering() const override;
    bool Disconnected() const override;
    bool CalibrationSuspended() const override;
    // Per-frame input/ACK traffic: unordered and non-retransmitting on RTC.
    bool Send(const std::uint8_t *data, std::size_t size);
    // Peer-relative input packets carry that peer's ACK and frame-advantage
    // estimate. RTC sends directly to one DataChannel; relay mode uses the
    // relay's small transport envelope and delivers the unchanged payload.
    bool SendTo(std::uint8_t peer, const std::uint8_t *data, std::size_t size) override;
    // Rare reliable duplicate of an already-captured input packet. This is
    // intentionally RTC-control-only: it repairs a stalled fast input lane
    // without converting the normal input path into a reliable stream. Repair
    // failure never takes ownership of overall transport health.
    bool SendRepairTo(std::uint8_t peer, const std::uint8_t *data, std::size_t size) override;
    // Session/control traffic: reliable and ordered on RTC.
    bool SendControl(const std::uint8_t *data, std::size_t size) override;
    // Best-effort, relay-only confirmed input stream. Failure is deliberately
    // isolated from gameplay transport health.
    bool SendSpectator(const std::uint8_t *data, std::size_t size);
    // Ordered upload metadata separates native retries on one player transport.
    void BeginSpectatorSession(std::uint64_t sessionId, std::uint32_t seed);
    // A new source session or recovered receiver rebuilds from its Replay entry.
    bool TakeSpectatorSession(std::uint64_t *sessionId, std::uint32_t *seed);
    bool HasSpectators() const;
    // Optional output only: -1 unavailable/stopped, 0 connecting, 1 open.
    // SendSpectator separately enforces actual socket backpressure.
    int SpectatorState() const;
    // Terminal for this run; notify viewers without closing player transports.
    // Graceful completion queues the stop marker on the same reliable relay
    // stream as the final frames. Failure keeps the immediate signaling path.
    void StopSpectators(bool graceful = false);
    // One completed, title-encoded Replay. Optional output never owns gameplay.
    static void ShareSpectatorReplay(const std::uint8_t*,std::size_t,bool extended=false);
    bool Poll(std::vector<std::uint8_t> *packet) override;
    // The channel supplies the remote seat. Relay and spectator data return -1.
    bool Poll(std::vector<std::uint8_t> *packet, int *rtcPeer);
    std::size_t BufferedAmount() const override;
    // Read-only RTC lane diagnostics; relay bytes remain in BufferedAmount.
    std::size_t BufferedInputAmount() const;
    std::size_t BufferedControlAmount() const;
    const std::string &LastError() const;
    const char *Mode() const;

private:
    TransportProfile profile_;
    mutable std::string lastError_;
};
} // namespace Netplay
