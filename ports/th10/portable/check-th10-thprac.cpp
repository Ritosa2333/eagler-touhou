#include "thprac_th10.cpp"
#include "../portable/input/MotionTrack.hpp"
#include <cassert>
#include <set>

using namespace th10;
using namespace THPrac;
using namespace THPrac::TH10;

namespace {
std::vector<u8> fake_replay(){
    std::vector<u8> bytes(0x68,0);
    const u32 signature=0x72303174u;std::memcpy(bytes.data(),&signature,4);
    bytes[4]=5;
    const u32 user_offset=0x68;std::memcpy(bytes.data()+0xc,&user_offset,4);
    const char info[4]={'i','n','f','o'};const u32 length=12+sizeof(info);
    const u32 at=u32(bytes.size());bytes.resize(at+length,0);
    std::memcpy(bytes.data()+at,"USER",4);std::memcpy(bytes.data()+at+4,&length,4);
    std::memcpy(bytes.data()+at+12,info,sizeof(info));
    return bytes;
}
touhou::input::MotionTrack touched(){
    touhou::input::MotionTrack motion;
    motion.begin(0,true,false,true);
    motion.record(0,true,1.5f,-2.5f);
    return motion;
}
}

int main(){
    std::set<int> sections;
    for(unsigned stage=0;stage<7;++stage){
        for(const auto& group:th_sections_cba[stage])for(auto id:group){
            if(!id)continue;
            sections.insert(id);
            assert(section_valid(stage,id));
            assert(!section_valid((stage+1)%7,id));
        }
        const auto& c=THGuiPrac::mChapterSetup[stage];
        for(int n=0;n<=c[0]+c[1]+1;++n)
            assert(section_valid(stage,10100+stage*100+n)==(n>0&&n<=c[0]+c[1]));
    }
    assert(sections.size()==68);
    thPracParam.Reset();
    thPracParam.mode=1;
    thPracParam.stage=4;
    thPracParam.section=TH10_ST5_BOSS1;
    thPracParam.score=9876543210LL;
    thPracParam.faith=250000;
    thPracParam.life=9;
    for(int shot=0;shot<6;++shot)for(int power:{0,19,20,39,40,59,60,79,80,100}){
        thPracParam.power=power;
        std::vector<u8> plain(0x198+128+1,0xcc);
        plain[0x50]=shot/3;
        plain[0x54]=shot%3;
        th10_rep_power_fix(plain.data(),0x198+127);
        assert(plain[0x198]==0xcc);
        th10_rep_power_fix(plain.data(),0x198+128);
        assert(plain[0x197]==0xcc&&plain.back()==0xcc);
        assert(std::all_of(plain.begin()+0x198,plain.end()-1,[](auto b){return b==0;})==(power<20));
    }
    auto replay=fake_replay();
    THPracParam found{};
    auto load=[&]{return ReplayLoadParam(replay,found,"t10r",THGuiPrac::mChapterSetup,th_sections_cba,th_sections_cbt);};
    assert(!load());
    const auto vanilla=replay;
    assert(!THSaveReplay(replay,replay.size()+1)&&replay==vanilla);
    assert(THSaveReplay(replay,UINT32_MAX)&&load());
    assert(found.stage==4&&found.section==thPracParam.section&&found.score==thPracParam.score&&found.faith==250000);
    const auto prac=replay;
    replay.pop_back();
    assert(!load());
    replay=prac;
    const auto tail=touched().trailer(10);
    replay.insert(replay.end(),tail.begin(),tail.end());
    assert(load());
    touhou::input::MotionTrack playback;
    assert(playback.load(replay.data(),replay.size(),10));
    float x=0,y=0;
    playback.playing=true;
    assert(playback.playback(0,x,y)&&x==1.5f&&y==-2.5f);
    thPracParam.section=TH10_ST1_BOSS1;
    replay=vanilla;
    assert(THSaveReplay(replay,UINT32_MAX)&&!load());
}
