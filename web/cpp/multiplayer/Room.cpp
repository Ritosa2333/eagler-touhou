#include "Room.hpp"
#include <algorithm>

namespace th16 {
namespace {

Netplay::FrameInput capture(const GameSession& session) {
    const u32 held = session.host_input | session.injected_input | session.globals.pad_input_bits(session.pad_buttons);
    Netplay::FrameInput input(u16((held & 0xbffu) | ((held >> 4) & 0xf000u) | ((held & InputState::kR) >> 11)));
    if (session.host_touch.mode != PlayerTouch::None && session.host_touch.valid()) {
        input.analogMode = Netplay::AnalogMode::DirectTouch;
        input.unlimited = session.host_touch.mode == PlayerTouch::Unlimited;
        input.x = float(session.host_touch.x);
        input.y = float(session.host_touch.y);
    }
    return input;
}

bool unpack(const Netplay::FrameInput& input, GameSession::CoopInput& result) {
    result.held = (input.buttons & 0xbffu) | (u32(input.buttons & 0xf000u) << 4) | (u32(input.buttons & 0x400u) << 11);
    result.touch = {};
    if (input.analogMode == Netplay::AnalogMode::None) return true;
    if (input.analogMode != Netplay::AnalogMode::DirectTouch ||
        input.x < PlayerTouch::kMinX || input.x > PlayerTouch::kMaxX ||
        input.y < PlayerTouch::kMinY || input.y > PlayerTouch::kMaxY) return false;
    result.touch = {input.unlimited ? PlayerTouch::Unlimited : PlayerTouch::Limited, i32(input.x), i32(input.y)};
    return true;
}

}

bool Room::fail(const char* reason) {
    error = reason && *reason ? reason : "Room connection failed";
    return false;
}

bool Room::open(const u32* words, u32 count, const char* url, const char* viewer, u64 now) {
    if (!words || count != 14 + build.size() || !url || words[0] > GameGlobals::kMaxPlayers ||
        words[1] >= words[0] || words[4] > 9 || !words[7]) return false;
    start.count = int(words[0]);
    start.difficulty = int(words[2]);
    start.seed = words[3];
    std::copy_n(words + 14, build.size(), build.begin());
    for (int seat = 0; seat < start.count; ++seat) {
        start.shot[seat] = int(words[8 + seat * 2]);
        start.season[seat] = int(words[9 + seat * 2]);
    }
    if (!start.valid()) return false;
    identity = {words[5] | (u64(words[6]) << 32), start.seed, words[7], 16, u8(start.count), u8(words[1])};
    spectator = viewer && *viewer;
    if (spectator) return transport.ConnectSpectator(url, viewer, identity.playerCount, true);
    Netplay::CoreConfig input;
    input.sessionId = identity.sessionId;
    input.localPlayer = identity.localPlayer;
    input.playerCount = identity.playerCount;
    input.inputDelay = u8(words[4]);
    input.allowPrediction = false;
    Netplay::SessionChannelConfig settings;
    settings.inputResendMs = 16;
    if (!transport.Connect(url, identity.localPlayer, identity.playerCount, true) ||
        !gate.Reset(identity) || !core.Reset(input) || !channel.BeginSession(identity, now, settings)) return false;
    publish = local() == 0;
    if (publish) transport.BeginSpectatorSession(identity.sessionId, start.seed);
    return true;
}

bool Room::begin_recording(GameSession& game) {
    return replay.begin(game, start, local(), build) || fail("Could not start multiplayer replay recording");
}

bool Room::load_replay(const u8* bytes, size_t size, const u32* runtime, u32 stage) {
    if (!runtime) return false;
    std::copy_n(runtime, build.size(), build.begin());
    if (!replay.load(bytes, size, build)) return fail("Invalid th16 multiplayer replay or different runtime build");
    const auto& info = replay.info();
    for (u32 i = 0; i < info.chapterCount; ++i) {
        if (stage != info.chapters[i].label) continue;
        start = replay.metadata().start;
        identity.localPlayer = info.config.recordedPlayer;
        replay_stage = stage;
        replay_target = info.chapters[i].firstFrame;
        return true;
    }
    return fail("Stage missing from multiplayer replay");
}

bool Room::pump(u64 now) {
    if (local_ending) {
        // 结束帧仍可重发给落后的队友。结局播放不再等待输入或依赖连接。
        if (!spectator && now < retire_until) {
            const u32 terminal = next_frame - 1;
            if (channel.Active()) {
                channel.Pump(gate, core, now, false);
                channel.FlushRetirementFence(core, terminal, now);
                if (channel.CanRetire(core, terminal)) channel.Retire(core, terminal, now);
            } else if (channel.Retiring()) channel.PumpRetirement(now);
        }
        return true;
    }
    if (!spectator) return channel.Pump(gate, core, now, next_capture != 0) || fail(channel.ErrorText());
    u64 room = 0;
    u32 seed = 0;
    if (transport.TakeSpectatorSession(&room, &seed) && (room != identity.sessionId || seed != start.seed))
        return fail("Spectator session mismatch");
    while (backlog.size() < 4096 && transport.Poll(&packet)) {
        Netplay::SpectatorFramePacket received;
        if (!Netplay::DecodeSpectatorFramePacket(packet.data(), packet.size(), &received) ||
            received.sessionId != identity.sessionId || received.gameplayAbi != identity.gameplayAbi ||
            received.playerCount != identity.playerCount) return fail("Spectator frame mismatch");
        if (received.frame < next_frame + backlog.size()) continue;
        if (received.frame != next_frame + backlog.size()) return fail("Spectator input history incomplete");
        backlog.push_back(received);
    }
    // 推流结束与最后一个输入包可能在同一轮回调到达。先播完已收帧再判定中断。
    if (backlog.empty() && transport.Failed()) return fail(transport.LastError().c_str());
    return true;
}

bool Room::advance(GameSession& session, u64 now) {
    if (local_ending) {
        session.coop_input[session.coop_viewer()].held =
            session.host_input | session.injected_input | session.globals.pad_input_bits(session.pad_buttons);
        return true;
    }
    Netplay::FrameDecision decision;
    if (playing()) {
        const auto* inputs = replay.frame(next_frame);
        if (!inputs) return false;
        decision.inputs = *inputs;
    } else if (spectator) {
        if (backlog.empty()) return false;
        decision.inputs = backlog.front().inputs;
        backlog.pop_front();
    } else {
        if (!channel.Active() || !gate.CanStart()) return false;
        if (next_capture == next_frame) {
            if (!core.ScheduleLocalInput(next_capture, capture(session)) || !channel.LocalCaptured(core, next_capture, now))
                return fail("Could not schedule room input");
            ++next_capture;
        }
        decision = core.PrepareFrame(next_frame);
        if (!decision.canAdvance) return false;
        if (!core.MarkSimulated(next_frame, decision)) return fail("Could not commit room input");
        core.DiscardSimulatedBefore(next_frame + 1);
        if (publish) {
            Netplay::SpectatorFramePacket confirmed{identity.sessionId, next_frame, identity.gameplayAbi,
                                                    identity.playerCount, decision.inputs};
            if (!Netplay::EncodeSpectatorFramePacket(confirmed, &packet) || !transport.SendSpectator(packet.data(), packet.size())) {
                transport.StopSpectators();
                publish = false;
            }
        }
    }
    for (int seat = 0; seat < start.count; ++seat)
        if (!unpack(decision.inputs[seat], session.coop_input[seat])) return fail("Invalid room movement");
    if (live_player() && next_frame < Netplay::InputReplay::MaxFrames &&
        !replay.append(next_frame, session.globals.stage, decision.inputs)) return fail("Could not record room input");
    ++next_frame;
    return true;
}

void Room::after_step(GameSession& session, u64 now) {
    if (local_ending || playing()) return;
    if (live_player() && next_frame <= Netplay::InputReplay::MaxFrames) replay.mark_playable();
    if (!session.ending_live) return;
    local_ending = true;
    backlog.clear();
    if (publish) transport.StopSpectators(true);
    retire_until = now + Netplay::ConfirmedInputWatchdog::DefaultTimeoutMs;
    pump(now);
    // 结局阅读时间由各端决定。先落盘，失败时退出前的 sync 会重试并报告。
    if (live_player()) replay.autosave();
}

}
