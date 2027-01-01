#pragma once
#include "ReplayArchive.hpp"
#include "FrameState.hpp"
#include "../game/FrameClock.hpp"
#include <eagler/netplay/ConfirmedInputClock.hpp>
#include <eagler/netplay/BrowserPeerTransport.hpp>
#include <eagler/netplay/SessionChannel.hpp>
#include <eagler/netplay/SpectatorStageView.hpp>

namespace th16 {

class Room {
public:
    GameSession::CoopStart start;
    ReplayArchive replay;
    Netplay::SpectatorStagePlayback playback{Netplay::SpectatorStagePlayback::RestoreMode::Run,
                                            Netplay::SpectatorStageHistory::FullRunMaxFrames};
    const char* spectator_state() { return spectator_view.State(playback, nullptr, stages); }
    bool spectator_control(const char* run, const char* action, u32 frame) {
        return spectator_view.Control(playback, run, action, frame);
    }
    bool load_replay(const u8* bytes, size_t size, const u32* build, u32 stage);
    bool begin_recording(GameSession& game);
    bool open(const u32* words, u32 count, const char* url, const char* viewer, u64 now);
    bool pump(u64 now, bool capture_follows = false);
    bool step(GameSession& session, bool catch_up = false);
    bool play_frame(GameSession& session, const Netplay::InputReplay::Frame& inputs, u32 frame, bool intermediate);
    std::array<u32, 4> timing() const { return {replay_end ? replay_end : next_frame, next_commit, corrections, resimulated}; }
    void after_step(GameSession& session, u64 now);
    bool pipeline_dialogue(const GameSession& session) const;
    bool needs_input(const GameSession& session, u64 now_us, InputTiming timing) const;
    bool send_input(const GameSession& session, u64 now_us);
    // 本地已发送该帧输入，等包期间保留这一逻辑步。握手和旁观不触发追帧。
    bool waiting_for_input() const { return history && next_capture > next_frame; }
    double interval_scale() const { return history && !local_ending ? channel.IntervalScale() : 1.0; }
    bool playing() const { return replay_stage != 0; }
    bool live_player() const { return configured() && !spectator && !playing(); }
    u32 replay_stage = 0;
    u32 replay_target = 0;
    bool configured() const { return start.count != 0; }
    unsigned local() const { return identity.localPlayer; }
    int viewer() const { return spectator ? -1 : int(local()); }
    bool watching() const { return spectator && !local_ending; }
    u32 frame() const { return watching() ? playback.Position() : next_frame; }
    std::string error;

private:
    Netplay::BrowserPeerTransport transport;
    Netplay::SessionConfig identity;
    Netplay::SessionGate gate;
    Netplay::RollbackCore core;
    Netplay::SessionChannel channel{transport};
    ReplayArchive::Build build{};
    Netplay::SpectatorStageView spectator_view;
    std::vector<Netplay::SpectatorStageEvent> stages;
    u32 bootstrap_target = Netplay::INVALID_FRAME;
    std::vector<u8> packet;
    bool spectator = false;
    bool publish = false;
    bool local_ending = false;
    u64 retire_until = 0;
    u32 next_frame = 0;
    u32 next_capture = 0;
    u64 pump_ms = 0;
    u32 refresh_intervals = 1;
    u64 touch_wait_until = 0;
    u32 touch_wait_frame = Netplay::INVALID_FRAME;
    struct Pending {
        u32 stage;
        ReplayArchive::Result result;
    };
    std::array<Pending, FrameState::limit> pending{};
    std::unique_ptr<FrameState> history;
    Netplay::ConfirmedInputClock capture_clock;
    u32 next_commit = 0, replay_end = 0, corrections = 0, resimulated = 0;
    bool step_player(GameSession& session, bool catch_up);
    bool receive_spectator();
    bool simulate(GameSession& session, bool intermediate, bool catch_up = false);
    bool commit();
    bool fail(const char* reason);
};

}
