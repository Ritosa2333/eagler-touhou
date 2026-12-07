#include "FrameCadence.hpp"
#include <cmath>
#include <cstdio>
#include <vector>

struct Result { unsigned callbacks=0,ticks=0,empty=0; double seconds=0; };
Result run(const std::vector<double>& intervals) {
    touhou::sdl::FrameCadence cadence;
    Result result;
    for(double delta:intervals) {
        result.seconds+=delta;
        ++result.callbacks;
        const auto ticks=cadence.advance(delta);
        result.ticks+=ticks;
        result.empty+=ticks==0;
    }
    return result;
}
void report(const char* name,const Result& result) {
    std::printf("{\"case\":\"%s\",\"callbacks\":%u,\"ticks\":%u,\"empty_callbacks\":%u,\"seconds\":%.9f}\n",
                name,result.callbacks,result.ticks,result.empty,result.seconds);
}
int main() {
    constexpr double period=1./60.;
    std::vector<double> exact(3600,period),jitter;
    for(unsigned frame=0;frame<3600;++frame)
        jitter.push_back(period+(frame%2?.001:-.001));
    const auto ideal=run(exact);
    report("ideal_60",ideal);
    const auto alternating=run(jitter);
    report("alternating_15_67_17_67_ms",alternating);
    return ideal.ticks==3600&&alternating.ticks==1800?0:1;
}
