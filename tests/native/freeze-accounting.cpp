#include "game/FreezeAccounting.hpp"
#include <cassert>
#include <iostream>
#include <iomanip>
int main(){
    assert(!th128::freeze::account(172033,0));assert(!th128::freeze::account(0,-1));
    // Values read from the original in-game frozen-area accumulator.
    assert(th128::freeze::account(35189,0)->cumulativePercent==20.454914093017578125f);
    assert(th128::freeze::account(90247,0)->cumulativePercent==52.459423065185546875f);
    // A2 Hard stage 3, frame 29185: the original converts 61295 pixels to 3563 scoring units.
    const auto boundary = th128::freeze::account(61295, 4123032);
    assert(boundary && boundary->bonus == 133780 && boundary->score == 4136410);
    unsigned pixels;int score;
    while(std::cin>>pixels>>score){const auto result=th128::freeze::account(pixels,score);assert(result);
        std::cout<<std::setprecision(17)<<result->percent<<' '<<result->bonus<<' '<<result->score<<'\n';}
}
