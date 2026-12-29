#include "RollbackSession.hpp"
#include <eagler/netplay/InputRepairBudget.hpp>
#include <algorithm>
#include <cmath>
#include <cstring>

namespace th09::multiplayer {
bool RollbackSession::Begin(const Netplay::SessionConfig& session, std::uint64_t now, std::uint8_t inputDelay, Netplay::AdonisMode mode) {
    Clear();
    return Configure(session,now,inputDelay,mode);
}
bool RollbackSession::BeginMeasured(const Netplay::SessionConfig& session,std::uint64_t now,
                                  std::uint32_t requestedDelay,Netplay::AdonisMode mode,unsigned predictionReserve) {
    Clear();
    if(session.gameId!=9 || !startup_.Begin(session,now*1000,mode,requestedDelay,predictionReserve))
        return Fail("Invalid TH09 measured startup");
    startupSession_=session;startupNowUs_=now*1000;mode_=mode;measuring_=measured_=true;
    return true;
}
bool RollbackSession::Configure(const Netplay::SessionConfig& session,std::uint64_t now,
                               std::uint8_t inputDelay,Netplay::AdonisMode mode,unsigned predictionReserve) {
    if (session.playerCount != 2 || session.localPlayer > 1 || session.gameId != 9 || inputDelay > 9 || !Netplay::ValidAdonisMode(mode))
        return Fail("Invalid TH09 rollback session");
    auto negotiated = session;
    const bool localCharge=chargeRequested_&&mode!=Netplay::AdonisMode::Delay;
    if(localCharge)negotiated.gameplayAbi^=0x43504702u;
    charges_.begin(session.sessionId,session.localPlayer,localCharge);
    chargeChannel_.Begin(session.localPlayer,now);chargeNow_=now;
    if (inputDelay) negotiated.gameplayAbi ^= 0x49444c00u ^ inputDelay;
    negotiated.gameplayAbi = Netplay::AdonisGameplayAbi(negotiated.gameplayAbi, mode, inputDelay);
    if(measured_)negotiated.gameplayAbi^=0x4d530100u^(predictionReserve<<20);
    mode_ = mode; inputDelay_ = inputDelay;
    Netplay::CoreConfig config;
    config.sessionId = negotiated.sessionId;
    config.localPlayer = negotiated.localPlayer;
    config.playerCount = 2;
    config.inputDelay = inputDelay;
    config.maxRollbackFrames = History;
    config.allowPrediction = mode != Netplay::AdonisMode::Delay;
    // TH09: shot/charge 1, bomb 2, focus 4, menu 8, directions 0xf0.
    // Keep held charge instead of inventing a release edge; Bomb and menu
    // actions require actual input. Every eventual release is reconciled.
    config.predictableButtons = 1 | 4 | 0xf0;
    config.directionButtons = 0xf0;
    config.prediction = Netplay::InputPrediction::ConfirmedHold;
    // TH09 transmits a held absolute field target, not fresh displacement.
    // Both rollback modes retain that target (or the held joystick vector).
    // Actual moves, releases and metadata changes still use full input
    // comparison and undo; no device displacement is consumed again.
    config.directTouchIsAbsolute = mode != Netplay::AdonisMode::Delay;
    Netplay::SessionChannelConfig policy;
    policy.repairIntervalMs = Netplay::InputRepairBudget::StalledMs;
    policy.adonisPhase = mode != Netplay::AdonisMode::Rollback;
    policy.adonisPredictionFrames=predictionReserve;
    if (policy.adonisPhase) policy.inputResendMs = 16;
    if (!core_.Reset(config) || !gate_.Reset(negotiated) || !channel_.BeginSession(negotiated, now, policy))
        return Fail("TH09 rollback bootstrap failed");
    configured_ = true;
    return true;
}
void RollbackSession::Clear() {
    charges_=ChargeHistory{};
    chargeChannel_=ChargeChannel{};chargeNow_=0;
    channel_.Clear(); gate_.Clear(); core_.Clear();hashes_={};
    replayHashes_ = false;
    timeline_ = {};
    captures_ = corrections_ = resimulated_ = 0;
    configured_ = failed_ = invalidInput_ = false; error_ = "";
    mode_ = Netplay::AdonisMode::Rollback; inputDelay_ = 0; phaseDebtMs_ = 0;
    startup_=Netplay::AdonisStartup{};startupSession_={};startupNowUs_=0;
    measuring_=measured_=false;startupPending_.clear();
}
bool RollbackSession::PumpStartup(std::uint64_t now,std::uint64_t measurementNowUs) {
    startupNowUs_=measurementNowUs?measurementNowUs:now*1000;
    if(!measuring_)return startup_.Tick(transport_,startupNowUs_)||Fail(startup_.Error());
    std::vector<std::uint8_t> bytes;
    for(unsigned count=0;count<256&&transport_.Poll(&bytes);++count){
        if(Netplay::AdonisStartup::IsPacket(bytes.data(),bytes.size())){
            if(!startup_.Receive(transport_,bytes.data(),bytes.size(),startupNowUs_))return Fail(startup_.Error());
        }else{
            // A retried COMMIT may be overtaken in an impaired control model.
            // Defer only valid native HELLO/READY traffic, bounded in size and
            // count. It cannot open the native gate until we have committed D.
            Netplay::SessionPacket packet;
            if(!Netplay::DecodeSessionPacket(bytes.data(),bytes.size(),&packet))
                return Fail("TH09 peer sent gameplay before measured startup");
            if(packet.sessionId!=startupSession_.sessionId)continue;
            if(startupPending_.size()>=16)return Fail("TH09 startup control backlog exceeded");
            startupPending_.push_back(std::move(bytes));
            if(startup_.Ready())break;
        }
    }
    if(!startup_.Tick(transport_,startupNowUs_))return Fail(startup_.Error());
    if(startup_.Ready()){
        const auto choice=startup_.Selected();
        if(!Configure(startupSession_,now,std::uint8_t(choice.delay),mode_,choice.prediction))return false;
        measuring_=false;
    }
    return true;
}

std::uint32_t RollbackSession::RemoteInputFrontier() const {
    const auto confirmed = core_.ConfirmedThroughAllRemotes();
    return confirmed == Netplay::INVALID_FRAME ? 0 : confirmed + 1;
}
std::uint32_t RollbackSession::MissingRemoteInputs() const {
    const auto frontier = PredictionFrontier(), actual = RemoteInputFrontier();
    return frontier > actual ? frontier - actual : 0;
}
double RollbackSession::IntervalScale() const {
    return channel_.IntervalScale();
}
double RollbackSession::PacedElapsedMs(double elapsedMs) {
    if (!std::isfinite(elapsedMs) || elapsedMs < 0) return 0;
    phaseDebtMs_ += channel_.TakeAdonisDelayMs();
    const auto used = std::min(elapsedMs, phaseDebtMs_);
    phaseDebtMs_ -= used;
    return elapsedMs - used;
}
bool RollbackSession::Pump(std::uint64_t now, bool expectsInput,std::uint64_t measurementNowUs,
                           bool deferOrdinaryInput) {
    if(failed_)return false;
    if(measured_&&!PumpStartup(now,measurementNowUs))return false;
    if(measuring_)return true;
    if (!configured_ || failed_) return false;
    // Only a frontier capture already due at entry can replace Pump's older
    // ordinary input packet. Never hold ACKs through a replay or startup wait.
    const bool captureFollows = deferOrdinaryInput && expectsInput &&
        mode_ == Netplay::AdonisMode::Rollback && NeedsCapture();
    if (!channel_.Pump(gate_, core_, now, expectsInput && gate_.CanStart(), captureFollows)) return Fail(channel_.ErrorText());
    if (transport_.Recovering()) replayHashes_ = true;
    else if (replayHashes_ && transport_.IsOpen()) {
        replayHashes_ = false;
        const auto latest = Frame() / 120;
        for (auto index = latest > 1 ? latest - 1 : 1; index <= latest; ++index) {
            const auto& slot = hashes_[index % hashes_.size()];
            if (slot.hasLocal && slot.frame == index * 120 && !SendHash(slot)) replayHashes_ = true;
        }
    }
    chargeNow_=now;
    if(!chargeChannel_.Pump(transport_,charges_,now))return Fail("TH09 charge delivery failed");
    if (invalidInput_) return Fail("Invalid TH09 peer input");
    return !failed_;
}
bool RollbackSession::FlushDeferredInputs(std::uint64_t now) {
    // Even a rejected capture must finish the old ACK/retransmit obligation.
    // Keep the original title failure when the flush also reports an error.
    if (channel_.FlushDeferredInputs(core_, now)) return true;
    if (!failed_) Fail(channel_.ErrorText());
    return false;
}
bool RollbackSession::Verify(std::uint32_t frame,std::uint32_t hash) {
    auto& slot=hashes_[(frame/120)%hashes_.size()];
    if(slot.frame!=frame)slot={frame};slot.local=hash;slot.hasLocal=true;
    if(slot.hasRemote&&slot.remote!=hash)return Fail("TH09 confirmed world hash mismatch");
    if (!SendHash(slot)) replayHashes_ = true;
    return true;
}
bool RollbackSession::SendHash(const HashSlot& slot) {
    std::uint8_t packet[20]={'T','9','H','C'};const auto id=gate_.Config().sessionId;
    std::memcpy(packet+4,&id,8);std::memcpy(packet+12,&slot.frame,4);std::memcpy(packet+16,&slot.local,4);
    return transport_.SendControl(packet,sizeof(packet));
}
bool RollbackSession::Poll(std::vector<std::uint8_t>* bytes) {
    for(unsigned count=0;count<256;++count){
        if(invalidInput_||failed_)return false;
        if(!startupPending_.empty()){*bytes=std::move(startupPending_.front());startupPending_.pop_front();}
        else if(!transport_.Poll(bytes))return false;
        if(measured_&&Netplay::AdonisStartup::IsPacket(bytes->data(),bytes->size())){
            if(!startup_.Receive(transport_,bytes->data(),bytes->size(),startupNowUs_)){Fail(startup_.Error());return false;}
            continue;
        }
        bool chargePacket=false;
        if(!chargeChannel_.Receive(charges_,bytes->data(),bytes->size(),Frame(),chargePacket)){
            Fail("Invalid TH09 charge record");return false;
        }
        if(chargePacket)continue;
        if(bytes->size()==20&&!std::memcmp(bytes->data(),"T9HC",4)){
            std::uint64_t id;std::uint32_t frame,hash;
            std::memcpy(&id,bytes->data()+4,8);std::memcpy(&frame,bytes->data()+12,4);std::memcpy(&hash,bytes->data()+16,4);
            if(id!=gate_.Config().sessionId)continue;
            if(frame%120){Fail("Invalid TH09 hash frame");return false;}
            auto& slot=hashes_[(frame/120)%hashes_.size()];if(slot.frame!=frame)slot={frame};slot.remote=hash;slot.hasRemote=true;
            if(slot.hasLocal&&slot.local!=hash){Fail("TH09 confirmed world hash mismatch");return false;}continue;
        }
        Netplay::InputPacket packet;
        if(Netplay::DecodeInputPacket(bytes->data(),bytes->size(),&packet)&&packet.sessionId==gate_.Config().sessionId)
            for(unsigned i=0;i<packet.inputCount;++i)if(!ValidInput(packet.inputs[i])){invalidInput_=true;return false;}
        return true;
    }
    return false;
}
bool RollbackSession::NeedsCapture() const {
    return Ready() && !timeline_.Replaying() && !core_.HasLocalCapture(Frame());
}
bool RollbackSession::ValidInput(const Netplay::FrameInput& in) {
    if (!std::isfinite(in.x) || !std::isfinite(in.y) || in.touchBomb) return false;
    if (in.analogMode == Netplay::AnalogMode::None)
        return in.x == 0 && in.y == 0 && !in.unlimited && !in.touchUsed;
    if (in.analogMode == Netplay::AnalogMode::Joystick)
        return std::abs(in.x) <= 16 && std::abs(in.y) <= 16 && !in.unlimited;
    // The TH09 gameplay ABI interprets this as an absolute field target.
    // It is converted to velocity by GameSession on the simulated frame.
    return in.analogMode == Netplay::AnalogMode::DirectTouch &&
        std::abs(in.x) <= 4096 && std::abs(in.y) <= 4096;
}
bool RollbackSession::Capture(const Netplay::FrameInput& input, std::uint64_t now) {
    if (!NeedsCapture() || !ValidInput(input)) return Fail("Invalid or repeated TH09 input capture");
    if (!core_.ScheduleLocalInput(Frame(), input) || !channel_.LocalCaptured(core_, Frame(), now))
        return Fail("TH09 captured input send failed");
    ++captures_;
    return true;
}
bool RollbackSession::CaptureLocalCharge(u32 frame,const ChargeSample& sample){
    if(!charges_.Enabled())return true;
    if(frame!=Frame())return Fail("Invalid TH09 charge frame");
    const auto side=gate_.Config().localPlayer;
    if(!charges_.Get(side,frame)){
        std::array<u8,ChargeHistory::PacketBytes> packet{};
        if(!charges_.Publish(frame,sample,packet)||!chargeChannel_.Published(transport_,charges_,chargeNow_))
            return Fail("TH09 charge record send failed");
    }
    return true;
}
bool RollbackSession::CommitChargeFrame(u32 frame,const std::array<ChargeSample,2>& samples){
    if(!charges_.Enabled())return true;
    if(!CaptureLocalCharge(frame,samples[gate_.Config().localPlayer]))return false;
    return charges_.Applied(frame,samples)||Fail("TH09 charge result differs from its accepted record");
}
namespace {
using Recovery = Netplay::FrameDriver::Timeline::Recovery;
Recovery recovery(bool beforeRecovery) {
    return beforeRecovery ? Recovery::AfterPresent : Recovery::BeforeStep;
}
}

bool RollbackSession::MayStep(bool beforeRecovery) const {
    if (!Ready() || !charges_.CanAdvance(Frame(), History)) return false;
    if (!beforeRecovery) return !HasRollback();
    return mode_ == Netplay::AdonisMode::Rollback &&
           (!HasRollback() || Frame() - RollbackFrame() < History);
}
Netplay::FrameDecision RollbackSession::Prepare(bool beforeRecovery) const {
    if (!MayStep(beforeRecovery)) return {};
    const auto decision = timeline_.Prepare(core_, Frame(), false, recovery(beforeRecovery));
    if (!decision.canAdvance) return decision;
    for (unsigned seat = 0; seat < 2; ++seat)
        if (!ValidInput(decision.inputs[seat])) return {};
    return decision;
}
bool RollbackSession::Complete(const Netplay::FrameDecision& decision,bool beforeRecovery) {
    if (!MayStep(beforeRecovery) || !decision.canAdvance ||
        !ValidInput(decision.inputs[0]) || !ValidInput(decision.inputs[1]))
        return Fail("Invalid TH09 frame completion");
    if (!timeline_.Finish(core_, Frame(), decision, false, recovery(beforeRecovery)))
        return Fail("TH09 frame input changed during simulation");
    if (timeline_.Replaying()) {
        ++resimulated_;
        if (Frame() == timeline_.ReplayEnd() && !timeline_.FinishCorrection(core_))
            return Fail("TH09 correction did not reach the live frame");
    }
    return true;
}
bool RollbackSession::Restored(std::uint32_t frame) {
    if (mode_ == Netplay::AdonisMode::Delay || !Ready() || frame != RollbackFrame() || frame >= Frame())
        return Fail("Invalid TH09 restore frame");
    if (!timeline_.Rewind(core_, frame, 1, charges_.RollbackFrame()))
        return Fail("TH09 input history rewind failed");
    charges_.Restored(frame);
    ++corrections_;
    return true;
}
std::uint32_t RollbackSession::ConfirmedThrough() const {
    if (!Ready() || HasRollback()) return Netplay::INVALID_FRAME;
    const auto through = timeline_.Confirmed(core_);
    if (through == Netplay::INVALID_FRAME) return through;
    if(!charges_.Enabled())return through;
    const auto count=charges_.ConfirmedCount();return count?std::min(through,count-1):Netplay::INVALID_FRAME;
}
bool RollbackSession::ConfirmedInputs(std::uint32_t frame, std::array<Netplay::FrameInput, Netplay::MAX_PLAYERS>* out) const {
    const auto through = ConfirmedThrough();
    return through != Netplay::INVALID_FRAME && frame <= through && core_.ConfirmedInputs(frame, out);
}
bool RollbackSession::CanRetire() const {
    return Ready() && Frame() != 0 && !timeline_.Replaying() && !HasRollback()&&charges_.CanRetire(Frame()) &&
        channel_.CanRetire(core_, Frame() - 1);
}
bool RollbackSession::Retire(std::uint64_t now) {
    if (!CanRetire() || !channel_.Retire(core_, Frame() - 1, now)) return Fail("Unconfirmed TH09 retirement");
    configured_ = false;
    return true;
}
}
