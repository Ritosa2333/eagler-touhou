#include "CoopBossHealth.hpp"
#include <cassert>
#include <climits>
using th128::coopphysics::BossPhaseHealth;
int main(){
    auto boss=BossPhaseHealth::begin(10900,6300,2);
    assert(boss&&boss->effectiveStart==13200&&boss->floor==6300);
    assert(boss->authoredLife(13200)==10900&&boss->authoredLife(9750)==8600);
    assert(boss->authoredLife(6301)==6301&&boss->authoredLife(6300)==6300);
    assert(boss->effectiveLife(6300)==6300&&boss->effectiveLife(8900)==10200);
    auto trio=BossPhaseHealth::begin(10900,6300,3);
    assert(trio&&trio->effectiveStart==15500);
    auto next=BossPhaseHealth::begin(6300,2300,1);
    assert(next&&next->effectiveStart==6300&&next->authoredLife(5000)==5000);
    auto odd=BossPhaseHealth::begin(3,0,2);
    assert(odd&&odd->effectiveStart==5&&odd->authoredLife(5)==3);
    assert(!BossPhaseHealth::begin(6300,6300,2));
    assert(!BossPhaseHealth::begin(20,-1,3));
    assert(!BossPhaseHealth::begin(INT_MAX,0,3));
}
