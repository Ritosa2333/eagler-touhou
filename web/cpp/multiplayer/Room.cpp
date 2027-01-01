#include "Room.hpp"
#include "netplay/NetplayProtocolConfig.hpp"
#include <algorithm>
#include <chrono>
#include <eagler/netplay/FrameBudget.hpp>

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

bool step_session(GameSession& session, bool intermediate) {
    auto* device = session.renderer.device;
    if (intermediate) session.attach_device(nullptr);
    const bool stepped = session.logic_step();
    session.attach_device(device);
    return stepped;
}

}

bool Room::fail(const char* reason) {
    error = reason && *reason ? reason : "Room connection failed";
    return false;
}

bool Room::open(const u32* words, u32 count, const char* url, const char* viewer, u64 now) {
    if (!words || count != 16 + build.size() || !url || words[0] > GameGlobals::kMaxPlayers ||
        words[1] >= words[0] || words[4] > 9 || !words[7] || words[19] > 7 ||
        (words[18] && (words[18] != FrameState::limit || words[4]))) return false;
    start.count = int(words[0]);
    start.difficulty = int(words[2]);
    start.seed = words[3];
    start.challenge = words[19] & 1;
    start.keep_bullets_on_miss = words[19] & 2;
    start.private_season_items = words[19] & 4;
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

bool Room::pump(u64 now, bool capture_follows) {
    const double gap = pump_ms ? double(now - pump_ms) / 1000.0 : 0.0;
    refresh_intervals = gap >= 1.5 * FrameClock::kStep && gap <= FrameClock::kResyncGap ? 2 : 1;
    pump_ms = now;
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
    if (!spectator) {
        // 同一回调内有新输入时，允许传输层把普通重发合并进新包。
        const bool defer = history && capture_follows && next_capture == next_frame;
        if (!channel.Pump(gate, core, now, next_capture != 0, defer)) return fail(channel.ErrorText());
        return gate.CanStart() || channel.FlushDeferredInputs(core, now) || fail(channel.ErrorText());
    }
    return receive_spectator();
}

bool Room::receive_spectator() {
    const auto& tape = playback.History();
    u64 room = 0;
    u32 seed = 0;
    if (transport.TakeSpectatorSession(&room, &seed, &bootstrap_target)) {
        if (room != identity.sessionId || seed != start.seed || bootstrap_target > tape.FrameLimit())
            return fail("Spectator session mismatch");
        if (tape.Segments().empty()) {
            Netplay::SpectatorStageEvent entry;
            entry.game = Netplay::ProtocolConfig::MagicGame;
            entry.playerCount = identity.playerCount;
            entry.sessionId = room;
            entry.gameplayAbi = identity.gameplayAbi;
            entry.frame = 0;
            entry.stage = start.difficulty == 4 ? 7 : 1;
            entry.schema = entry.serial = 1;
            entry.state = {u8(seed), u8(seed >> 8)};
            if (!playback.Receive(entry)) return fail("Invalid spectator start");
        }
    }
    constexpr unsigned batch = 4096;
    unsigned count = 0;
    for (; count < batch && transport.Poll(&packet); ++count) {
        Netplay::SpectatorFramePacket received;
        if (!Netplay::DecodeSpectatorFramePacket(packet.data(), packet.size(), &received) ||
            received.sessionId != identity.sessionId || received.gameplayAbi != identity.gameplayAbi ||
            received.playerCount != identity.playerCount) return fail("Spectator frame mismatch");
        if (received.frame < tape.Received()) continue;
        if (!playback.Receive(received)) return fail("Spectator input history incomplete");
    }
    const bool stopped = count < batch && transport.Failed();
    if (tape.Segments().empty() || tape.Received() < bootstrap_target)
        return !stopped || fail(transport.LastError().c_str());
    if (!playback.Ready() || (stopped && !tape.Ended())) {
        auto event = tape.Segments().front().checkpoint;
        event.state.clear();
        event.frame = tape.Received();
        if (!playback.Ready()) {
            event.kind = Netplay::SpectatorEventKind::Bootstrap;
            if (!playback.Receive(event) || !playback.Control(Netplay::SpectatorStagePlayback::Action::Live))
                return fail("Invalid spectator history");
        }
        if (stopped) {
            event.kind = Netplay::SpectatorEventKind::End;
            ++event.serial;
            if (!playback.Receive(event)) return fail("Invalid spectator end");
        }
    }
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
        if (!history || !next_frame || !FrameState::can_predict(session) ||
            next_frame - next_commit >= FrameState::limit) return false;
        for (int seat = 0; seat < start.count; ++seat)
            if (decision.inputs[seat].buttons & InputState::kEscape) return false;
    }
    GameSession::CoopInput inputs[GameGlobals::kMaxPlayers];
    for (int seat = 0; seat < start.count; ++seat)
        if (!unpack(decision.inputs[seat], inputs[seat], decision.predictedMask & (1u << seat)))
            return fail("Invalid room movement");
    // 同一回调内不会再收到远端输入。最后一次补帧先发送本地输入，只推进已确认帧。
    // 仅缺当前触点时给在途包留出半帧，240 Hz 下不因第一次回调过早而反复重演。
    // 落后于队友时直接预测，超时不会因重试延长。
    bool wait_for_touch = false;
    if (speculative && !replay_end && !catch_up && refresh_intervals == 1 &&
        (touch_wait_frame != next_frame || pump_ms < touch_wait_until) &&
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
        wait_for_touch = missing_touch && !behind;
    }
    if (speculative && (catch_up || wait_for_touch)) {
        if (touch_wait_frame != next_frame) {
            touch_wait_frame = next_frame;
            constexpr u64 half_frame_ms = Netplay::ConfirmedInputClock::IntervalUs / 2000;
            touch_wait_until = pump_ms + (catch_up ? 0 : half_frame_ms);
        }
        return false;
    }
    if (speculative && !history->begin(session, next_frame)) return fail("Could not snapshot th16 battle");
    auto& frame = pending[next_frame % pending.size()];
    frame.stage = session.globals.stage;
    std::copy_n(inputs, start.count, session.coop_input);

    const bool stepped = step_session(session, intermediate);
    if (speculative && !history->end(session)) return fail("Could not finish th16 battle snapshot");
    if (!stepped) return fail(session.failure.c_str());
    if (!core.MarkSimulated(next_frame, decision)) return fail("Could not commit room input");
    frame.result = replay.result();
    ++next_frame;
    return commit();
}

