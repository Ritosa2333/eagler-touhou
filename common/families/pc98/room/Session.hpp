#pragma once
#include "Frames.hpp"
#include <eagler/netplay/FrameDriver.hpp>
#include <eagler/netplay/SessionChannel.hpp>
#include <limits>

namespace eagler::pc98 {
// A session owns only network and simulation time. The platform decides
// when to pump the connection, and the game stores checkpoints and output.
class Session {
    using CoreConfig=Netplay::CoreConfig;
    using FrameInput=Netplay::FrameInput;
    using AnalogMode=Netplay::AnalogMode;
    Netplay::SessionChannel channel_;
    Netplay::SessionGate gate_;
    Netplay::RollbackCore core_;
    Netplay::FrameDriver::Timeline timeline_;
    Netplay::FrameDecision decision_{};
    unsigned capture_=0, title_=0, count_=0;

    static FrameInput ToFrame(unsigned title,std::uint64_t value) {
        const auto axis=[](unsigned raw){ return float(int(raw&16383u)-(raw&8192u?16384:0)); };
        FrameInput input;
        if (title==1) {
            input.buttons=std::uint16_t(value);
            if (value&(1ull<<30)) {
                input.x=axis(unsigned(value>>16));
                input.analogMode=value&(1ull<<31)?AnalogMode::DirectTouchBegin:AnalogMode::DirectTouchDelta;
            }
        } else {
            input.buttons=std::uint16_t((value&4095)|((value>>40&15)<<12));
            input.x=axis(unsigned(value>>12));
            input.y=axis(unsigned(value>>26));
            if (value&(1ull<<44)) input.analogMode=AnalogMode::DirectTouchBegin;
            else if (input.x || input.y) input.analogMode=AnalogMode::DirectTouchDelta;
        }
        return input;
    }

    static std::uint64_t FromFrame(unsigned title,const FrameInput& input) {
        const auto valid=[](float v){ return v>=-8192 && v<=8191 && int(v)==v; };
        const auto axis=[](float v){ return std::uint64_t(int(v)&16383); };
        const bool begin=input.analogMode==AnalogMode::DirectTouchBegin;
        const bool touch=begin || input.analogMode==AnalogMode::DirectTouchDelta;
        if (!Netplay::IsValidFrameInput(input) || !valid(input.x) || !valid(input.y) ||
            (!touch && input.analogMode!=AnalogMode::None) || input.unlimited || input.touchUsed || input.touchBomb)
            return std::numeric_limits<std::uint64_t>::max();
        if (title==1) return input.buttons|(touch?((1ull<<30)|(std::uint64_t(begin)<<31)|(axis(input.x)<<16)):0);
        return (input.buttons&4095)|(std::uint64_t(input.buttons>>12)<<40)|(axis(input.x)<<12)|
            (axis(input.y)<<26)|(std::uint64_t(begin)<<44);
    }

public:
    explicit Session(Netplay::PeerTransport& transport) : channel_(transport) {}
    bool Begin(const RoomRules& rules,const std::array<std::uint32_t,2>& id,unsigned abi,
               unsigned mode,unsigned delay,std::uint64_t now,bool handoff=false) {
        const unsigned title=rules.title;
        // The mixed-room browser reactor supports the first three cores.
        // The native DOSBox-X machine has a separate execution identity.
#ifdef EAGLER_WASI_BROWSER_PEER
        constexpr unsigned lastTitle=3;
#else
        constexpr unsigned lastTitle=4;
#endif
        if (title<1 || title>lastTitle || rules.players<2 || rules.players>(title==3?2u:3u) ||
            rules.seat>=rules.players || mode>2 || delay>9) return false;
        title_=title;
        count_=rules.players;
        capture_=0;
        timeline_={};
        decision_={};
        CoreConfig config{};
        config.playerCount=std::uint8_t(rules.players);
        config.localPlayer=std::uint8_t(rules.seat);
        config.sessionId=id[0]|(std::uint64_t(id[1])<<32);
        config.inputDelay=std::uint8_t(delay);
        // A native DOSBox-X continuation includes the worker call stack.
        // TH04 can only enter a tick after all exact inputs arrive.
        config.allowPrediction=mode==0 && title!=4;
        config.predictAnalog=false;
        config.recheckPredictionFrontier=true;
        config.maxRollbackFrames=title==3?16:title==2?6:8;
        config.predictableButtons=title==1?15:title==2?0x41f:13935;
        config.directionButtons=title==2?15:3;
        config.maxDirectionPredictionFrames=title==1?6:title==2?2:16;
        const Netplay::SessionConfig session{config.sessionId,rules.seed,abi,title,config.playerCount,config.localPlayer};
        Netplay::SessionChannelConfig policy;
        policy.pendingRoomHandoff=handoff;
        return gate_.Reset(session) && core_.Reset(config) && channel_.BeginSession(session,now,policy);
    }
    void Clear() { channel_.Clear(); }
    bool EnableRoomWaiting(const std::array<std::uint32_t,2>& id) {
        return channel_.EnableRoomWaiting(core_,id[0]|(std::uint64_t(id[1])<<32));
    }
    bool Waiting() const { return channel_.WaitingForConfirmedInput(); }
    bool Pump(std::uint64_t now) { return channel_.Pump(gate_,core_,now,Ready()); }
    unsigned Error() const { return unsigned(channel_.Error()); }
    bool Ready() const { return gate_.CanStart(); }
    bool NeedsInput() const { return Ready() && capture_<=timeline_.LiveFrame(core_); }
    bool Capture(std::uint64_t value,std::uint64_t now) {
        if (!NeedsInput() || !core_.ScheduleLocalInput(capture_,ToFrame(title_,value)) ||
            !channel_.LocalCaptured(core_,capture_,now)) return false;
        ++capture_;
        return true;
    }
    unsigned Correction() const { return core_.RollbackFrame(); }
    bool Rewind(unsigned frame) { return timeline_.Rewind(core_,frame,1); }
    unsigned ReplayEnd() const { return timeline_.ReplayEnd(); }
    bool Replaying() const { return timeline_.Replaying(); }
    unsigned Confirmed() const { return timeline_.ConfirmedPrefix(core_); }
    void Discard(unsigned frame) { core_.DiscardSimulatedBefore(frame); }
    unsigned Next() const { return timeline_.Next(core_); }
    enum class Action { Wait, Advance, Invalid };
    Action Prepare(RoomFrame& row,bool exact=false) {
        row=RoomFrame{Next()};
        decision_=timeline_.Prepare(core_,row.frame,exact);
        if (!decision_.canAdvance) return Action::Wait;
        for (unsigned i=0;i<count_;++i) {
            row.inputs[i]=FromFrame(title_,decision_.inputs[i]);
            if (row.inputs[i]==std::numeric_limits<std::uint64_t>::max()) return Action::Invalid;
        }
        return Action::Advance;
    }
    bool Predicted() const { return decision_.predictedMask!=0; }
    bool Finish(unsigned frame) {
        if (!timeline_.Finish(core_,frame,decision_)) return false;
        if (Replaying() && Next()==ReplayEnd()) return timeline_.FinishCorrection(core_);
        return true;
    }
};
}
