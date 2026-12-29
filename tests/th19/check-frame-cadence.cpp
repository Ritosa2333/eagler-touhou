#undef NDEBUG
#include "../../ports/th19/web/cpp/game/FixedStep.hpp"

#include <algorithm>
#include <cassert>

int main() {
    for (unsigned hz : {15u,20u,30u,50u,59u,60u,75u,90u,120u,144u,165u,240u}) {
        th19::FixedStep clock;
        unsigned ticks=0;
        for(unsigned i=0;i<=hz*60;++i) {
            const int due=clock.advance(double(i)*1000/hz);
            assert(due==0||due==1);
            ticks+=due;
        }
        assert(ticks==1+60*std::min(hz,60u));
    }
    th19::FixedStep clock;
    assert(clock.advance(0)==1);
    assert(clock.advance(100)==1);
    assert(clock.advance(100)==0);
    assert(clock.advance(108)==0);
    assert(clock.advance(116.6)==1);
    assert(clock.advance(10000)==1);
    assert(clock.advance(10000)==0);
    assert(clock.advance(10)==1);
    assert(clock.advance(18)==0);
    clock.reset();
    assert(clock.advance(19)==1);
    assert(clock.advance(23)==0);
}