bool Room::pipeline_dialogue(const GameSession& session) const {
    return live_player() && !local_ending && session.game.gui.dialogue &&
           !(session.game.flags & GameManager::kMenuOpen) && session.menu.mode == GameMenu::Closed;
}

bool Room::needs_input(const GameSession& session, u64 now_us, InputTiming timing) const {
    if (!live_player() || local_ending) return timing != InputTiming::Idle;
    if (!channel.Active() || !gate.CanStart()) return false;
    if (timing == InputTiming::Idle) {
        return history && !replay_end && next_capture == next_frame &&
               session.host_touch.mode == PlayerTouch::Unlimited && FrameState::can_predict(session);
    }
    const u32 head = std::max(next_frame, replay_end);
    const bool dialogue = pipeline_dialogue(session);
    const bool exact = dialogue || (history && !FrameState::can_predict(session));
    const bool touch_ahead = timing != InputTiming::HighRefresh && history &&
                             session.host_touch.mode == PlayerTouch::Unlimited && next_capture == head + 1;
    // 追帧时若当前输入已齐，在绘制前发出下一步触点。至多额外排一步，追平后自动排空。
    if (touch_ahead && timing == InputTiming::CatchUp && !exact && !replay_end && !core.HasRollbackRequest()) {
        const auto confirmed = core.ConfirmedThroughAllRemotes();
        if (confirmed != Netplay::INVALID_FRAME && confirmed >= head) return true;
    }
    const u32 lead = dialogue ? FrameState::limit - core.LocalFrameForCapture(0) : Netplay::ConfirmedInputClock::MaxLead;
    return capture_clock.CanCapture(next_capture, head, exact || touch_ahead, now_us, lead);
}

