#include "EffectSystem.hpp"
#include <cassert>
#include <iterator>
#if defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY)
#include "PlayerEffectSlots.hpp"
#endif

using namespace th08;
int main(){
    EffectPoolState pool;
    assert(pool.active_count==0);
    for(const auto& effect:pool.objects)assert(!effect.active);
#if defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY)
    using namespace th08::player_effect_slots;
    static_assert(std::size(pool.objects)==678);
    // Slot 652 is the shared moon. P1 keeps the original 12 slots and the
    // two extra pilots occupy distinct banks on the other side of the moon.
    constexpr i32 banks[]{640,653,665};
    for(i32 seat=0;seat<3;++seat){
        for(i32 local=0;local<12;++local){
            const auto routed=fixed_for_player(seat,local);
            const i32 index=banks[seat]+local;
            assert(routed&&routed.storage_index==index);
            assert(routed.seat==seat&&routed.local_slot==local);
            assert(routed.relative_slot==index-640);
            const auto actual=fixed_for_storage_index(index);
            assert(actual&&actual.seat==seat&&actual.local_slot==local);
            assert(actual.relative_slot==routed.relative_slot);
        }
    }
    for(i32 global=0;global<=12;++global){
        const auto routed=fixed_for_global(global);
        assert(routed&&routed.storage_index==640+global&&routed.local_slot==global);
        assert(routed.seat==(global==12?-1:0));
    }
    const auto moon=fixed_for_storage_index(652);
    assert(moon&&moon.local_slot==12&&moon.seat==-1);
    assert(!fixed_for_global(13));
    assert(!fixed_for_player(-1,0)&&!fixed_for_player(3,0));
    assert(!fixed_for_player(0,-1)&&!fixed_for_player(0,12));
    assert(!fixed_for_storage_index(639)&&!fixed_for_storage_index(677));
#else
    static_assert(std::size(pool.objects)==654);
#endif
}
