#include "Core.hpp"
#include "multiplayer/State.hpp"
#include <array>
#include <cstdio>
#include <iostream>
#include <stdexcept>

namespace {
void Check(bool condition) {
    if (!condition) throw std::runtime_error("TH01 control invariant failed");
}
void Run() {
    th01::Solo solo;
    Check(solo.Sample(1,0,4,4,true,false,false,0)==th01::Solo::Opening);
    Check(solo.Sample(1,0,4,0,false,false,false,30)==th01::Solo::None);
    Check(solo.blocked==4);
    Check(solo.Sample(1,0,0,0,false,false,false,40)==th01::Solo::None);
    Check(!solo.blocked);
    Check(solo.Sample(12,0,64,0,false,false,false,50)==6);
    Check(solo.Sample(0,2,0,0,false,false,false,60)==th01::Solo::None);
    Check(solo.Sample(0,2,4,0,false,false,false,509)==th01::Solo::None);
    Check(solo.Sample(0,2,64,0,false,false,false,510)==th01::Solo::Continue);
    th01::Core game({},false);
    game.Reset();
    th01::RoomState state;
    const th01::Rules rules{};
    const auto step = [&](unsigned a,unsigned b) {
        state.Step(game,rules,{a,b,0});
        return state.Checksum(game.Checksum(),2);
    };
    const auto saved=game.Capture();
    const auto initial=state;
    std::array<unsigned,48> hashes{};
    for (int pass=0; pass<2; ++pass) {
        for (unsigned i=0;i<hashes.size();++i) {
            const unsigned hash=step(i==2 ? 4 : 0,i==0 ? 128 : 0);
            if (!pass) hashes[i]=hash;
            else Check(hash==hashes[i]);
            if (i==0) Check(game.Get(50)==3);
            if (i==2) Check(state.pauseWait==20);
            if (i==22) Check(!state.pauseWait);
            if (i==0 || i==22) {
                game.Render(0);
                game.Render(1);
                Check(hash==state.Checksum(game.Checksum(),2));
            }
        }
        game.Restore(saved);
        state=initial;
    }
    unsigned a=0,b=0;
    while (std::cin >> a >> b) std::cout << step(a,b) << '\n';
}
}
int main() {
    wasm_rt_init();
    int result=0;
    try { Run(); }
    catch (const std::exception& error) { std::fprintf(stderr,"%s\n",error.what()); result=1; }
    wasm_rt_free();
    return result;
}
