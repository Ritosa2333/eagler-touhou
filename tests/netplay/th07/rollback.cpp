#include "rollback.hpp"
#include "netplay/Th07RollbackState.cpp"

namespace Netplay::Th07Rollback
{
namespace
{
void HashBytes(std::uint64_t &hash, const void *data, std::size_t size)
{
    const auto *bytes = static_cast<const std::uint8_t *>(data);
    for (std::size_t i = 0; i < size; ++i)
    {
        hash ^= bytes[i];
        hash *= 1099511628211ull;
    }
}

template <typename T>
void HashObject(std::uint64_t &hash, const T &object)
{
    HashBytes(hash, &object, sizeof(object));
}

void HashBombEffects(std::uint64_t &hash)
{
    std::uint32_t count = 0;
    for (ChainElem *element = g_Chain.calcChain.next; element; element = element->next)
    {
        if (!IsBombEffectCallback(element->callback) || !element->arg)
            continue;
        const ScreenEffect &effect = *static_cast<ScreenEffect *>(element->arg);
        HashObject(hash, effect.type);
        HashObject(hash, effect.field3_0xc);
        HashObject(hash, effect.alpha);
        HashObject(hash, effect.prevAlpha);
        HashObject(hash, effect.duration);
        HashBytes(hash, effect.args, sizeof(effect.args));
        HashObject(hash, effect.timer);
        ++count;
    }
    HashObject(hash, count);
}
} // namespace

std::uint64_t DebugStateHash()
{
    // This first hash is intentionally same-runtime and pointer-tolerant. It
    // proves restore/replay locally. A later dual-Runtime probe will use a
    // pointer-neutral canonical hash for cross-instance determinism.
    std::uint64_t hash = 1469598103934665603ull;
    for (const auto &touch : Input::GetDirectTouchStates())
    {
        HashObject(hash, touch.x);
        HashObject(hash, touch.y);
        HashObject(hash, touch.active);
    }
    HashObject(hash, g_GameManager);
    if (g_GameManager.globals)
        HashObject(hash, *g_GameManager.globals);
    if (g_GameManager.defaultCfg)
        HashObject(hash, *g_GameManager.defaultCfg);
    HashObject(hash, g_Rng);
    HashObject(hash, g_GlobalEclVars);
    HashObject(hash, g_Stage);
    HashObject(hash, g_Gui);
    if (g_Gui.impl)
        HashObject(hash, *g_Gui.impl);
    HashObject(hash, g_AsciiManager);
    if (g_ReplayManager)
    {
        // Replay stream cursors and destination pointers are committed-output
        // bookkeeping, not simulation state. The speculative pass deliberately
        // does not advance them, while the committed replay pass does. Hash only
        // the small replay fields that can feed gameplay semantics this tick.
        HashObject(hash, g_ReplayManager->isDemo);
        HashObject(hash, g_ReplayManager->rngSeed);
        HashObject(hash, g_ReplayManager->replayEventFlags);
    }

    HashObject(hash, g_Supervisor.wantedState);
    HashObject(hash, g_Supervisor.curState);
    HashObject(hash, g_Supervisor.prevState);
    HashObject(hash, g_Supervisor.isInEnding);
    HashObject(hash, g_Supervisor.effectiveFramerateMultiplier);
    HashObject(hash, g_Supervisor.flags);
    HashObject(hash, g_CurFrameRawInput);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    HashObject(hash, g_CurFrameGameInputs);
    HashObject(hash, g_teamWipeRetryFrames);
#else
    HashObject(hash, g_CurFrameGameInput);
#endif
    HashObject(hash, g_LastFrameRawInput);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    HashObject(hash, g_LastFrameGameInputs);
#else
    HashObject(hash, g_LastFrameGameInput);
#endif
    HashObject(hash, g_IsEighthFrameOfHeldInput);
    HashObject(hash, g_NumOfFramesInputsWereHeld);
    if (g_AnmManager)
    {
        HashObject(hash, g_AnmManager->offset);
        HashObject(hash, g_AnmManager->shakeOffset);
        HashObject(hash, g_AnmManager->prevShakeOffset);
    }

    const auto *playerBegin = reinterpret_cast<const std::uint8_t *>(&g_Player);
    const auto *playerBullets = reinterpret_cast<const std::uint8_t *>(&g_Player.bullets[0]);
    const auto *playerBulletsEnd = playerBullets + sizeof(g_Player.bullets);
    const auto *playerBomb = reinterpret_cast<const std::uint8_t *>(&g_Player.bombInfo);
    const auto *playerBombEnd = playerBomb + sizeof(g_Player.bombInfo);
    const auto *playerEnd = playerBegin + sizeof(g_Player);
    HashBytes(hash, playerBegin, playerBullets - playerBegin);
    for (int i = 0; i < 96; ++i)
        if (g_Player.bullets[i].bulletState != 0)
            HashObject(hash, g_Player.bullets[i]);
    HashBytes(hash, playerBulletsEnd, playerBomb - playerBulletsEnd);
    if (g_Player.bombInfo.isInUse)
        HashObject(hash, g_Player.bombInfo);
    HashBytes(hash, playerBombEnd, playerEnd - playerBombEnd);

    HashBytes(hash, &g_EnemyManager,
              reinterpret_cast<const std::uint8_t *>(&g_EnemyManager.enemies[0]) -
                  reinterpret_cast<const std::uint8_t *>(&g_EnemyManager));
    for (int i = 0; i < 480; ++i)
        if (g_EnemyManager.enemies[i].active)
            HashObject(hash, g_EnemyManager.enemies[i]);
    HashBytes(hash,
              reinterpret_cast<const std::uint8_t *>(&g_EnemyManager.enemies[0]) +
                  sizeof(g_EnemyManager.enemies),
              reinterpret_cast<const std::uint8_t *>(&g_EnemyManager) + sizeof(g_EnemyManager) -
                  (reinterpret_cast<const std::uint8_t *>(&g_EnemyManager.enemies[0]) +
                   sizeof(g_EnemyManager.enemies)));

    HashBytes(hash, &g_BulletManager,
              reinterpret_cast<const std::uint8_t *>(&g_BulletManager.bullets[0]) -
                  reinterpret_cast<const std::uint8_t *>(&g_BulletManager));
    for (int i = 0; i < 1024; ++i)
        if (g_BulletManager.bullets[i].state != BULLET_INACTIVE)
            HashObject(hash, g_BulletManager.bullets[i]);
    HashBytes(hash,
              reinterpret_cast<const std::uint8_t *>(&g_BulletManager.bullets[0]) +
                  sizeof(g_BulletManager.bullets),
              reinterpret_cast<const std::uint8_t *>(&g_BulletManager.lasers[0]) -
                  (reinterpret_cast<const std::uint8_t *>(&g_BulletManager.bullets[0]) +
                   sizeof(g_BulletManager.bullets)));
    for (int i = 0; i < 64; ++i)
        if (g_BulletManager.lasers[i].isInUse)
            HashObject(hash, g_BulletManager.lasers[i]);
    HashBytes(hash,
              reinterpret_cast<const std::uint8_t *>(&g_BulletManager.lasers[0]) +
                  sizeof(g_BulletManager.lasers),
              reinterpret_cast<const std::uint8_t *>(&g_BulletManager) + sizeof(g_BulletManager) -
                  (reinterpret_cast<const std::uint8_t *>(&g_BulletManager.lasers[0]) +
                   sizeof(g_BulletManager.lasers)));

    for (int i = 0; i < 1100; ++i)
        if (g_ItemManager.items[i].isInUse)
            HashObject(hash, g_ItemManager.items[i]);
    HashBytes(hash,
              reinterpret_cast<const std::uint8_t *>(&g_ItemManager.items[0]) +
                  sizeof(g_ItemManager.items),
              reinterpret_cast<const std::uint8_t *>(&g_ItemManager) + sizeof(g_ItemManager) -
                  (reinterpret_cast<const std::uint8_t *>(&g_ItemManager.items[0]) +
                   sizeof(g_ItemManager.items)));

    HashBytes(hash, &g_EffectManager,
              reinterpret_cast<const std::uint8_t *>(&g_EffectManager.effects[0]) -
                  reinterpret_cast<const std::uint8_t *>(&g_EffectManager));
    for (int i = 0; i < 413; ++i)
        if (g_EffectManager.effects[i].inUseFlag)
            HashObject(hash, g_EffectManager.effects[i]);
    HashBytes(hash,
              reinterpret_cast<const std::uint8_t *>(&g_EffectManager.effects[0]) +
                  sizeof(g_EffectManager.effects),
              reinterpret_cast<const std::uint8_t *>(&g_EffectManager) + sizeof(g_EffectManager) -
                  (reinterpret_cast<const std::uint8_t *>(&g_EffectManager.effects[0]) +
                   sizeof(g_EffectManager.effects)));
    HashBombEffects(hash);
    return hash;
}
} // namespace Netplay::Th07Rollback
