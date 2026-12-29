#include "NetplayRuntime.hpp"
#include "correction-end.hpp"

#include <array>
#include <cassert>
#include <cstdint>

#if defined(TH11_MULTIPLAYER)
namespace game = th11::multiplayer;
#elif defined(TH12_MULTIPLAYER)
namespace game = th12::multiplayer;
#endif

namespace {
using namespace Netplay;
using Inputs = std::array<FrameInput,MAX_PLAYERS>;

struct Match {
    std::array<game::NetplayRuntime,MAX_PLAYERS> peers;
    unsigned count;
    explicit Match(unsigned seats,unsigned mode):count(seats) {
        for(unsigned i=0;i<count;++i){
            game::SessionSetup setup;
            setup.version=game::SessionSetup::Version;
            setup.mode=mode;setup.automatic=false;setup.session_id=193;
            setup.player_count=count;setup.local_player=i;setup.build={11,12,13,14};
            setup.selections={0,1,count==3?2u:0u};
            assert(peers[i].Reset(setup));
        }
        for(bool ready:{false,true}){
            for(unsigned i=0;i<count;++i)for(unsigned j=0;j<count;++j)if(i!=j)
                assert(peers[i].ApplySession(ready?peers[j].Ready():peers[j].Hello())==SessionPacketResult::Accepted);
            if(!ready)for(unsigned i=0;i<count;++i)peers[i].MarkLocalReady();
        }
        assert(local().CanStart());
    }
    game::NetplayRuntime& local(){return peers[0];}
    static FrameInput input(unsigned seat,unsigned frame){return FrameInput(1u<<((seat+frame)%3+4));}
    void capture(unsigned frame){
        assert(local().NeedsCapture()&&local().CaptureFrame()==frame);
        assert(local().Capture(frame,input(0,frame)));
    }
    void receive(unsigned frame){
        for(unsigned seat=1;seat<count;++seat){
            const auto result=local().SubmitRemote(seat,frame,input(seat,frame));
            assert(result==RemoteInputResult::Accepted||result==RemoteInputResult::Duplicate);
        }
    }
    Inputs step(unsigned frame,bool predicted){
        auto& r=local();
        const auto decision=r.Prepare(frame);
        assert(decision.canAdvance&&bool(decision.predictedMask)==predicted);
        assert(r.MarkSimulated(frame,decision)&&r.NextFrame()==frame+1);
        return decision.inputs;
    }
};

void run(unsigned seats,unsigned mode){
    Match match(seats,mode);
    auto& r=match.local();
    match.capture(0);
    assert(!r.Prepare(0).canAdvance);
    match.receive(0);
    match.step(0,false);
    if(mode==1){
        assert(!r.SetWorldReady(true)&&r.CommittedThrough()==0);
        match.capture(1);
        assert(!r.Prepare(1).canAdvance);
        match.receive(1);match.step(1,false);
        assert(r.CommittedThrough()==1);
        return;
    }
    assert(r.SetCommitLimit(0)&&r.SetWorldReady(true));
    constexpr unsigned end=6;
    for(unsigned frame=1;frame<end;++frame){
        match.capture(frame);match.step(frame,true);
    }
    match.capture(end);
    assert(!r.SetCommitLimit(end-1));
    assert(r.SubmitRemote(1,4,Match::input(1,4))==RemoteInputResult::RollbackRequired);
    assert(!r.BeginCorrection(3)&&r.BeginCorrection(4));
    match.step(4,seats==3);
    assert(r.SubmitRemote(seats-1,1,Match::input(seats-1,1))==RemoteInputResult::RollbackRequired);
    assert(!r.EndCorrection(true)&&!r.RestartCorrection(0)&&r.RestartCorrection(1));
    assert(r.NextFrame()==1&&r.CorrectionEnd()==end&&r.CommittedThrough()==0);
    for(unsigned frame=1;frame<=end;++frame)match.receive(frame);
    Inputs recorded{};
    for(unsigned frame=1;frame<end;++frame){
        const auto used=match.step(frame,false);
        for(unsigned seat=0;seat<seats;++seat)assert(used[seat]==Match::input(seat,frame));
        assert(!r.SetCommitLimit(frame)&&!r.ConfirmedInputs(frame,recorded));
#if defined(TH11_MULTIPLAYER)
        // Only TH11 closes exact journal records during a replay slice.
        assert(r.OutputLimit(false)==INVALID_FRAME&&r.OutputLimit(true)==frame);
        assert(!r.CommitReconciledPrefix(frame+1)&&r.CommitReconciledPrefix(frame));
        assert(r.CommittedPrefixInputs(frame,recorded)&&recorded==used);
        assert(!r.CommitReconciledPrefix(frame-1));
#else
        assert(r.OutputLimit()==INVALID_FRAME&&r.CommittedThrough()==0);
#endif
    }
    check_correction_end(r,end);
    assert(r.EndCorrection()&&r.SetCommitLimit(end-1)&&!r.SetCommitLimit(end));
    assert(r.CaptureFrame()==end+1&&!r.NeedsCapture());
    match.step(end,false);
    assert(r.SetCommitLimit(end)&&!r.SetCommitLimit(end-1));
    for(unsigned frame=0;frame<=end;++frame){
        assert(r.ConfirmedInputs(frame,recorded));
        for(unsigned seat=0;seat<seats;++seat)assert(recorded[seat]==Match::input(seat,frame));
    }
    assert(r.SetWorldReady(false));
    r.Clear();
    assert(!r.Correcting()&&r.CommittedThrough()==INVALID_FRAME&&r.NextFrame()==0);
}
}
int main(){
    for(unsigned seats:{2u,3u})for(unsigned mode:{0u,1u,2u})run(seats,mode);
}
