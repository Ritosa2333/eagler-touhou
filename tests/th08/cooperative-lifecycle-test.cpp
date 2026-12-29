#include "CooperativeLifecycle.hpp"
#include <cstdio>
#include <cassert>
#include <eagler/netplay/RollbackJournal.hpp>
#include "PlayerResources.hpp"
#include "../runtime/cooperative-life-cases.hpp"
#include <eagler/gameplay/CooperativeRules.hpp>
using namespace th08::multiplayer;
namespace {
bool check(bool condition,const char* message){if(!condition)std::fprintf(stderr,"FAIL: %s\n",message);return condition;}
bool allocate(void* raw,std::uint8_t,std::uint8_t target) noexcept {
    auto& accepted=*static_cast<bool*>(raw);
    return accepted&&target==1;
}
bool allocate_power(void* raw,std::uint8_t,std::uint8_t target) noexcept {
    return *static_cast<bool*>(raw)&&target==2;
}
bool allocate_any(void*,std::uint8_t,std::uint8_t) noexcept {return true;}
CooperativeFrameInput adjacent(){
    CooperativeFrameInput input{};
    for(int i=0;i<3;++i){input.seats[i].x=i*800;input.seats[i].y=38000;input.seats[i].lives=i;input.seats[i].available=true;input.seats[i].can_give=true;input.seats[i].can_receive=true;}
    return input;
}
struct LifeFixture {
    th08::GameGlobals shared{};
    th08::HighScore score{};
    th08::PilotResources bank[3]{};
    th08::PlayerResourceView views[3]{{shared,bank[0]}, {shared,bank[1]}, {shared,bank[2]}};
    th08::PlayerValues values[3]{{views[0],score}, {views[1],score}, {views[2],score}};
    CooperativeState state{};
    CooperativeFrameInput input{};
    unsigned held=0;
    void reset() {
        th08::multiplayer::reset(state,3);
        input=adjacent();
        held=0;
    }
    void place(unsigned seat,int lives,int x,bool spirit) {
        values[seat].set_lives(lives);
        auto& lane=input.seats[seat];
        lane.x=x*100;
        lane.available=lane.can_give=lane.can_receive=!spirit;
        if(spirit)enter_spirit(state,seat,1,-1);
    }
    void step(unsigned mask) {
        for(unsigned seat=0;seat<3;++seat){
            auto& lane=input.seats[seat];
            lane.lives=lives(seat);
            lane.focus=(mask&(1u<<seat))!=0;
            lane.focus_pressed=lane.focus&&!(held&(1u<<seat));
        }
        held=mask;
        const auto result=advance(state,input,allocate_any);
        result.apply_lives(values);
        for(unsigned i=0;i<result.count;++i)if(result.events[i].kind==CooperativeEventKind::Revive){
            auto& lane=input.seats[result.events[i].target];
            lane.available=lane.can_receive=lane.can_give=true;
        }
    }
    bool ghost(unsigned seat)const{return state.seats[seat].spirit;}
    int lives(unsigned seat)const{return int(bank[seat].lives);}
};
bool old_recording(){
    CooperativeState state;reset(state,3);
    auto input=adjacent();
    input.seats[0].lives=input.seats[1].lives=input.seats[2].lives=2;
    input.seats[0].focus=input.seats[0].focus_pressed=true;
    input.seats[2].x=100;
    for(int tick=0;tick<4;++tick)if(advance(state,input,allocate_any,nullptr,nullptr,true).count)return false;
    const auto old=advance(state,input,allocate_any,nullptr,nullptr,true);
    return check(old.count==1&&old.events[0].target==1&&old.life_change[0]==-1&&!old.life_change[1],
                 "old recordings use seat order and credit on pickup");
}
bool rescue_priority(){
    CooperativeState state;reset(state,3);auto input=adjacent();
    if(!enter_spirit(state,2,1,-1))return false;
    input.seats[2].available=false;input.seats[0].lives=2;
    input.seats[0].focus=true;input.seats[0].focus_pressed=true;
    for(int tick=1;tick<5;++tick){auto result=advance(state,input);if(result.count)return check(false,"rescue before fifth press");}
    const auto result=advance(state,input);
    if(!check(result.count==1&&result.events[0].kind==CooperativeEventKind::Revive&&result.events[0].target==2,"spirit takes priority over live low-life seat"))return false;
    if(!check(!state.seats[2].spirit&&state.seats[0].waiting_for_focus_release,"spirit revived once"))return false;
    for(int tick=0;tick<100;++tick)if(advance(state,input).count)return check(false,"holding focus repeated transfer");
    input.seats[0].focus=false;advance(state,input);
    return check(!state.seats[0].waiting_for_focus_release,"focus release rearms transfer");
}
bool item_allocation(){
    CooperativeState state;reset(state,2);auto input=adjacent();input.seats[0].lives=2;input.seats[1].lives=1;input.seats[0].focus=true;input.seats[0].focus_pressed=true;
    bool accepted=false;
    for(int tick=0;tick<5;++tick)if(advance(state,input,allocate,nullptr,&accepted).count)return check(false,"failed item allocation debited life");
    accepted=true;
    for(int tick=1;tick<5;++tick)if(advance(state,input,allocate,nullptr,&accepted).count)return check(false,"retry transferred before renewed taps");
    const auto result=advance(state,input,allocate,nullptr,&accepted);
    return check(result.count==1&&result.events[0].kind==CooperativeEventKind::LifeItem&&result.events[0].target==1,"targeted item commits after allocation");
}
bool power_gift(){
    CooperativeState state;reset(state,3);auto input=adjacent();
    input.seats[0].power=20;input.seats[1].power=50;input.seats[2].power=0;
    bool accepted=true;
    for(int tap=1;tap<5;++tap){
        input.seats[0].shoot=input.seats[0].shoot_pressed=true;
        if(advance(state,input,nullptr,allocate_power,&accepted).count)return check(false,"power given before fifth tap");
        input.seats[0].shoot=input.seats[0].shoot_pressed=false;
        advance(state,input,nullptr,allocate_power,&accepted);
    }
    input.seats[0].shoot=input.seats[0].shoot_pressed=true;
    const auto result=advance(state,input,nullptr,allocate_power,&accepted);
    return check(result.count==1&&result.events[0].kind==CooperativeEventKind::PowerItems&&
                 result.events[0].target==2,"five taps choose least-powered 3P recipient");
}
bool seat_order_breaks_equal_resource_ties(){
    CooperativeState state;reset(state,3);auto input=adjacent();
    enter_spirit(state,0,1,-1);enter_spirit(state,1,-1,1);
    input.seats[0].available=input.seats[1].available=false;
    input.seats[0].lives=input.seats[1].lives=0;input.seats[2].lives=3;
    input.seats[1].x=input.seats[2].x*2;
    input.seats[2].focus=input.seats[2].focus_pressed=true;
    for(int tick=0;tick<4;++tick)advance(state,input);
    const auto life=advance(state,input);
    if(!check(life.count==1&&life.events[0].target==0,"equal Spirit lives choose lower seat"))return false;

    reset(state,3);input=adjacent();
    input.seats[2].power=20;input.seats[0].power=input.seats[1].power=0;
    bool accepted=true;
    for(int tap=0;tap<5;++tap){
        input.seats[2].shoot=input.seats[2].shoot_pressed=true;
        const auto result=advance(state,input,nullptr,allocate_any,&accepted);
        if(tap==4)return check(result.count==1&&result.events[0].target==0,"equal Power chooses lower seat");
        input.seats[2].shoot=input.seats[2].shoot_pressed=false;
        advance(state,input,nullptr,allocate_any,&accepted);
    }
    return false;
}
bool stage_interactions(){
    CooperativeState state;reset(state,2);auto input=adjacent();
    input.seats[0].power=20;input.seats[1].power=0;
    input.seats[0].shoot=input.seats[0].shoot_pressed=true;
    advance(state,input);
    if(!check(state.seats[0].power_taps==1,"power tap recorded"))return false;
    enter_spirit(state,1,1,-1);
    begin_stage(state);
    return check(state.seats[0].power_taps==0&&state.seats[0].power_window==0&&
                 !state.seats[1].spirit&&state.wipe_progress==0&&!state.retry_pending,
                 "stage clears interaction and revives spirits");
}
bool power_gift_retry(){
    CooperativeState state;reset(state,3);auto input=adjacent();
    input.seats[0].power=20;input.seats[1].power=50;input.seats[2].power=0;
    bool accepted=false;
    for(int tap=0;tap<5;++tap){
        input.seats[0].shoot=input.seats[0].shoot_pressed=true;
        if(advance(state,input,nullptr,allocate_power,&accepted).count)return check(false,"rejected item allocation emitted power gift");
        input.seats[0].shoot=input.seats[0].shoot_pressed=false;
        advance(state,input,nullptr,allocate_power,&accepted);
    }
    if(!check(state.seats[0].power_taps==0,"rejected gift resets gesture"))return false;
    accepted=true;
    input.seats[0].shoot=input.seats[0].shoot_pressed=true;
    advance(state,input,nullptr,allocate_power,&accepted);
    input.seats[0].shoot=input.seats[0].shoot_pressed=false;
    for(int tick=0;tick<24;++tick)advance(state,input,nullptr,allocate_power,&accepted);
    return check(state.seats[0].power_taps==0&&state.seats[0].power_window==0,
                 "expired power gesture cannot cross the 24-tick window");
}
bool simultaneous_rescue_is_single_transfer(){
    CooperativeState state;reset(state,3);auto input=adjacent();
    enter_spirit(state,2,1,-1);input.seats[2].available=false;
    input.seats[0].lives=input.seats[1].lives=2;
    input.seats[0].focus=input.seats[1].focus=true;input.seats[0].focus_pressed=input.seats[1].focus_pressed=true;
    for(int tick=0;tick<4;++tick)if(advance(state,input).count)return false;
    const auto result=advance(state,input);
    return check(result.count==1&&result.events[0].kind==CooperativeEventKind::Revive&&
                 result.events[0].giver==0&&result.events[0].target==2,
                 "a second donor pays nothing when there is no free item slot");
}
bool donor_reserve_and_recipient_cap(){
    CooperativeState state;reset(state,2);auto input=adjacent();
    input.seats[0].focus=true;input.seats[0].focus_pressed=true;input.seats[0].lives=0;input.seats[1].lives=0;
    bool accepted=true;
    for(int tick=0;tick<100;++tick)if(advance(state,input,allocate,nullptr,&accepted).count)
        return check(false,"last playable life cannot be donated");
    reset(state,2);input.seats[0].lives=8;input.seats[1].lives=8;
    for(int tick=0;tick<100;++tick)if(advance(state,input,allocate,nullptr,&accepted).count)
        return check(false,"capped recipient cannot request life gift");
    return true;
}
bool rescue_range_and_replay(){
    CooperativeState state;reset(state,2);auto input=adjacent();
    enter_spirit(state,1,1,-1);input.seats[1].available=false;
    input.seats[0].lives=2;input.seats[0].focus=true;input.seats[0].focus_pressed=true;
    input.seats[1].x=input.seats[0].x+2001;
    for(int tick=0;tick<100;++tick)if(advance(state,input).count)
        return check(false,"outside 20px rescue range transferred a life");
    input.seats[1].x=input.seats[0].x+2000;
    for(int tick=0;tick<4;++tick)if(advance(state,input).count)return false;
    const CooperativeState snapshot=state;
    const auto first=advance(state,input);const CooperativeState result=state;
    state=snapshot;const auto replay=advance(state,input);
    return check(first.count==1&&replay.count==1&&first.events[0].kind==replay.events[0].kind&&
                 first.events[0].giver==replay.events[0].giver&&first.events[0].target==replay.events[0].target&&
                 state.seats[0].waiting_for_focus_release==result.seats[0].waiting_for_focus_release&&
                 state.seats[0].progress==result.seats[0].progress&&
                 !state.seats[1].spirit&&!result.seats[1].spirit,
                 "rescue threshold replay reproduces one event and policy state");
}
bool wipe(){
    CooperativeState state;reset(state,2);auto input=adjacent();
    enter_spirit(state,0,1,1);enter_spirit(state,1,-1,1);
    input.seats[0].available=input.seats[1].available=false;
    for(int tick=1;tick<180;++tick)if(advance(state,input).count)return check(false,"retry before 180 ticks");
    const auto result=advance(state,input);
    if(!check(result.count==1&&result.events[0].kind==CooperativeEventKind::Retry,"full wipe requests retry at 180"))return false;
    if(!check(advance(state,input).count==0,"retry requested only once"))return false;
    revive(state,0);
    return check(state.wipe_progress==0&&!state.retry_pending,"revival clears wipe countdown");
}
}
int main(){
    LifeFixture fixture;
    eagler::test::CheckLifeTransfers(fixture);
    Netplay::RollbackJournal journal;
    assert(journal.Reset({2,65536,16}));
    eagler::test::CheckCorrectedLifeTransfer(fixture,[&]{
        assert(journal.BeginFrame(8));
        assert(journal.Touch(&fixture.state,sizeof fixture.state));
        assert(journal.Touch(fixture.bank,sizeof fixture.bank));
        assert(journal.Touch(&fixture.held,sizeof fixture.held));
    },[&]{
        assert(journal.EndFrame());
        std::uint32_t restored=0;
        assert(journal.UndoTo(8,&restored)&&restored==8);
    });
    {
        CooperativeState state;reset(state,2);auto input=adjacent();enter_spirit(state,1,1,-1);
        input.seats[1].available=false;input.seats[0].lives=2;input.seats[0].focus=input.seats[0].focus_pressed=true;
        advance(state,input);input.seats[0].focus_pressed=false;
        for(unsigned i=0;i<100;++i)if(advance(state,input).count)return 1;
        if(!state.seats[1].spirit)return 1;
    }
return old_recording()&&rescue_priority()&&item_allocation()&&power_gift()&&seat_order_breaks_equal_resource_ties()&&power_gift_retry()&&stage_interactions()&&simultaneous_rescue_is_single_transfer()&&donor_reserve_and_recipient_cap()&&rescue_range_and_replay()&&wipe()?0:1;}
