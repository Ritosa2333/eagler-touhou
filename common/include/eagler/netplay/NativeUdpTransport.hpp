#pragma once

#include <eagler/netplay/PeerTransport.hpp>

#include <chrono>
#include <deque>
#include <memory>
#include <optional>
#include <string>
#include <string_view>

struct _ENetHost;
struct _ENetPeer;

namespace Netplay
{
struct NativeUdpSwarmGrant
{
    std::string address;
    std::uint32_t code;
    std::string peer;
};

struct NativeUdpPunchConfig
{
    std::string rendezvous;
    std::string roomKey;
    std::string localAddress;
    std::optional<NativeUdpSwarmGrant> swarm;
    std::string registration;
};

// A two-player ENet link. Both callers supply the same title and build identity.
// Only the host binds a user-selected port. Pump and all sends run on the owner thread.
class NativeUdpTransport final : public PeerTransport
{
public:
    NativeUdpTransport(bool host, std::string_view endpoint, std::string identity, std::uint32_t run);
    NativeUdpTransport(bool host, const NativeUdpPunchConfig &punch, std::string identity, std::uint32_t run);
    NativeUdpTransport(bool host, NativeUdpSwarmGrant swarm, std::string identity, std::uint32_t run);
    ~NativeUdpTransport() override;

    void Pump();
    void SetPunchPeer(std::string_view endpoint);
    void FallBackToSwarm(NativeUdpSwarmGrant grant);
    bool UsesSwarm() const { return bool(swarm_); }
    // Only for an already negotiated, interactive room route.
    void RetainWhileWaiting();
    bool FinishSending();
    bool PollInput(std::vector<std::uint8_t> *packet);
    bool FinishedReceiving() const { return finished_ && incoming_.empty(); }
    bool PeerFinished() const { return finished_; }
    std::uint32_t Run() const { return run_; }
    std::optional<unsigned> RoundTripMs() const;
    std::optional<unsigned> PacketLossPermille() const;
    const std::string &LastError() const { return error_; }

    bool IsOpen() const override { return ready_ && peer_ && !Failed(); }
    bool Failed() const override { return !error_.empty(); }
    bool Disconnected() const override { return ready_ && !peer_; }
    bool SendTo(std::uint8_t peer, const std::uint8_t *data, std::size_t size) override;
    bool SendRepairTo(std::uint8_t peer, const std::uint8_t *data, std::size_t size) override;
    bool SendControl(const std::uint8_t *data, std::size_t size) override;
    bool Poll(std::vector<std::uint8_t> *packet) override;
    std::size_t BufferedAmount() const override { return outgoingBytes_; }

private:
    struct Punch;
    NativeUdpTransport(bool host, std::string_view endpoint, std::string identity, std::uint32_t run, bool ephemeral);
    struct Swarm;
    void BeginEnet(std::uint32_t address, std::uint16_t port);
    void PumpPunch();
    void UseSwarm();
    bool Send(std::uint8_t channel, const std::uint8_t *data, std::size_t size);
    void RejectPeer();

    std::size_t outgoingBytes_ = 0;
    std::unique_ptr<_ENetHost, void (*)(_ENetHost *)> socket_;
    std::unique_ptr<Punch> punch_;
    std::unique_ptr<Swarm> swarm_;
    std::optional<NativeUdpSwarmGrant> standbySwarm_;
    std::chrono::steady_clock::time_point punchDeadline_{};
    std::uint32_t punchPeerAddress_ = 0;
    std::uint16_t punchPeerPort_ = 0;
    _ENetPeer *peer_ = nullptr;
    struct Packet {
        std::vector<std::uint8_t> bytes;
        bool input;
    };
    std::deque<Packet> incoming_;
    std::string identity_, error_;
    std::uint32_t run_, helloSentAt_ = 0;
    std::uint32_t initialLossEpoch_ = 0;
    bool host_, ready_ = false, finished_ = false;
};
}
