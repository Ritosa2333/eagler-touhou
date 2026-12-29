#include "EnemyManager.cpp"
#include <cassert>
#include <cstdio>

Player::Player() = default;
Player g_Players[TH06_MULTI_MAX_PLAYERS];
static int seats;
static int shooter;

bool IsPlayerGameplayActive(u8 player) { return player < seats; }
i32 GetItemAutoCollectStateForPlayer(u8 player) { return player + 1; }
i32 Player::CalcDamageToEnemy(const ZunVec3 *, const ZunVec3 *, bool *laser)
{
    *laser = this - g_Players == shooter;
    return *laser ? 10 : 0;
}

static void Visit(float x, float y)
{
    Enemy enemy{};
    enemy.position = ZunVec3(x, y, 0);
    i32 drop = 0;
    for (u8 player = 0; player < TH06_MULTI_MAX_PLAYERS; ++player)
    {
        bool laser = false;
        i32 damage = -1;
        assert(EvaluatePlayerAttack(&enemy, player, damage, drop, laser) == (player < seats));
        assert(damage == (player == shooter ? 10 : 0));
    }
    assert(drop == shooter + 1);
}

int main()
{
    for (seats = 2; seats <= 3; ++seats)
    {
        for (shooter = -1; shooter < seats; ++shooter)
        {
            for (auto &player : g_Players)
                player.positionOfLastEnemyHit = ZunVec3(-999, -999, 0);
            Visit(80, 100);
            for (int i = 0; i < seats; ++i)
                assert(g_Players[i].positionOfLastEnemyHit.x == 80);
            Visit(300, 220);
            Visit(120, 220);
            Visit(200, 40);
            for (int i = 0; i < seats; ++i)
            {
                assert(g_Players[i].positionOfLastEnemyHit.x == 300);
                assert(g_Players[i].positionOfLastEnemyHit.y == 220);
            }
            if (seats == 2)
                assert(g_Players[2].positionOfLastEnemyHit.x == -999);
        }
    }
    std::puts("Homing target: PASS (zero/mixed damage, 2P/3P, priority, ties, inactive seat)");
}
