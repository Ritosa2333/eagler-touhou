#include <eagler/netplay/SessionChannel.hpp>
#include <eagler/netplay/InputRepairBudget.hpp>

#include <algorithm>
#include <limits>

namespace Netplay
{
namespace
{
constexpr std::size_t MaxPacketBytes = 1024;
bool atLeast(std::uint32_t value, std::uint32_t target)
{
    return value != INVALID_FRAME && value >= target;
}
bool newer(std::uint32_t value, std::uint32_t previous)
{
    return static_cast<std::int32_t>(value - previous) > 0;
}
}

SessionChannelConfig SessionChannelConfig::ForRoom(AdonisMode mode, unsigned prediction)
{
    SessionChannelConfig policy;
    static_assert(InputRepairBudget::StalledMs == InputRepairBudget::RetryMs);
    policy.repairIntervalMs = InputRepairBudget::StalledMs;
    policy.adonisPhase = mode != AdonisMode::Rollback;
    policy.adonisPredictionFrames = prediction;
    if (policy.adonisPhase) policy.inputResendMs = 16;
    policy.waitOnConfirmedTimeout = true;
    return policy;
}

SessionChannel::SessionChannel(PeerTransport &transport) : transport_(transport)
{
    // Reserve once in a fixed order, not on the arrival of an unpredictable
    // packet. Poll/encoding/retransmit reuses this bounded scratch space.
    incoming_.reserve(MaxPacketBytes);
    outgoing_.reserve(MaxPacketBytes);
    for (auto &packet : terminalAcks_) packet.reserve(MaxPacketBytes);
    Clear();
}

void SessionChannel::Clear()
{
    pacing_.Reset();
    adonis_ = AdonisPhase{};
    policy_ = {};
    session_ = {};
    active_ = observedClock_ = helloSent_ = forceControl_ = forceInputs_ = false;
    deferredInput_ = waitingForConfirmedInput_ = false;
    failure_ = Failure::None;
    lastClock_ = beginTime_ = nextControl_ = nextInput_ = nextRetirementFence_ = 0;
    latestCapture_ = INVALID_FRAME;
    sentSequence_.fill(0);
    receivedSequence_.fill(0);
    peerFrame_.fill(INVALID_FRAME);
    repairFrontier_.fill(INVALID_FRAME);
    lastRepair_.fill(0);
    peerNeedsAck_.fill(false);
    inputWait_.Reset();
    incoming_.clear();
    outgoing_.clear();
    previousSession_ = nextRetiredSend_ = 0;
    previousCount_ = previousLocal_ = 0;
    previousNeeded_.fill(false);
    for (auto &packet : terminalAcks_) packet.clear();
    sent_ = received_ = ignored_ = repairs_ = 0;
}

bool SessionChannel::Fail(Failure failure)
{
    if (failure_ == Failure::None) failure_ = failure;
    return false;
}

bool SessionChannel::ObserveClock(std::uint64_t nowMs)
{
    if (observedClock_ && nowMs < lastClock_) return Fail(Failure::ClockReversed);
    observedClock_ = true;
    lastClock_ = nowMs;
    return true;
}

bool SessionChannel::BeginSession(const SessionConfig &session, std::uint64_t nowMs,
                                  const SessionChannelConfig &config)
{
    if (failure_ != Failure::None) return false;
    if (active_ || !session.sessionId || !session.gameId || !session.gameplayAbi ||
        session.playerCount < 2 || session.playerCount > MAX_PLAYERS ||
        session.localPlayer >= session.playerCount ||
        !config.connectTimeoutMs || !config.confirmedTimeoutMs ||
        !config.controlResendMs || !config.inputResendMs || !config.repairIntervalMs ||
        !config.bufferedLimit || !config.receiveBudget || config.receiveBudget > 4096 ||
        config.adonisPredictionFrames>2 || (!config.adonisPhase && config.adonisPredictionFrames) ||
        (previousSession_ && (session.sessionId == previousSession_ ||
         session.playerCount != previousCount_ || session.localPlayer != previousLocal_)))
        return Fail(Failure::InvalidConfiguration);
    if (!ObserveClock(nowMs)) return false;
    policy_ = config;
    pacing_.Reset();
    session_ = session;
    if (policy_.adonisPhase && !adonis_.Reset(session.sessionId, session.localPlayer, session.playerCount,policy_.adonisPredictionFrames))
        return Fail(Failure::InvalidConfiguration);
    active_ = true;
    helloSent_ = false;
    forceControl_ = true;
    forceInputs_ = false;
    beginTime_ = nextControl_ = nextInput_ = nextRetirementFence_ = nowMs;
    deferredInput_ = waitingForConfirmedInput_ = false;
    latestCapture_ = INVALID_FRAME;
    sentSequence_.fill(0);
    receivedSequence_.fill(0);
    peerFrame_.fill(INVALID_FRAME);
    repairFrontier_.fill(INVALID_FRAME);
    lastRepair_.fill(nowMs);
    peerNeedsAck_.fill(false);
    inputWait_.Reset();
    return true;
}

bool SessionChannel::EnableRoomWaiting(const RollbackCore &core, std::uint64_t sessionId)
{
    const auto &config = core.Configuration();
    if (!active_ || failure_ != Failure::None || !policy_.pendingRoomHandoff ||
        session_.sessionId != sessionId || config.sessionId != sessionId ||
        session_.localPlayer != config.localPlayer || session_.playerCount != config.playerCount)
        return false;
    // A missing prefix cannot be repaired by waiting. Never enable the
    // indefinite wait on a core that already discarded a required input.
    if (latestCapture_ != INVALID_FRAME)
    {
        const auto ack = core.AcknowledgedLocalThroughAllRemotes();
        const auto first = ack == INVALID_FRAME ? 0 : ack + 1;
        const auto last = core.LocalFrameForCapture(latestCapture_);
        if (last == INVALID_FRAME || (first <= last && !core.InputPresent(session_.localPlayer, first)))
            return false;
    }
    policy_.waitOnConfirmedTimeout = true;
    return true;
}

bool SessionChannel::SendSession(const SessionGate &gate)
{
    if (!EncodeSessionPacket(gate.BuildPacket(SessionPhase::Hello), &outgoing_))
        return Fail(Failure::InvalidConfiguration);
    if (!transport_.SendControl(outgoing_.data(), outgoing_.size())) return true;
    ++sent_;
    helloSent_ = true;
    if (gate.LocalReady())
    {
        if (!EncodeSessionPacket(gate.BuildPacket(SessionPhase::Ready), &outgoing_))
            return Fail(Failure::InvalidConfiguration);
        if (transport_.SendControl(outgoing_.data(), outgoing_.size())) ++sent_;
    }
    return true;
}

InputPacket SessionChannel::BuildInputs(const RollbackCore &core, std::uint8_t peer)
{
    auto end = core.LocalFrameForCapture(latestCapture_);
    // Before a room seat's first ACK, retain the startup window on both
    // lanes. A channel attached after ring wrap must send the retained tail.
    if ((policy_.waitOnConfirmedTimeout || policy_.pendingRoomHandoff) &&
        end != INVALID_FRAME && end >= MAX_REDUNDANT_INPUTS &&
        core.AcknowledgedLocalThrough(peer) == INVALID_FRAME && core.InputPresent(session_.localPlayer, 0))
        end = static_cast<std::uint32_t>(MAX_REDUNDANT_INPUTS - 1);
    auto packet = core.BuildInputPacket(peer, end, ++sentSequence_[peer], receivedSequence_[peer]);
    const auto last = core.LastSimulatedFrame();
    packet.senderFrame = last == INVALID_FRAME ? 0 : last + 1;
    if (peerFrame_[peer] != INVALID_FRAME)
    {
        const auto difference = std::int64_t(packet.senderFrame) - peerFrame_[peer];
        packet.frameAdvantage = static_cast<std::int16_t>(
            std::max<std::int64_t>(-32768, std::min<std::int64_t>(32767, difference)));
    }
    return packet;
}

bool SessionChannel::SendInputs(const RollbackCore &core, std::uint64_t nowMs, bool force,
                                bool deferOrdinaryInput)
{
    force = force || deferredInput_;
    if (!active_ || !transport_.IsOpen() || latestCapture_ == INVALID_FRAME ||
        (!force && nowMs < nextInput_))
        return true;
    // Backpressure on the unreliable input lane must not also disable the
    // reliable repair lane. Otherwise two open RTC peers can both time out
    // with missing input while their control channels remain healthy. The
    // transport applies the repair lane's own small queue bound; retain its
    // interval below and keep ordinary sends blocked at the aggregate limit.
    const bool inputBackpressured = transport_.BufferedAmount() > policy_.bufferedLimit;
    if (deferOrdinaryInput && !deferredInput_ && !inputBackpressured && !policy_.adonisPhase)
    {
        bool canDefer = true;
        const auto latest = core.LocalFrameForCapture(latestCapture_);
        for (std::uint8_t peer = 0; peer < session_.playerCount; ++peer)
        {
            if (peer == session_.localPlayer) continue;
            const auto frontier = core.AcknowledgedLocalThrough(peer);
            const auto outstanding = frontier == INVALID_FRAME ? std::uint64_t(latest) + 1 :
                (latest > frontier ? std::uint64_t(latest - frontier) : 0);
            // A full redundant window may lose its oldest sample on capture.
            // Conservatively keep the original send at that boundary. Also
            // retain the entire original ordinary-then-repair path when any
            // peer could need a reliable repair now, including ACK-only tails.
            if (outstanding >= MAX_REDUNDANT_INPUTS ||
                (frontier == repairFrontier_[peer] &&
                 nowMs - lastRepair_[peer] >= policy_.repairIntervalMs))
                canDefer = false;
        }
        if (canDefer)
        {
            for (std::uint8_t peer = 0; peer < session_.playerCount; ++peer)
            {
                if (peer == session_.localPlayer) continue;
                const auto frontier = core.AcknowledgedLocalThrough(peer);
                if (frontier != repairFrontier_[peer])
                {
                    repairFrontier_[peer] = frontier;
                    lastRepair_[peer] = nowMs;
                }
            }
            deferredInput_ = true;
            return true;
        }
    }
    deferredInput_ = false;
    for (std::uint8_t peer = 0; peer < session_.playerCount; ++peer)
    {
        if (peer == session_.localPlayer) continue;
        const auto packet = BuildInputs(core, peer);
        if (!EncodeInputPacket(packet, &outgoing_)) return Fail(Failure::InvalidCapture);
        if (!inputBackpressured && transport_.SendTo(peer, outgoing_.data(), outgoing_.size())) ++sent_;

        // Keep normal input unordered. Only a stalled unacknowledged tail gets
        // a bounded reliable duplicate, so a final isolated dropped input can
        // recover even when neither title can advance enough to make new input.
        const auto frontier = core.AcknowledgedLocalThrough(peer);
        if (frontier != repairFrontier_[peer])
        {
            repairFrontier_[peer] = frontier;
            lastRepair_[peer] = nowMs;
        }
        // ACK-only packets also require repair when the other endpoint still
        // resends its tail. Otherwise a permanently lossy fast ACK direction
        // can deadlock retirement although both peers have all gameplay input.
        if ((packet.inputCount || peerNeedsAck_[peer]) &&
            nowMs - lastRepair_[peer] >= policy_.repairIntervalMs)
        {
            if (transport_.SendRepairTo(peer, outgoing_.data(), outgoing_.size()))
            {
                ++sent_;
                ++repairs_;
            }
            lastRepair_[peer] = nowMs;
        }
    }
    nextInput_ = nowMs + policy_.inputResendMs;
    forceInputs_ = false;
    return true;
}

bool SessionChannel::FlushDeferredInputs(const RollbackCore &core, std::uint64_t nowMs)
{
    if (!deferredInput_) return true;
    deferredInput_ = false;
    if (!ObserveClock(nowMs)) return false;
    // A later capture/watchdog failure must not swallow the ACK/retransmit
    // already owed by Pump. Preserve the failure while flushing valid state.
    return SendInputs(core, nowMs, true);
}

bool SessionChannel::LocalCaptured(const RollbackCore &core, std::uint32_t captureFrame,
                                   std::uint64_t nowMs)
{
    if (failure_ != Failure::None) return false;
    if (!active_ || !core.HasLocalCapture(captureFrame) || captureFrame == INVALID_FRAME ||
        (latestCapture_ != INVALID_FRAME && captureFrame < latestCapture_))
        return Fail(Failure::InvalidCapture);
    if (!ObserveClock(nowMs)) return false;
    const bool fresh = latestCapture_ != captureFrame;
    // Only a consecutive notification may replace the postponed tail. This
    // fallback requires its old ring slots to remain intact; a consumer must
    // flush before ScheduleLocalInput if a jump could overwrite those slots.
    if (deferredInput_ && fresh && captureFrame != latestCapture_ + 1 &&
        !FlushDeferredInputs(core, nowMs)) return false;
    latestCapture_ = captureFrame;
    if (fresh && policy_.adonisPhase) adonis_.ObserveDue(captureFrame, nowMs * 1000);
    return SendInputs(core, nowMs, fresh);
}

bool SessionChannel::FlushRetirementFence(const RollbackCore &core,
                                          std::uint32_t terminalFrame,
                                          std::uint64_t nowMs)
{
    if (failure_ != Failure::None) return false;
    if (!active_ || terminalFrame == INVALID_FRAME || latestCapture_ == INVALID_FRAME ||
        core.LastSimulatedFrame() != terminalFrame || core.HasRollbackRequest())
        return Fail(Failure::InvalidRetirement);
    if (!ObserveClock(nowMs)) return false;
    if (transport_.Failed()) return Fail(Failure::Transport);
    if (!transport_.IsOpen() || nowMs < nextRetirementFence_)
        return true;
    const bool inputBackpressured = transport_.BufferedAmount() > policy_.bufferedLimit;

    for (std::uint8_t peer = 0; peer < session_.playerCount; ++peer)
    {
        if (peer == session_.localPlayer) continue;
        const auto packet = BuildInputs(core, peer);
        if (!EncodeInputPacket(packet, &outgoing_)) return Fail(Failure::InvalidCapture);
        if (transport_.SendRepairTo(peer, outgoing_.data(), outgoing_.size()))
        {
            ++sent_;
            ++repairs_;
        }
        else if (!inputBackpressured && transport_.SendTo(peer, outgoing_.data(), outgoing_.size()))
            ++sent_;
    }
    nextRetirementFence_ = nowMs + policy_.inputResendMs;
    return true;
}

bool SessionChannel::Receive(SessionGate &gate, RollbackCore &core, std::uint64_t nowMs)
{
    for (std::size_t count = 0; count < policy_.receiveBudget && transport_.Poll(&incoming_); ++count)
    {
        ++received_;
        AdonisPhaseSample phase;
        if (DecodeAdonisPhaseSample(incoming_.data(), incoming_.size(), &phase))
        {
            if (!active_ || phase.sessionId != session_.sessionId || phase.targetPlayer != session_.localPlayer)
            { ++ignored_; continue; }
            if (!policy_.adonisPhase || !adonis_.ReceiveSample(phase)) return Fail(Failure::ContractMismatch);
            continue;
        }
        PacketType type{};
        if (incoming_.size() > MaxPacketBytes ||
            !PeekPacketType(incoming_.data(), incoming_.size(), &type))
            return Fail(Failure::MalformedPacket);
        if (type == PacketType::Session)
        {
            SessionPacket packet{};
            if (!DecodeSessionPacket(incoming_.data(), incoming_.size(), &packet))
                return Fail(Failure::MalformedPacket);
            if (!active_ || packet.sessionId != session_.sessionId)
            {
                ++ignored_;
                continue;
            }
            const auto result = gate.Apply(packet);
            if (result == SessionPacketResult::ContractMismatch) return Fail(Failure::ContractMismatch);
            if (result == SessionPacketResult::InvalidPeer) return Fail(Failure::InvalidPeer);
            if (result == SessionPacketResult::ReadyBeforeHello)
            {
                ++ignored_;
                forceControl_ = true;
                continue;
            }
            if (packet.phase == SessionPhase::Hello)
            {
                if (previousSession_) previousNeeded_[packet.senderPlayer] = false;
                // Answer a peer which missed our READY even after we started.
                // Only a duplicate HELLO needs an immediate reply. Accepted
                // HELLOs are served below with the normal readiness transition.
                if (result == SessionPacketResult::Duplicate && gate.CanStart() && nowMs >= nextControl_)
                    forceControl_ = true;
            }
        }
        else if (type == PacketType::Input)
        {
            InputPacket packet{};
            if (!DecodeInputPacket(incoming_.data(), incoming_.size(), &packet))
                return Fail(Failure::MalformedPacket);
            if (!active_ || packet.sessionId != session_.sessionId)
            {
                ++ignored_;
                continue;
            }
            if (packet.senderPlayer >= session_.playerCount || packet.senderPlayer == session_.localPlayer)
                return Fail(Failure::InvalidPeer);
            if (packet.playerCount != session_.playerCount) return Fail(Failure::ContractMismatch);
            // Do not let an unbounded future packet overwrite still-live ring
            // slots. A valid peer is at most the prediction budget ahead; the
            // full history bound also admits conservative buffered adapters.
            const auto last = core.LastSimulatedFrame();
            const std::uint64_t next = last == INVALID_FRAME ? 0 : std::uint64_t(last) + 1;
            if (packet.inputCount && std::uint64_t(packet.latestFrame) >= next + INPUT_HISTORY_SIZE)
                return Fail(Failure::MalformedPacket);
            const auto localConfirmed = core.ConfirmedThrough(session_.localPlayer);
            if (packet.ackFrame != INVALID_FRAME &&
                (localConfirmed == INVALID_FRAME || packet.ackFrame > localConfirmed))
                return Fail(Failure::MalformedPacket);
            const auto before = core.ConfirmedThrough(packet.senderPlayer);
            if (!core.ApplyInputPacket(packet)) return Fail(Failure::InputConflict);
            if (policy_.adonisPhase)
                for (unsigned i=0;i<packet.inputCount;++i)
                    adonis_.ObserveArrival(packet.senderPlayer, packet.firstInputFrame+i, nowMs*1000);
            if (before != core.ConfirmedThrough(packet.senderPlayer)) forceInputs_ = true;
            if (newer(packet.sequence, receivedSequence_[packet.senderPlayer]))
            {
                receivedSequence_[packet.senderPlayer] = packet.sequence;
                peerFrame_[packet.senderPlayer] = packet.senderFrame;
                peerNeedsAck_[packet.senderPlayer] = packet.inputCount != 0;
                // Only validated, newest packets can affect clock advice.
                // SessionPacing additionally ignores repeated sender frames,
                // so ACK-only retransmits cannot overweight a stalled peer.
                if (!policy_.adonisPhase) pacing_.Observe(static_cast<std::uint32_t>(next), packet);
            }
        }
        else return Fail(Failure::MalformedPacket);
    }
    (void)nowMs;
    return true;
}

bool SessionChannel::SendRetired(std::uint64_t nowMs)
{
    if (!previousSession_) return true;
    const bool needed = std::any_of(previousNeeded_.begin(), previousNeeded_.end(),
                                    [](bool value) { return value; });
    if (!needed)
    {
        previousSession_ = 0;
        for (auto &packet : terminalAcks_) packet.clear();
        return true;
    }
    if (nowMs < nextRetiredSend_ || !transport_.IsOpen()) return true;
    bool pending = false;
    for (std::uint8_t peer = 0; peer < previousCount_; ++peer)
    {
        if (peer == previousLocal_ || !previousNeeded_[peer]) continue;
        pending = true;
        const auto &packet = terminalAcks_[peer];
        if (transport_.SendRepairTo(peer, packet.data(), packet.size()))
        {
            ++sent_;
            ++repairs_;
        }
        else if (transport_.SendTo(peer, packet.data(), packet.size()))
        {
            // Relay already supplies a reliable stream and intentionally has
            // no separate RTC repair lane. Its targeted input path carries
            // the same terminal ACK without changing the wire protocol.
            ++sent_;
        }
    }
    if (!pending)
    {
        previousSession_ = 0;
        for (auto &packet : terminalAcks_) packet.clear();
    }
    nextRetiredSend_ = nowMs + policy_.inputResendMs;
    return true;
}

bool SessionChannel::PumpRetirement(std::uint64_t nowMs)
{
    if (failure_ != Failure::None) return false;
    if (active_) return Fail(Failure::InvalidRetirement);
    if (!ObserveClock(nowMs)) return false;
    if (transport_.Failed()) return Fail(Failure::Transport);
    return SendRetired(nowMs);
}

bool SessionChannel::Pump(SessionGate &gate, RollbackCore &core, std::uint64_t nowMs,
                          bool expectsInput, bool deferOrdinaryInput)
{
    if (failure_ != Failure::None) return false;
    if (!ObserveClock(nowMs)) return false;
    if (transport_.Failed()) return Fail(Failure::Transport);
    waitingForConfirmedInput_ = false;
    const bool couldStart = gate.CanStart();
    const bool recovering = transport_.Recovering();
    gate.SetTransportAvailable(!transport_.Disconnected() && !recovering);
    if (transport_.Disconnected()) {
        inputWait_.Reset();
        // Inputs delivered before the channel ended still complete the
        // local history (a finished peer leaves right after its last ACK).
        return Receive(gate, core, nowMs);
    }
    if (active_ && (gate.Config().sessionId != session_.sessionId ||
        gate.Config().localPlayer != session_.localPlayer || gate.Config().playerCount != session_.playerCount))
        return Fail(Failure::InvalidConfiguration);
    if (!Receive(gate, core, nowMs) || !SendRetired(nowMs)) return false;
    if (!active_) return true;
    if (!recovering && !gate.CanStart() && nowMs - beginTime_ >= policy_.connectTimeoutMs)
        return Fail(Failure::HandshakeTimeout);
    if (gate.CanSendReady() && !gate.LocalReady())
    {
        gate.MarkLocalReady();
        forceControl_ = true;
    }
    if (transport_.IsOpen() && (forceControl_ || (!gate.CanStart() && nowMs >= nextControl_)))
    {
        if (!SendSession(gate)) return false;
        forceControl_ = false;
        nextControl_ = nowMs + policy_.controlResendMs;
    }
    if (!SendInputs(core, nowMs, forceInputs_,
                    deferOrdinaryInput && expectsInput && gate.CanStart())) return false;
    if (policy_.adonisPhase && gate.CanStart() && transport_.IsOpen())
    {
        AdonisPhaseSample sample;
        // Advisory statistics may be dropped on backpressure. No gameplay
        // input/ACK is retired and no retry samples a physical device again.
        for (unsigned n=0;n<MAX_PLAYERS && adonis_.PollLocalSample(&sample);++n)
            if (EncodeAdonisPhaseSample(sample, &outgoing_) &&
                transport_.BufferedAmount() <= policy_.bufferedLimit &&
                transport_.SendControl(outgoing_.data(),outgoing_.size())) ++sent_;
    }
    const bool captured = latestCapture_ != INVALID_FRAME;
    waitingForConfirmedInput_ = inputWait_.Observe(
        core, nowMs, captured && expectsInput && gate.CanStart(), INVALID_FRAME,
        captured && policy_.waitOnConfirmedTimeout && (recovering || !couldStart),
        policy_.confirmedTimeoutMs);
    if (waitingForConfirmedInput_ && !policy_.waitOnConfirmedTimeout)
        return Fail(Failure::ConfirmedTimeout);
    return true;
}

bool SessionChannel::CanRetire(const RollbackCore &core, std::uint32_t terminalFrame) const
{
    return active_ && failure_ == Failure::None && terminalFrame != INVALID_FRAME &&
           core.LastSimulatedFrame() == terminalFrame && !core.HasRollbackRequest() &&
           atLeast(core.ConfirmedThroughAllRemotes(), terminalFrame) &&
           atLeast(core.AcknowledgedLocalThroughAllRemotes(), terminalFrame);
}

bool SessionChannel::Retire(const RollbackCore &core, std::uint32_t terminalFrame,
                            std::uint64_t nowMs)
{
    if (!CanRetire(core, terminalFrame)) return false;
    if (!ObserveClock(nowMs)) return false;
    if (previousSession_) return Fail(Failure::InvalidRetirement);
    for (std::uint8_t peer = 0; peer < session_.playerCount; ++peer)
    {
        if (peer == session_.localPlayer) continue;
        InputPacket packet{};
        packet.sessionId = session_.sessionId;
        packet.senderPlayer = session_.localPlayer;
        packet.playerCount = session_.playerCount;
        packet.sequence = ++sentSequence_[peer];
        packet.ackSequence = receivedSequence_[peer];
        packet.latestFrame = packet.ackFrame = terminalFrame;
        packet.senderFrame = terminalFrame + 1;
        if (!EncodeInputPacket(packet, &terminalAcks_[peer])) return Fail(Failure::InvalidRetirement);
    }
    previousSession_ = session_.sessionId;
    previousCount_ = session_.playerCount;
    previousLocal_ = session_.localPlayer;
    previousNeeded_.fill(false);
    for (std::uint8_t peer = 0; peer < previousCount_; ++peer)
        previousNeeded_[peer] = peer != previousLocal_;
    nextRetiredSend_ = nowMs;
    active_ = false;
    deferredInput_ = false;
    inputWait_.Reset();
    return SendRetired(nowMs);
}

std::uint32_t SessionChannel::PeerFrame(std::uint8_t peer) const
{
    return peer < MAX_PLAYERS ? peerFrame_[peer] : INVALID_FRAME;
}

const char *SessionChannel::ErrorText() const
{
    switch (failure_)
    {
    case Failure::None: return "";
    case Failure::InvalidConfiguration: return "Invalid netplay session configuration";
    case Failure::Transport: return "Peer transport disconnected";
    case Failure::HandshakeTimeout: return "Peer session handshake timed out";
    case Failure::MalformedPacket: return "Invalid peer packet";
    case Failure::ContractMismatch: return "Peer gameplay contracts differ";
    case Failure::InvalidPeer: return "Invalid peer seat";
    case Failure::InputConflict: return "Peer changed a confirmed input";
    case Failure::ConfirmedTimeout: return "Confirmed peer input stopped advancing";
    case Failure::ClockReversed: return "Network clock moved backwards";
    case Failure::InvalidCapture: return "Invalid local input capture";
    case Failure::InvalidRetirement: return "Invalid netplay retirement fence";
    }
    return "Unknown netplay failure";
}
} // namespace Netplay
