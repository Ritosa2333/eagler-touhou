#include "Player.hpp"
#include "AnmIdx.hpp"
#include "EffectManager.hpp"
#include "Rng.hpp"
#include "multiplayer/GameplaySession.hpp"

#include <cassert>
#include <cmath>
#include <cstdio>

namespace MultiplayerGameplay {
bool IsMultiplayer() { return true; }
}

static int particles;
EffectManager g_EffectManager;
EffectManager::EffectManager() {}
Effect *EffectManager::SpawnEffect(i32 id, ZunVec3 *, i32 count, u32, u8)
{
    assert(id == 5 && count == 1);
    ++particles;
    return nullptr;
}

int main()
{
    static Player player{};
    ZunVec3 impact{};
    constexpr int bases[] = {ANM_OFFSET_PLAYER, ANM_OFFSET_PLAYER2, ANM_OFFSET_PLAYER3};
    constexpr int sizes[] = {32, 42, 48, 56, 48, 64, 80, 96};
    for (int seat = 0; seat < 3; ++seat)
    {
        player.initParam = seat;
        for (int i = 0; i < 8; ++i)
        {
            PlayerBullet bullet{};
            bullet.vm.anmFileIdx = GetPlayerAnmScript(&player, 1089 + i);
            assert(bullet.vm.anmFileIdx == bases[seat] + 65 + i);
            g_Rng.SetSeed(42);
            particles = 0;
            auto hit = [&] { return ShtData::OnMissileHit(&player, &bullet, &impact); };
            assert(hit() == 0 && particles == 1);
            assert(bullet.hitboxSize.x == sizes[i] && bullet.hitboxSize.y == sizes[i]);
            const auto v = bullet.velocity;
            assert(std::abs(std::hypot(v.x, v.y) - (i < 4 ? 4.f : 6.f)) < 0.0001f);

            bullet.bulletState = 2;
            bullet.damage = 11;
            bullet.timer.current = 1;
            assert(hit() == 1 && bullet.damage == 11 && particles == 1);
            bullet.timer.current = 2;
            assert(hit() == 0 && bullet.damage == 3 && particles == 1);
            assert(bullet.velocity.x == v.x * 0.88f && bullet.velocity.y == v.y * 0.88f);
            bullet.timer.current = 6;
            assert(hit() == 0 && bullet.damage == 1 && particles == 2);
        }
    }
    std::puts("TH07 missile impacts use the same eight hitboxes and damage rules across three animation banks");
}
