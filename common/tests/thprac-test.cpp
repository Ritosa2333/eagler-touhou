#include <eagler/thprac/PracticeInput.hpp>
#include <eagler/thprac/PracticeKeyMonitor.hpp>
#include <eagler/thprac/PracticeSpeed.hpp>
#include <cassert>
#include <array>
using namespace eagler::thprac;
int main() {
    using Layout = PracticeKeyMonitor::KeyLayout;
    for (auto layout : {Layout{4,0x100}, Layout{8,0x200}}) {
        PracticeKeyMonitor keys;
        keys.g_record_key_aps=true;
        keys.record(layout,layout.shift==4?0x115:0x219);
        assert(keys.g_keys_down[Key_Z] && keys.g_keys_down[Key_Shift]);
        assert(keys.g_keys_down[Key_Up] && keys.g_keys_down[Key_Ctrl]);
        assert(!keys.g_key_mask[Key_C] && !keys.g_key_mask[Key_D]);
        assert(keys.g_aps_cur==4);
        keys.record(layout,0);
        assert(keys.g_aps_cur==8);
        assert(keys.csv().find("frame,aps,up,down,left,right,Z,X,C,D,Ctrl,Shift\n1,4,")==0);
        keys.clear_record();
        assert(keys.g_recorded_keys.empty() && keys.g_aps_cur==8);
    }
    PracticeKeyMonitor monitor;
    monitor.g_record_key_aps=true;
    monitor.record({8,0x200},0x19);
    monitor.record({8,0x200},0);
    assert(monitor.csv()=="frame,aps,up,down,left,right,Z,X,C,D,Ctrl,Shift\n"
                          "1,3,O,-,-,-,O,-,-,-,-,O\n2,6,-,-,-,-,-,-,-,-,-,-\n");
    monitor.clear_record();
    assert(monitor.g_recorded_aps.empty() && monitor.g_aps_cur==6);
    monitor={};
    for(int i=0;i<60;i++) monitor.record({8,0x200},1);
    assert(monitor.g_aps_cur==1);
    monitor.record({8,0x200},1); assert(monitor.g_aps_cur==0);
    monitor.record({8,0x200},0); assert(monitor.g_aps_cur==1);
    PracticeKeyMonitor switched;
    switched.record({8,0,0x200},0x200);
    assert(switched.g_keys_down[Key_C] && !switched.g_keys_down[Key_Ctrl]);
    switched.record({8,0x200,0xa00},0x200);
    assert(!switched.g_keys_down[Key_C] && switched.g_keys_down[Key_Ctrl]);
    switched.record({8,0x200,0xa00},0xa00);
    assert(switched.g_keys_down[Key_C]);
    switched.record({4,0x100},0);
    assert(!switched.g_keys_down[Key_C] && !switched.g_key_mask[Key_C]);
    PracticeInput input;
    std::array<std::uint8_t,256> state{};
    input.enable_auto_shoot=true; input.shoot_key_DIK=65;
    for(int cancelKey : {90,88}) {
        state.fill(0); state[65]=128;
        input.apply(state.data()); assert(input.is_auto_shooting && state[90]==128);
        state[90]=0; input.apply(state.data()); assert(input.is_auto_shooting && state[90]==128);
        state.fill(0); input.apply(state.data()); assert(input.is_auto_shooting && state[90]==128);
        state.fill(0); state[cancelKey]=128;
        input.apply(state.data()); assert(!input.is_auto_shooting);
    }
    input.disable_xkey=input.disable_shiftkey=input.disable_zkey=true;
    state[67]=state[90]=state[160]=state[161]=128;
    input.apply(state.data());assert(!state[88]&&!state[67]&&!state[90]&&!state[160]&&!state[161]);
    input.force_shiftkey=true;input.apply(state.data());assert(state[160]==128&&state[161]==128);
    input.enable_fast_retry=true; input.begin_retry(0);assert(!input.fast_retry_count_down);
    input.begin_retry(1);
    assert(input.fast_retry_count_down==15);
    for(int i=15;i>0;--i){state.fill(0);input.apply(state.data());assert(state[27]==128);assert(bool(state[82])==(i==1));input.gui_tick();}
    assert(!input.fast_retry_count_down);
    input.reset();assert(!input.fast_retry_count_down&&!input.is_auto_shooting&&!input.last_is_auto_shoot_key_down);
    PracticeSpeed speed;
    assert(speed.interval(false,false,false,false)==1./60.);
    assert(speed.interval(true,false,true,false)==1./15.);
    speed.fps_replay_fast=180;assert(speed.interval(true,true,false,false)==1./180.);
    speed.fps_debug_acc=1;
    assert(speed.interval(false,false,false,true)==1./180.);
    speed.fps_replay_fast=1201;
    assert(speed.interval(true,true,false,false)==1./9999.);
    assert(speed.interval(false,false,false,true)==1./9999.);
    PracticeCadence clock;
    assert(clock.advance(.1)==4);
    clock.reset(); clock.period=1./120.; assert(clock.advance(1./60.)==2);
    clock.reset(); clock.period=1./15.;
    assert(clock.advance(1./30.)==0);
    assert(clock.advance(1./30.)==1);
}
