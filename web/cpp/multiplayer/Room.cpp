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

bool unpack(Netplay::FrameInput input, GameSession::CoopInput& result, bool predicted = false) {
    result.held = (input.buttons & 0xbffu) | (u32(input.buttons & 0xf000u) << 4) | (u32(input.buttons & 0x400u) << 11);
    result.touch = {};
    if (input.analogMode == Netplay::AnalogMode::None) return true;
    // 预测轨迹可以越过场地边缘，实际输入仍须通过坐标校验。
    if (predicted) {
        input.x = std::clamp(input.x, float(PlayerTouch::kMinX), float(PlayerTouch::kMaxX));
        input.y = std::clamp(input.y, float(PlayerTouch::kMinY), float(PlayerTouch::kMaxY));
    }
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
    if (!words || count != 16 + build.size() || !url || words[0] > GameGlobals::kMaxPlayers ||
        words[1] >= words[0] || words[4] > 9 || !words[7] || words[19] > 3 ||
        (words[18] && (words[18] != FrameState::limit || words[4]))) return false;
    start.count = int(words[0]);
    start.difficulty = int(words[2]);
    start.seed = words[3];
    start.challenge = words[19] & 1;
    start.keep_bullets_on_miss = words[19] & 2;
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
    input.allowPrediction = words[18] != 0;
    input.maxRollbackFrames = FrameState::limit;
    input.predictableButtons = InputState::kShot | InputState::kSlow | InputState::kSkip |
                               InputState::kLeft | InputState::kRight | InputState::kUp | InputState::kDown;
    input.directionButtons = 0xf0;
    input.prediction = Netplay::InputPrediction::ConfirmedHold;
    input.directTouchIsAbsolute = true;
    input.absoluteTouchForecastFrames = 6;
    if (input.allowPrediction) history = std::make_unique<FrameState>();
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

bool Room::commit() {
    Netplay::InputReplay::Frame inputs;
    while (core.ConfirmedInputs(next_commit, &inputs)) {
        const auto& frame = pending[next_commit % pending.size()];
        if (next_commit < Netplay::InputReplay::MaxFrames) {
            if (!replay.append(next_commit, frame.stage, inputs)) return fail("Could not record room input");
            replay.mark_playable(frame.result);
        }
        if (publish) {
            Netplay::SpectatorFramePacket confirmed{identity.sessionId, next_commit, identity.gameplayAbi,
                                                    identity.playerCount, inputs};
            if (!Netplay::EncodeSpectatorFramePacket(confirmed, &packet) ||
                !transport.SendSpectator(packet.data(), packet.size())) {
                transport.StopSpectators();
                publish = false;
            }
        }
        if (history) history->confirm(next_commit);
        core.DiscardSimulatedBefore(++next_commit);
    }
    return true;
}

bool Room::simulate(GameSession& session, bool intermediate, bool catch_up) {
    const auto decision = core.PrepareFrame(next_frame);
    if (!decision.canAdvance) return false;
    const auto confirmed = core.ConfirmedThroughAllRemotes();
    const bool speculative = confirmed == Netplay::INVALID_FRAME || confirmed < next_frame;
    if (speculative) {
        if (!history || !FrameState::can_predict(session) || next_frame - next_commit >= FrameState::limit) return false;
        for (int seat = 0; seat < start.count; ++seat)
            if (decision.inputs[seat].buttons & InputState::kEscape) return false;
    }
    GameSession::CoopInput inputs[GameGlobals::kMaxPlayers];
    for (int seat = 0; seat < start.count; ++seat)
        if (!unpack(decision.inputs[seat], inputs[seat], decision.predictedMask & (1u << seat)))
            return fail("Invalid room movement");
    // 同一回调内不会再收到远端输入。补帧先发送本地输入，只推进已确认帧。
    // 连续滑动只缺当前坐标时，给已在途的包一次回调机会，落后于队友时直接预测。
    if (speculative && !replay_end && !catch_up && touch_wait_frame != next_frame &&
        confirmed != Netplay::INVALID_FRAME && confirmed + 1 == next_frame &&
        inputs[local()].touch.mode == PlayerTouch::Unlimited) {
        bool missing_touch = false;
        bool behind = false;
        for (unsigned seat = 0; seat < identity.playerCount; ++seat) {
            if (seat == local()) continue;
            const auto peer = channel.PeerFrame(seat);
            behind |= peer != Netplay::INVALID_FRAME && peer > next_frame;
            missing_touch |= (decision.predictedMask & (1u << seat)) &&
                             inputs[seat].touch.mode == PlayerTouch::Unlimited;
        }
        retry = missing_touch && !behind;
    }
    if (speculative && (catch_up || retry)) {
        touch_wait_frame = next_frame;
        retry = true;
        return false;
    }
    if (speculative && !history->begin(session, next_frame)) return fail("Could not snapshot th16 battle");
    auto& frame = pending[next_frame % pending.size()];
    frame.stage = session.globals.stage;
    std::copy_n(inputs, start.count, session.coop_input);

    // 追帧仍执行绘制链中的计时逻辑，不向屏幕提交中间帧。
    auto* device = session.renderer.device;
    if (intermediate) session.attach_device(nullptr);
    const bool stepped = session.logic_step();
    session.attach_device(device);
    if (speculative && !history->end(session)) return fail("Could not finish th16 battle snapshot");
    if (!stepped) return fail(session.failure.c_str());
    if (!core.MarkSimulated(next_frame, decision)) return fail("Could not commit room input");
    frame.result = replay.result();
    ++next_frame;
    return commit();
}

bool Room::can_sample_touch(const GameSession& session) const {
    return history && !local_ending && next_capture == next_frame && !replay_end &&
           session.host_touch.mode == PlayerTouch::Unlimited && gate.CanStart() &&
           channel.Active() && FrameState::can_predict(session);
}

bool Room::send_input(const GameSession& session, u64 now) {
    if (!core.ScheduleLocalInput(next_capture, capture(session)) || !channel.LocalCaptured(core, next_capture, now))
        return fail("Could not schedule room input");
    capture_clock.Captured(now * 1000);
    ++next_capture;
    return true;
}

bool Room::step(GameSession& session, u64 now, bool catch_up) {
    retry = false;
    if (live_player() && !local_ending) return step_player(session, now, catch_up);
    if (configured() && !advance(session)) return false;
    return session.logic_step() || fail(session.failure.c_str());
}

bool Room::step_player(GameSession& session, u64 now, bool catch_up) {
    if (!channel.Active() || !gate.CanStart()) return false;
    if (!commit()) return false;
    // 物理采样不回退，菜单与切关等待确定输入时也按原频率发送。
    const u32 head = std::max(next_frame, replay_end);
    const bool exact = history && !FrameState::can_predict(session);
    const bool touch_ahead = history && session.host_touch.mode == PlayerTouch::Unlimited &&
                             next_capture == head + 1;
    if (capture_clock.CanCapture(next_capture, head, exact || touch_ahead, now * 1000) &&
        !send_input(session, now)) return false;
    if (core.HasRollbackRequest()) {
        const u32 first = core.RollbackFrame();
        replay_end = head;
        if (!history || first < next_commit || !history->restore(session, first) || !core.RewindSimulationTo(first))
            return fail("Invalid th16 rollback checkpoint");
        next_frame = first;
        ++corrections;
    }
    // 有新帧可推进时，最后一步重演也只跑逻辑绘制。若跨场景后不能推进，
    // 等下次完整画面再提交，不把中间帧当作新画面。
    const bool repairing = next_frame < replay_end;
    const bool present_repair = repairing && !core.PrepareFrame(replay_end).canAdvance;
    while (next_frame < replay_end) {
        if (!simulate(session, !present_repair || next_frame + 1 < replay_end)) return false;
        ++resimulated;
        if (session.ending_live || session.quit_requested) break;
    }
    replay_end = 0;
    if (session.ending_live || session.quit_requested) return true;
    return simulate(session, false, catch_up) || (present_repair && error.empty());
}

bool Room::advance(GameSession& session) {
    if (local_ending) {
        session.coop_input[session.coop_viewer()].held =
            session.host_input | session.injected_input | session.globals.pad_input_bits(session.pad_buttons);
        return true;
    }
    const auto* inputs = playing() ? replay.frame(next_frame) : backlog.empty() ? nullptr : &backlog.front().inputs;
    if (!inputs) return false;
    for (int seat = 0; seat < start.count; ++seat)
        if (!unpack((*inputs)[seat], session.coop_input[seat])) return fail("Invalid room movement");
    if (spectator) backlog.pop_front();
    ++next_frame;
    return true;
}

void Room::after_step(GameSession& session, u64 now) {
    if (local_ending || playing()) return;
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
