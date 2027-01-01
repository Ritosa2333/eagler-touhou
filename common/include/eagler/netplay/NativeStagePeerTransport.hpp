#pragma once

#include "NativeRoomTransport.hpp"
#include "NativeRoomSocket.hpp"

#include <chrono>
#include <deque>

namespace Netplay {

// Native room transport for games that publish the shared stage history.
// ICE and route negotiation belong to NativeRoomTransport. The stage stream
// is optional for players and has independent flow control.
class NativeStagePeerTransport final : public PeerTransport {
public:
    explicit NativeStagePeerTransport(const TransportProfile& profile)
        : NativeStagePeerTransport(profile.nativeTag, profile.room) {}
    explicit NativeStagePeerTransport(std::string tag, RoomCapabilities capabilities = {});
    ~NativeStagePeerTransport() override;

    bool Connect(const char* relay,std::uint8_t seat,std::uint8_t count,bool stageHistory);
    // A launcher room can offer local wait controls that a direct connection
    // lacks. This choice belongs to one connection, never the next run.
    bool Connect(const char* relay,std::uint8_t seat,std::uint8_t count,bool stageHistory,
                 RoomCapabilities capabilities);
    bool ConnectSpectator(const char* relay,const char* viewer,std::uint8_t count,bool stageHistory);
    void Pump();
    // Report the live player session before pumping its route.
    void SetAdaptiveRouteActive(bool active);
    void Close();
    void ReleaseRelayPresence();

    bool IsOpen() const override;
    bool Failed() const override;
    bool Recovering() const override;
    bool Disconnected() const override;
    bool PeerDisconnected() const { return peer_.PeerDisconnected(); }
    bool SendTo(std::uint8_t peer,const std::uint8_t* data,std::size_t size) override;
    bool SendRepairTo(std::uint8_t peer,const std::uint8_t* data,std::size_t size) override;
    bool SendControl(const std::uint8_t* data,std::size_t size) override;
    bool Poll(std::vector<std::uint8_t>* packet) override;
    std::size_t BufferedAmount() const override;
    const std::string& LastError() const;
    const char* Mode() const;
    // The room overlay must select routes on the same live connection as gameplay.
    NativeRoomTransport& Routes() { return peer_; }
    NativeRoomTransport::Link LinkStatus(std::uint8_t remote) const { return peer_.LinkStatus(remote); }

    void BeginSpectatorSession(std::uint64_t session,std::uint32_t seed);
    bool TakeSpectatorSession(std::uint64_t* session,std::uint32_t* seed);
    bool SendSpectator(const std::uint8_t* data,std::size_t size);
    void StopSpectators(bool graceful=false);
    int SpectatorState() const;
    void ShareSpectatorReplay(const std::uint8_t* bytes,std::size_t size,bool extended);
    bool HasPendingSpectatorReplay() const;
    bool TakeSpectatorReplay(std::vector<std::uint8_t>& bytes);

private:
    using Clock=std::chrono::steady_clock;
    struct Session {std::uint64_t identity=0;std::uint32_t seed=0,generation=0;};
    struct Replay {
        std::vector<std::uint8_t> bytes;
        std::size_t offset=0;
        bool extended=false;
        Clock::time_point deadline{};
    };

    NativeRoomTransport peer_;
    RoomCapabilities capabilities_;
    std::string tag_,url_,error_;
    std::unique_ptr<NativeRoomSocket> socket_;
    std::unique_ptr<NativeSpectatorSender> sender_;
    bool viewer_=false,history_=false,stopped_=false,pending_=false,sharedReplay_=false;
    bool gracefulStop_=false;
    Session session_{};
    Replay replay_{};
    std::deque<std::vector<std::uint8_t>> queue_;
    std::size_t queued_=0;
    Clock::time_point retryAt_{};
    unsigned retries_=0;

    void DrainSpectator();
    bool OpenSocket();
    bool FlushSession();
    bool SendStageWire(std::vector<std::uint8_t> wire,bool terminal=false);
    void FlushReplay();
    void ReceiveSession(const std::string& message);
    void ReceiveBinary(const std::uint8_t* data,std::size_t size);
};

}