bool Room::send_input(const GameSession& session, u64 now_us) {
    if (!live_player() || local_ending) return true;
    const u64 now = now_us / 1000;
    if (!core.ScheduleLocalInput(next_capture, capture(session)) || !channel.LocalCaptured(core, next_capture, now))
        return fail("Could not schedule room input");
    // 对话、换面等需要确认输入。队列排空后从本次实际采样重新计时，
    // 否则沿用过期的期限会在下一个高刷回调又采一帧，形成长短帧交替。
    if (history && next_capture == next_frame && !replay_end && !FrameState::can_predict(session))
        capture_clock.BeginPhase(now_us);
    else
        capture_clock.Captured(now_us, pipeline_dialogue(session) ? 3 : 1);
    ++next_capture;
    return true;
}

bool Room::step(GameSession& session, bool catch_up) {
    if (live_player() && !local_ending) return step_player(session, catch_up);
    if (playing()) {
        const auto* inputs = replay.frame(next_frame);
        if (!inputs || !play_frame(session, *inputs, next_frame, catch_up)) return false;
        ++next_frame;
        return true;
    }
    if (local_ending)
        session.coop_input[session.coop_viewer()].held =
            session.host_input | session.injected_input | session.globals.pad_input_bits(session.pad_buttons);
    return step_session(session, false) || fail(session.failure.c_str());
}

bool Room::step_player(GameSession& session, bool catch_up) {
    if (!channel.Active() || !gate.CanStart()) return false;
    if (!commit()) return false;
    const u32 head = std::max(next_frame, replay_end);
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
    // 分批重演时给浏览器留出收包时间。中途不提交画面，采样仍按回滚前的进度。
    using Clock = std::chrono::steady_clock;
    const auto begin = repairing ? Clock::now() : Clock::time_point{};
    unsigned done = 0;
    while (next_frame < replay_end) {
        if (!simulate(session, !present_repair || next_frame + 1 < replay_end)) return false;
        ++resimulated;
        if (session.ending_live || session.quit_requested) break;
        const auto elapsed = std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now() - begin).count();
        if (!Netplay::FrameBudget::CanStartTick(++done, elapsed, refresh_intervals)) {
            if (next_frame < replay_end) return false;
            if (!present_repair) {
                replay_end = 0;
                return false;
            }
        }
    }
    replay_end = 0;
    if (session.ending_live || session.quit_requested) return true;
    return simulate(session, false, catch_up) || (present_repair && error.empty());
}

bool Room::play_frame(GameSession& session, const Netplay::InputReplay::Frame& inputs, u32 frame, bool intermediate) {
    for (int seat = 0; seat < start.count; ++seat)
        if (!unpack(inputs[seat], session.coop_input[seat])) return fail("Invalid room movement");
    if (watching()) {
        const auto& last = stages.empty() ? playback.History().Segments().front().checkpoint : stages.back();
        if (session.globals.stage > int(last.stage)) {
            Netplay::SpectatorStageEvent mark;
            mark.serial = last.serial + 1;
            mark.frame = frame;
            mark.stage = session.globals.stage;
            stages.push_back(mark);
        }
    }
    session.wall_clock_seconds = (frame + 1) * FrameClock::kStep;
    return step_session(session, intermediate) || fail(session.failure.c_str());
}

void Room::after_step(GameSession& session, u64 now) {
    if (local_ending || playing()) return;
    if (!session.ending_live) return;
    local_ending = true;
    if (spectator) {
        next_frame = playback.Position();
        playback.Clear();
    }
    if (publish) transport.StopSpectators(true);
    retire_until = now + Netplay::ConfirmedInputWatchdog::DefaultTimeoutMs;
    pump(now);
    // 结局阅读时间由各端决定。先落盘，失败时退出前的 sync 会重试并报告。
    if (live_player()) replay.autosave();
}

}
