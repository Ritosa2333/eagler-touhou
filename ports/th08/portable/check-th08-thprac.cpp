#include "thprac_th08.cpp"
#include <cassert>
namespace practice=THPrac::TH08;
int main(){
    practice::THPracParam p{};
    p.mode=1;p.stage=5;p.section=practice::TH08_ST5_BOSS1;
    p.score=9876543210LL;p.gauge=-5000;p.time=7200;p.value=123450;
    p.night=7;p.familiar=250;p.rank=40;p.rankLock=true;
    auto data=p.GetJson();
    practice::THPracParam decoded{};
    assert(decoded.ReadJson(data)&&practice::matches(decoded));
    assert(decoded.score==p.score&&decoded.gauge==p.gauge&&decoded.rankLock&&decoded.rank==40);
    decoded.stage=4;
    assert(!practice::matches(decoded));
    decoded=p;decoded.rank=100;
    assert(!practice::matches(decoded));
    decoded=p;decoded.sp1_pts=true;decoded.bsX=161;decoded.bsY=48;
    assert(!practice::matches(decoded));
    for(std::string invalid:{"","null","[]","{","{}","{\"game\":\"th07\"}"})assert(!decoded.ReadJson(invalid));
    for(int i=0;i<17;++i){
        p.stage=9;p.section=practice::TH08_LW_1+i;
        assert(practice::matches(p));
        p.stage=practice::runtimeStage(p);
        assert(!practice::matches(p));
    }
}
