#include "game/ShotManager.hpp"
#include "game/Replay.hpp"
#include "game/ShotDamageTh14.hpp"
#include <cstdio>
#include <cstring>
#include <stdexcept>

namespace {
void check(bool value,const char* message){if(!value)throw std::runtime_error(message);}
th11::u32 bits(float value){th11::u32 result;std::memcpy(&result,&value,4);return result;}
float from_bits(th11::u32 value){float result;std::memcpy(&result,&value,4);return result;}
void fallback(bool bounded,th11::u32 scratch,float previous,th11::u32 expected,bool journal=false){
    using namespace th11;
    ReplayBeamRules rules;
    const u8 tag[8]={1,0,0,0,u8(bounded)};
    const u8 record[20]={1};
    check(rules.read(0x42343154,tag,sizeof tag),"beam rule tag rejected");
    if(journal)check(rules.read(0x52434552,record,sizeof record),"beam journal rejected");
    NativeStackTh14 stack;stack.scratch=scratch;stack.bounded_beam_fallback=rules.use_bounds();
    ShotState shot;shot.th14_beam_length=previous;shot.timer.current=shot.timer.previous=0;
    ShotPlayer player;player.th14_native_stack=&stack;
    Th14DamageArea area;area.size={0,8};Th14BeamHit result;
    check(shot_th14_beam_hit(shot,player,area,{0,1000,0},nullptr,1,0,result),"beam callback failed");
    check(bits(shot.th14_beam_length)==expected&&bits(area.size.x)==expected,"beam rule output differs");
}
}
int main(){
    try{
        th11::ReplayBeamRules rules;
        const th11::u8 tag[8]={1,0,0,0,1},invalid[20]={8},valid[20]={7};
        check(!rules.read(0x42343154,tag,7),"short tag accepted");
        check(rules.read(0x52434552,invalid,20)&&!rules.journal,"invalid stage enabled journal");
        check(rules.read(0x52434552,valid,20)&&rules.read(0x42343154,tag,8)&&!rules.use_bounds(),"journal order changed beam rule");
        check(!rules.read(0x42343154,tag,8),"duplicate tag accepted");
        // Legacy retail fallback preserves the quiet NaN payload and finite overflow.
        fallback(false,0x7ffffffeu,24,0x7ffffffeu);
        fallback(false,0x7f7fffffu,24,0x7f7fffffu);
        fallback(true,0x7ffffffeu,24,bits(24));
        fallback(true,0x7f7fffffu,24,bits(24));
        fallback(true,0x7f7fffffu,-1,bits(0));
        fallback(true,0x7f7fffffu,600,bits(530));
        fallback(true,0x7f7fffffu,from_bits(0x7ffffffeu),bits(0));
        fallback(false,0x42800000u,24,bits(72));
        fallback(true,0x42800000u,24,bits(72));
        fallback(true,0x7ffffffeu,24,0x7ffffffeu,true);
        return 0;
    }catch(const std::exception& error){std::fprintf(stderr,"%s\n",error.what());return 1;}
}
