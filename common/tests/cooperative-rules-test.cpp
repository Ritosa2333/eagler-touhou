#include <eagler/gameplay/CooperativeRules.hpp>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <initializer_list>
using namespace eagler::cooperative;

static void fifth_press_uses_current_players() {
    for (int near : {1, 2}) {
        int scans = 0, commits = 0, lives[] = {2, 2, 2};
        std::uint8_t taps = 0;
        const auto press = [&](bool edge, bool available) {
            return TryLifeTransfer(taps, edge, true, [&](LifeRecipient& best) {
                ++scans;
                if (available)
                    for (int seat : {2, 1}) best.consider(seat, false, lives[seat], seat == near ? 1 : 4);
            }, [&](const LifeRecipient& result) {
                ++commits;
                --lives[0];
                ++lives[result.seat];
                return true;
            });
        };
        for (unsigned i = 0; i < 4; ++i) {
            assert(!press(true, false));
            assert(!press(false, true));
        }
        assert(scans == 0 && commits == 0);
        const auto before = taps;
        assert(!press(true, false) && scans == 1 && commits == 0 && lives[0] == 2);
        taps = before; // A correction changes who can receive on this step.
        assert(press(true, true) && scans == 2 && commits == 1);
        assert(lives[0] == 1 && lives[near] == 3 && lives[3-near] == 2);
        assert(!press(false, true) && commits == 1);
    }
    LifeRecipient best;
    best.consider(0, false, 1, 1);
    best.consider(1, false, 0, 4);
    assert(best.seat == 1);
    best.consider(2, true, 0, 9);
    assert(best.seat == 2);
}

static void team_wipe_counts_consecutive_logic_steps() {
    unsigned frames = 0;
    for (int i = 1; i < 180; ++i) assert(!AdvanceTeamWipe(frames, true));
    assert(!AdvanceTeamWipe(frames, false) && frames == 0); // revived just in time
    for (int i = 1; i < 180; ++i) assert(!AdvanceTeamWipe(frames, true));
    const auto before = frames;
    assert(AdvanceTeamWipe(frames, true));
    for (int i = 0; i < 180; ++i) assert(!AdvanceTeamWipe(frames, true));
    assert(frames == 180);
    frames = before; // roll back the final step
    assert(AdvanceTeamWipe(frames, true));
    assert(!AdvanceTeamWipe(frames, false) && frames == 0);
}

int main(){
    team_wipe_counts_consecutive_logic_steps();
    fifth_press_uses_current_players();
    std::uint8_t state=0;
    assert(!AdvanceLifeTransfer(state,true,true)&&TapCount(state)==1);
    for(unsigned i=0;i<24;++i)assert(!AdvanceLifeTransfer(state,false,true));
    assert(!AdvanceLifeTransfer(state,true,true)&&TapCount(state)==1); // expired
    state=0;assert(!AdvanceLifeTransfer(state,true,true));
    for(unsigned i=0;i<23;++i)AdvanceLifeTransfer(state,false,true);
    assert(!AdvanceLifeTransfer(state,true,true)&&TapCount(state)==2); // exactly 24 apart
    AdvanceLifeTransfer(state,false,false);assert(state==0); // shoot/range/life gate
    for(unsigned i=0;i<4;++i)assert(!AdvanceLifeTransfer(state,true,true));
    const auto before=state;assert(AdvanceLifeTransfer(state,true,true)&&state==0);
    state=before;assert(AdvanceLifeTransfer(state,true,true)&&state==0); // rollback
    assert(!AdvanceLifeTransfer(state,true,true));
    for(unsigned i=0;i<100;++i)assert(!AdvanceLifeTransfer(state,false,true));
    assert(state==0); // held Shift never donates
    LifeRecipient life;
    assert(life.seat == -1);
    life.consider(2, false, 0, 16);
    life.consider(1, true, 4, 16);
    life.consider(0, false, 0, 16);
    assert(life.seat == 1);
    life.consider(2, true, 3, 16);
    assert(life.seat == 2);
    life.consider(0, true, 3, 16);
    assert(life.seat == 0);
    life.consider(1, true, 3, 1);
    assert(life.seat == 1); // distance also breaks a tie between two ghosts
    PowerRecipient gift;
    gift.consider(2, 60, 12);
    gift.consider(1, 100, 20);
    assert(gift.seat == 1);
    gift.consider(0, 61, 12);
    assert(gift.seat == 1);
    int power[]={96,30,24},step[]={20,12,12};bool alive[]={true,true,true};
    const auto select=[&]{return LowestPower(3,[&](unsigned i){return alive[i];},[&](unsigned i){return power[i];},[&](unsigned i){return step[i];});};
    assert(select()==2);power[1]=24;assert(select()==1);alive[1]=false;assert(select()==2);
    alive[2]=false;assert(select()==0);alive[0]=false;assert(select()==-1);
    int distance[]={1,9,4};bool needs[]={false,true,true};
    alive[0]=alive[1]=alive[2]=true;
    const auto nearest=[&]{return NearestPowerRecipient(3,[&](unsigned s){return alive[s];},
        [&](unsigned s){return needs[s];},[&](unsigned s){return distance[s];});};
    assert(nearest()==2);needs[1]=needs[2]=false;assert(nearest()==0);
    needs[2]=true;alive[2]=false;assert(nearest()==0); // Unused/ghost seats cannot receive.
    needs[1]=true;assert(nearest()==1);needs[0]=true;distance[0]=9;assert(nearest()==0);
    alive[0]=alive[1]=false;assert(nearest()==-1);
    static_assert(DeathbombFrames(6)==12&&DeathbombFrames(8)==16);
    std::puts("cooperative gestures, timeout boundary, rollback and normalized Power order: PASS");
}
