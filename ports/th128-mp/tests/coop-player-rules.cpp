#include "game/FreezeRules.hpp"
#include "game/PlayerHitRules.hpp"
#include <cassert>

int main() {
    using namespace th128::player::hit;
    const auto window = [](int age) {
        return windowPrefix(4, {age - 1, age, float(age), 0x4b6f58, 1},
                            {-1, 0, 0.f, 0x4b6f58, 1}, {true, 0, 10000, 2});
    };
    assert(window(15)->outcome == WindowOutcome::DeathbombSystemRequired);
    assert(window(16)->outcome == WindowOutcome::DeathCommitRequired);

    using namespace th128::freeze;
    assert(addPerfectFreezeRaw(19999, 2000) == 20000);
    assert(spendPerfectFreezeRaw(20000) == 10000);
    assert(!spendPerfectFreezeRaw(20001));
}
