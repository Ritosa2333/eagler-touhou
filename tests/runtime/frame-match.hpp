#pragma once

#include "NetplayRuntime.hpp"
#include <array>
#include <cassert>

namespace FrameTest {
using namespace Netplay;
using Inputs = std::array<FrameInput,MAX_PLAYERS>;

template<class Runtime, class Setup>
struct Match {
    std::array<Runtime,MAX_PLAYERS> peers;
    unsigned count;
    explicit Match(unsigned seats,unsigned mode,Setup setup={}):count(seats) {
        for(unsigned i=0;i<count;++i){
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
    Runtime& local(){return peers[0];}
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

} // namespace FrameTest
