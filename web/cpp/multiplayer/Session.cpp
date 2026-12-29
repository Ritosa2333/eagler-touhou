#include "Session.hpp"
#include <algorithm>

namespace th17::multiplayer {
namespace {
constexpr unsigned touch_forecast_frames = 6;
constexpr unsigned lagging_capture_lead = 3;
}
bool SessionSetup::valid() const {
    if ((keep_bullets_on_miss&&!challenge) || !room || seats < 2 || seats > Netplay::MAX_PLAYERS || local >= seats ||
        difficulty > 4 || delay > 9 || !(build[0] | build[1] | build[2] | build[3])) return false;
    for (unsigned seat = 0; seat < loadouts.size(); ++seat) {
        const auto [character, animal] = loadouts[seat];
        if (character >= 3 || animal >= 3 || (seat >= seats && (character || animal))) return false;
    }
    return true;
}

std::uint32_t SessionSetup::gameplay_abi() const { return replay_abi(GameplayVersion); }
std::uint32_t SessionSetup::replay_abi(std::uint32_t version) const {
    std::uint32_t hash = 2166136261u;
    const auto word = [&](std::uint32_t value) {
        for (unsigned byte = 0; byte < 4; ++byte) {
            hash ^= (value >> (byte * 8)) & 255u;
            hash *= 16777619u;
        }
    };
    word(0x54483137u);
    word(version);
    word(seats);
    word(difficulty);
    word(delay);
    word(rollback);
    for (const auto& loadout : loadouts) {
        word(loadout.character);
        word(loadout.animal);
    }
    for (const auto value : build) word(value);
    if (challenge) word(keep_bullets_on_miss?3:1);
    return hash ? hash : 1u;
}

bool Session::fail(const char* reason) {
    if (!error_) error_ = reason;
    return false;
}

const char* Session::error() const {
    if (error_) return error_;
    return channel_.ErrorText();
}

bool Session::begin(const SessionSetup& setup, std::uint64_t now_ms) {
    channel_.Clear();
    gate_.Clear();
    core_.Clear();
    capture_clock_.Reset();
    capture_now_us_ = 0;
    capture_lead_ = 0;
    forward_deferred_ = continuous_touch_ = false;
    touch_wait_frame_ = Netplay::INVALID_FRAME;
#if TH17_ROOM_BENCHMARK
    benchmark_touch_first_=benchmark_touch_end_=0;
#endif
    next_capture_ = next_commit_ = 0;
    timeline_ = {};
    corrections_ = resimulated_ = 0;
    error_ = nullptr;
    if (!setup.valid()) return fail("Invalid TH17 room setup");
    setup_ = setup;
    const Netplay::SessionConfig identity{
        setup.room, setup.seed, setup.gameplay_abi(), 17, setup.seats, setup.local
    };
    Netplay::CoreConfig input;
    input.sessionId = setup.room;
    input.playerCount = setup.seats;
    input.localPlayer = setup.local;
    input.inputDelay = setup.delay;
    input.allowPrediction = setup.rollback;
    input.maxRollbackFrames = rollback_frames;
    // Predict held controls during battle, including dialogue skip. The
    // dialogue boundary waits for confirmed input before consuming skip.
    // Bomb and pause still require actual input.
    input.predictableButtons = 0x2f9;
    input.directionButtons = 0xf0;
    input.prediction = Netplay::InputPrediction::ConfirmedHold;
    input.directTouchIsAbsolute = true;
    input.absoluteTouchForecastFrames = touch_forecast_frames;
    Netplay::SessionChannelConfig channel;
    channel.inputResendMs = 16;
    return (gate_.Reset(identity) && core_.Reset(input) && channel_.BeginSession(identity, now_ms, channel))
        || fail("TH17 room could not initialize");
}

std::uint32_t Session::next_frame() const {
    return timeline_.Next(core_);
}

std::uint32_t Session::prediction_head() const {
    return timeline_.LiveFrame(core_);
}

bool Session::has_confirmed_forward_input() const {
    const auto confirmed = core_.ConfirmedThroughAllRemotes();
    return confirmed != Netplay::INVALID_FRAME && confirmed >= prediction_head();
}

std::array<unsigned, 7> Session::input_frontiers() const {
    std::array<unsigned, 7> value{};
    value[0] = next_capture_;
    for (unsigned peer=0; peer<setup_.seats; ++peer) {
        value[1+peer] = core_.ConfirmedThrough(peer)+1;
        value[4+peer] = peer == setup_.local ? prediction_head() : channel_.PeerFrame(peer);
    }
    return value;
}

bool Session::pump(std::uint64_t now_ms, bool capture_follows) {
    const bool defer = capture_follows && setup_.rollback && needs_input();
    return !error_ && channel_.Pump(gate_, core_, now_ms, next_capture_ != 0, defer);
}

bool Session::flush_inputs(std::uint64_t now_ms) {
    return channel_.FlushDeferredInputs(core_, now_ms);
}

bool Session::behind_peer() const {
    if (!setup_.rollback || setup_.seats != 3) return false;
    const auto head = prediction_head();
    for (unsigned peer=0; peer<setup_.seats; ++peer) {
        if (peer == setup_.local) continue;
        const auto sent_head = channel_.PeerFrame(peer);
        if (sent_head != Netplay::INVALID_FRAME && sent_head > head)
            return true;
    }
    return false;
}

bool Session::can_capture_early() const {
    return next_capture_ == prediction_head() && behind_peer();
}

void Session::capture_phase(bool confirmed, std::uint64_t now_us, bool continuous_touch) {
    // Keep sending while a repair spans refreshes. One extra slot lets a
    // recovering peer cover another refresh before it starves its partners.
    const bool waiting = repair_pending() || next_frame() - next_commit_ >= rollback_frames;
    const auto lead = !setup_.rollback ? 0u :
        confirmed ? Netplay::ConfirmedInputClock::MaxLead : timeline_.Replaying() ? 3u : waiting ? 2u : 0u;
    // Keep the sampling deadline established by the last physical input.
    // Entering an exact-input phase must not postpone an already due sample.
    continuous_touch_ = setup_.rollback && continuous_touch;
    capture_lead_ = continuous_touch_ ? std::max(lead, 2u) : lead;
    // A peer's already-transmitted simulation head proves this lane is
    // behind even before accounting for the transit time. Keep sampling
    // while it recovers, with at most two future physical slots queued.
    if (!confirmed && continuous_touch && capture_lead_ < lagging_capture_lead && behind_peer())
        capture_lead_ = lagging_capture_lead;
    capture_now_us_ = now_us;
}

bool Session::needs_input() const {
    const auto head = prediction_head();
    return !error_ && channel_.Active() && channel_.Error() == Netplay::SessionChannel::Failure::None &&
        gate_.CanStart() && next_capture_ >= head && (next_capture_ == head || next_capture_ - head < capture_lead_) &&
        capture_clock_.CanCapture(next_capture_, head, capture_lead_ != 0, capture_now_us_);
}

bool Session::capture_input(const Netplay::FrameInput& input, std::uint64_t now_ms) {
    if (!needs_input()) return false;
    if (!Netplay::IsValidFrameInput(input) || !core_.ScheduleLocalInput(next_capture_, input)) return fail("Invalid TH17 physical input");
    capture_clock_.Captured(capture_now_us_);
    return channel_.LocalCaptured(core_, next_capture_++, now_ms);
}

bool Session::retire(std::uint64_t now_ms) {
    const auto frame=core_.LastSimulatedFrame();
    if(repair_pending()||frame==Netplay::INVALID_FRAME||next_commit_!=frame+1)return false;
    if(!channel_.FlushRetirementFence(core_,frame,now_ms))return fail("TH17 terminal input flush failed");
    if(!channel_.CanRetire(core_,frame))return false;
    return channel_.Retire(core_,frame,now_ms)||fail("TH17 session retirement failed");
}

bool Session::commit(World& world) {
    std::array<Netplay::FrameInput, Netplay::MAX_PLAYERS> inputs;
    const auto through = timeline_.ConfirmedPrefix(core_);
    while (through != Netplay::INVALID_FRAME && next_commit_ <= through) {
        if (!core_.ConfirmedInputs(next_commit_, &inputs) ||
            !world.confirm(next_commit_, inputs)) return fail("TH17 could not commit a confirmed frame");
        ++next_commit_;
    }
    return true;
}

Session::Tick Session::simulate(World& world) {
    const auto frame = next_frame();
    const auto decision = timeline_.Prepare(core_, frame);
    const auto confirmed = core_.ConfirmedThroughAllRemotes();
    if (!frame && (!next_capture_ || confirmed == Netplay::INVALID_FRAME || confirmed < setup_.delay)) return Tick::Waiting;
    const bool speculative = confirmed == Netplay::INVALID_FRAME || frame > confirmed;
    if (!decision.canAdvance || (speculative && !world.can_predict())) return Tick::Waiting;
    // Continuous absolute targets rarely match an extrapolated drag at a
    // turn. With the local slot already sent, give near-arriving touch
    // samples one refresh to catch up before paying for a checkpoint.
    if (speculative && continuous_touch_ && !timeline_.Replaying() &&
        confirmed != Netplay::INVALID_FRAME && confirmed + 1 == frame &&
        touch_wait_frame_ != frame && !behind_peer()) {
        bool missing_touch = false;
        for (unsigned seat = 0; seat < setup_.seats; ++seat) {
            const auto& input = decision.inputs[seat];
            if ((decision.predictedMask & (1u << seat)) &&
                input.analogMode == Netplay::AnalogMode::DirectTouch && input.unlimited)
                missing_touch = true;
        }
#if TH17_ROOM_BENCHMARK
        if (missing_touch && frame>=benchmark_touch_first_ && frame<benchmark_touch_end_ &&
            (!benchmark_touch_budgeted_||world.reserve_touch_prediction())) missing_touch=false;
#endif
        if (missing_touch) {
            touch_wait_frame_ = frame;
            return Tick::Waiting;
        }
    }
    if (speculative && !world.capture(frame)) {
        fail("TH17 could not capture the rollback state");
        return Tick::Failed;
    }
    world.speculating(speculative);
    const bool stepped=world.step(frame, decision);
    world.speculating(false);
    if(!stepped&&speculative&&world.blocked()&&world.restore(frame))return Tick::Waiting;
    if (!stepped || !timeline_.Finish(core_, frame, decision)) {
        fail("TH17 could not simulate the agreed frame");
        return Tick::Failed;
    }
    if (timeline_.Replaying()) ++resimulated_;
    return Tick::Advanced;
}

Session::Tick Session::tick(World& world, bool advance) {
    forward_deferred_ = false;
    if (error_ || channel_.Error() != Netplay::SessionChannel::Failure::None) return Tick::Failed;
    if (!channel_.Active() || !gate_.CanStart()) return Tick::Waiting;

    if (core_.HasRollbackRequest()) {
        const auto first = core_.RollbackFrame();
        if (first < next_commit_ || !world.restore(first) || !timeline_.Rewind(core_, first, 1)) {
            fail("TH17 rollback checkpoint expired");
            return Tick::Failed;
        }
        ++corrections_;
    }

    const bool correcting = timeline_.Replaying();
    const auto end = prediction_head();
    for (unsigned replayed = 0; next_frame() < end; ++replayed) {
        if (replayed && !world.replay_budget(replayed, end - next_frame())) {
            forward_deferred_ = advance;
            return commit(world) ? Tick::Waiting : Tick::Failed;
        }
        world.replaying(next_frame() + 1 < end);
        const auto result = simulate(world);
        world.replaying(false);
        if (result != Tick::Advanced) {
            return result == Tick::Waiting && !commit(world) ? Tick::Failed : result;
        }
    }
    if (correcting && !timeline_.FinishCorrection(core_)) {
        fail("TH17 rollback did not reach the live frame");
        return Tick::Failed;
    }
    if (!commit(world)) return Tick::Failed;
    // Keep this tick when a small correction leaves room for the next update.
    if (correcting && (!advance || !world.replay_budget(1, 0))) {
        forward_deferred_ = advance;
        return Tick::Advanced;
    }
    if (!advance) return Tick::Waiting;
    const auto result = simulate(world);
    if (correcting && result == Tick::Waiting) return Tick::Advanced;
    return result == Tick::Advanced && !commit(world) ? Tick::Failed : result;
}
}
