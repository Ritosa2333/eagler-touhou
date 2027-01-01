// The transfer, stage-revival and Bomb helpers have internal linkage.
// Compile their complete owners here, alongside the public player callbacks.
#include "Player.cpp"
#include "BombData.cpp"

#include <eagler/netplay/RollbackJournal.hpp>
#include "../cooperative-life-cases.hpp"

#include <algorithm>
#include <cassert>
#include <cstdio>
#include <iterator>

// Run at one tick per step with no graphics, device input or sound output.
Supervisor g_Supervisor;
Gui g_Gui;
AsciiManager::AsciiManager() = default;
AsciiManager g_AsciiManager;
SoundPlayer::SoundPlayer() = default;
SoundPlayer g_SoundPlayer;
AnmManager::AnmManager() = default;
AnmManager::~AnmManager() = default;
static AnmManager anm;
AnmManager *g_AnmManager = &anm;
i32 AnmManager::ExecuteScript(AnmVm *) { return 0; }
EffectManager::EffectManager() = default;
EffectManager g_EffectManager;
EnemyManager::EnemyManager() = default;
EnemyManager g_EnemyManager;
BulletManager g_BulletManager;
static int bulletClears;
u16 g_CurFrameGameInputs[3], g_LastFrameGameInputs[3];
void Supervisor::TickTimer(i32 *frames, f32 *) { ++*frames; }

namespace Touch {
bool IsUnlimited() { return false; }
bool WasUsedThisRun() { return false; }
bool UsedTouchToBomb() { return false; }
bool GetFreeJoystickVector(f32 *, f32 *) { return false; }
bool GetPlayerDelta(f32 *, f32 *) { return false; }
void SetPlayerDelta(f32, f32) {}
void ConsumePlayerDelta(f32, f32) {}
}

#ifdef TEST_TH06
u16 g_CurFrameInput, g_LastFrameInput;
StageMenu::StageMenu() = default;
BulletManager::BulletManager() = default;
void BulletManager::RemoveAllBullets(bool) { ++bulletClears; }
void BulletManager::TurnAllBulletsIntoPoints() {}
Effect *EffectManager::SpawnParticles(i32, const ZunVec3 *, i32, ZunColor, u8) { return nullptr; }
bool Gui::HasCurrentMsgIdx() const { return false; }
void Gui::ShowFullPowerMode(i32) const {}
void SoundPlayer::PlaySoundByIdx(SoundIdx) {}
void AnmManager::SetAndExecuteScript(AnmVm *, const AnmRawInstr *) {}
void AsciiManager::CreatePopup1(const ZunVec3 *, i32, ZunColor) {}
void AsciiManager::CreatePopup2(const ZunVec3 *, i32, ZunColor) {}
#else
u16 g_CurFrameRawInput, g_LastFrameRawInput;
GameErrorContext g_GameErrorContext;
const char *GameErrorContext::Log(const char *fmt, ...) { return fmt; }
PauseMenu::PauseMenu() = default;
RetryMenu::RetryMenu() = default;
Enemy::Enemy() = default;
EnemyEclContext::EnemyEclContext() = default;
Stage::Stage() = default;
Stage g_Stage;
void Stage::SmoothBlendColor(ZunColor) {}
void BulletManager::RemoveAllBullets(i32) { ++bulletClears; }
Effect *EffectManager::SpawnEffect(i32, ZunVec3 *, i32, u32, u8) { return nullptr; }
static bool dialogue;
static int awards, borderEffects, starts;
static Effect pool[3];
Effect *EffectManager::SpawnSpecialEffect(i32, ZunVec3 *, i32, i32, u32, u8) {
    assert(borderEffects < 3);
    pool[borderEffects].inUseFlag = 1;
    return &pool[borderEffects++];
}
i32 Gui::HasCurrentMsgIdx() { return dialogue; }
void Gui::ShowStatusPopup(i32, i32 type) { awards += type == 4; starts += type == 2; }
void configureStocks(bool lives, bool bombs, bool power, bool mapLastLife);
void SoundPlayer::PlaySoundByIdx(i32, u32) {}
ZunResult AnmManager::SetActiveSprite(AnmVm *, i32) { return ZUN_SUCCESS; }
void AnmManager::SetAndExecuteScript(AnmVm *, AnmRawInstr *) {}
void AsciiManager::CreatePopup1(ZunVec3 *, i32, u32) {}
void AsciiManager::CreatePopup2(ZunVec3 *, i32, u32) {}
void ZunTimer::Decrement(i32 value) { current -= value; }
#endif

namespace {
#ifdef TEST_TH06
constexpr int spirit = PLAYER_STATE_REVIVABLE, initialBombs = 2, terminalBombs = 4;
constexpr auto nextStage = SUPERVISOR_STATE_GAMEMANAGER_REINIT;
ZunVec3 &position(Player &player) { return player.positionCenter; }
ZunVec3 &position(Item &item) { return item.currentPosition; }
int transferState(u8 seat) { return GetItemTransferStateForPlayer(seat); }
#else
constexpr int spirit = PLAYER_STATE_SPIRIT, initialBombs = 3, terminalBombs = 3;
constexpr auto nextStage = SUPERVISOR_STATE_NEXT_STAGE;
ZunVec3 &position(Player &player) { return player.pos; }
ZunVec3 &position(Item &item) { return item.pos; }
int transferState(u8 seat) { return GetLifeTransferSpawnState(seat); }
ShtData shooter;
ZunGlobals globals;
#endif

struct World {
    void reset(int count = 3) {
        MultiplayerGameplay::SessionState session;
        session.playerCount = count;
        for (int i = 0; i < count; ++i) session.players[i].active = true;
        assert(MultiplayerGameplay::Configure(session));
        bulletClears = 0;
        g_teamWipeRetryFrames = 0;
        static const ItemManager empty;
        g_ItemManager = empty;
        g_Supervisor.framerateMultiplier = g_Supervisor.effectiveFramerateMultiplier = 1;
        g_GameManager.playerMovementAreaSize = g_GameManager.arcadeRegionSize;
        ResetPlayerContributionStats();
#ifdef TEST_TH06
        g_Supervisor.defaultConfig.bombCount = 4;
#else
        g_GameManager.globals = &globals;
        g_GameManager.defaultCfg = &g_Supervisor.cfg;
        g_Supervisor.cfg.lifeCount = 2;
        shooter.initialBombs = 4;
        shooter.initialRespawnTimer = 6;
        shooter.itemCollectSpeed = 8;
        shooter.pocY = 128;
#endif
        for (int seat = 0; seat < 3; ++seat) {
            auto &p = g_Players[seat];
            static const Player blank{};
            p = blank;
            g_PlayerActive[seat] = seat < count;
            p.initParam = seat;
            p.grabItemSize = {12, 12, 5};
            p.fireBulletTimer.current = -1;
#ifndef TEST_TH06
            g_powerGiveTaps[seat] = g_powerGiveWindow[seat] = 0;
            p.shooterData = p.shooterDataFocus = &shooter;
#endif
            g_CurFrameGameInputs[seat] = g_LastFrameGameInputs[seat] = 0;
            place(seat, 2, seat * 6, false);
            SetPlayerBombs(seat, 4);
            SetPlayerPower(seat, 100);
        }
    }
    void place(unsigned seat, int stock, int x, bool ghost) {
        auto &p = g_Players[seat];
        position(p) = {192.f + x, 360.f, 0};
        p.playerState = ghost ? spirit : PLAYER_STATE_ALIVE;
        SetPlayerLives(seat, stock);
    }
    int lives(unsigned seat) const { return GetPlayerLives(seat); }
    bool ghost(unsigned seat) const { return g_Players[seat].playerState == spirit; }
    void step(unsigned focus) {
        const unsigned count = MultiplayerGameplay::GetPlayerCount();
        for (unsigned i = 0; i < count; ++i) {
            g_LastFrameGameInputs[i] = g_CurFrameGameInputs[i];
            g_CurFrameGameInputs[i] = (focus & (1u << i)) ? TH_BUTTON_FOCUS : 0;
        }
        for (unsigned i = 0; i < count; ++i) Player::OnUpdate(&g_Players[i]);
        g_ItemManager.OnUpdate();
    }
    void taps(int count) {
        for (int i = 0; i < count; ++i) {
            step(1);
            if (i + 1 < count) step(0);
        }
    }
};

// A natural drop can change target without changing either player's Power.
// Exercise the two item managers through their normal update chains.
void checkPowerPickup(World &world, auto capture, auto restore) {
    auto &drop = g_ItemManager.items[0];
#ifndef TEST_TH06
    const auto radius = shooter.itemCollectRadius;
    shooter.itemCollectRadius = 6;
#endif
    const auto spawn = [&](int full, int power) {
        world.reset();
        world.place(full, 2, -96, false);
        world.place(1 - full, 2, 84, false);
        world.place(2, 0, -94, true);
        SetPlayerPower(full, 128);
        SetPlayerPower(1 - full, power);
        SetPlayerPower(2, 0);
        auto at = position(g_Players[full]);
        g_ItemManager.SpawnSingleItem(&at, ITEM_POWER_BIG, 0);
        assert(drop.isInUse);
    };
    spawn(0, 128);
#ifdef TEST_TH06
    assert(drop.itemType == ITEM_POWER_BIG);
#else
    assert(drop.itemType == ITEM_CHERRY);
#endif
    const auto collect = [&](int full, int destination) {
        const int receiver = 1 - full;
        spawn(full, 64);
        assert(drop.itemType == ITEM_POWER_BIG);
        world.step(0);
        const auto start = position(drop).x;
        world.step(0);
        assert(drop.isInUse && drop.state && position(drop).x > start);
#ifndef TEST_TH06
        assert(drop.autoCollect);
#endif
        assert(GetPlayerPower(receiver) == 64);

        capture();
        world.place(receiver, 0, 84, true);
        world.step(0);
        assert(!drop.state && GetPlayerPower(receiver) == 64);
#ifndef TEST_TH06
        assert(!drop.autoCollect);
#endif
        restore();
        assert(drop.isInUse && drop.state && !world.ghost(receiver));
        world.place(receiver, 2, destination, false);
        int steps = 0;
        while (drop.isInUse && steps < 60) {
            assert(GetPlayerPower(receiver) == 64);
            world.step(0);
            ++steps;
        }
        assert(!drop.isInUse && GetPlayerPower(receiver) == 72);
        capture();
        world.step(0);
        restore();
        world.step(0);
        assert(!drop.isInUse && GetPlayerPower(receiver) == 72);
        assert(GetPlayerPower(full) == 128 && GetPlayerPower(2) == 0);
        return steps;
    };
    const int normal = collect(0, 84);
    const int swapped = collect(1, 84);
    const int closer = collect(0, 36);
    const int farther = collect(0, 132);
    assert(closer < normal && normal == swapped && normal < farther);
#ifndef TEST_TH06
    shooter.itemCollectRadius = radius;
#endif
}

void checkTransfers(World &world) {
    eagler::test::CheckLifeTransfers(world);
    Netplay::RollbackJournal journal;
    assert(journal.Reset({1, 8 * 1024 * 1024, 16}));
    const auto capture = [&] {
        assert(journal.BeginFrame(8));
        auto save = [&](auto &state) { assert(journal.Touch(&state, sizeof state)); };
        save(g_Players);
        save(g_CurFrameGameInputs);
        save(g_LastFrameGameInputs);
        save(g_GameManager);
        save(g_MultiplayerPlayerResources);
        save(g_ItemManager);
        save(g_Rng);
#ifndef TEST_TH06
        save(globals);
        save(g_powerGiveTaps);
        save(g_powerGiveWindow);
#endif
    };
    const auto undo = [&] {
        assert(journal.EndFrame());
        assert(journal.UndoTo(8));
    };
    const auto restore = [&] {
        undo();
        assert(!g_ItemManager.items[0].isInUse);
    };
    eagler::test::CheckCorrectedLifeTransfer(world, capture, restore);
    assert(!g_ItemManager.items[0].isInUse);

    // Restoring just the stock would leave an already revived pilot behind.
    world.reset(2);
    world.place(1, 0, 4, true);
    SetPlayerBombs(1, 0);
    SetPlayerPower(1, 0);
    world.taps(4);
    world.step(0);
    capture();
    for (int pass = 0; pass < 2; ++pass) {
        assert(world.lives(0) == 2 && world.ghost(1));
        assert(GetPlayerBombs(1) == 0 && GetPlayerPower(1) == 0);
        world.step(1);
        assert(world.lives(0) == 1 && !world.ghost(1) && world.lives(1) == 0);
        assert(GetPlayerBombs(1) == initialBombs && GetPlayerPower(1) == 64);
        if (!pass) restore();
    }
    checkPowerPickup(world, capture, undo);
}

int items(int type = -1) {
    return std::count_if(std::begin(g_ItemManager.items), std::end(g_ItemManager.items),
                         [type](const Item &i) { return i.isInUse && (type < 0 || i.itemType == type); });
}

void checkGiftPool(World &world) {
    world.reset();
    auto &pool = g_ItemManager;
    ZunVec3 remote{30, 220, 0};
    for (unsigned i = 0; i + 1 < std::size(pool.items); ++i)
        pool.SpawnSingleItem(&remote, ITEM_POINT, 0);
    assert(!pool.CanSpawnItems(1));
    world.taps(5);
    assert(world.lives(0) == 2 && world.lives(1) == 2 && items(ITEM_LIFE) == 0);
    world.step(0);
    auto &slot = pool.items[0];
    slot.isInUse = false;
    world.taps(5);
    assert(world.lives(0) == 1 && world.lives(1) == 3);
    assert(items(ITEM_LIFE) == 1 && slot.state == transferState(1));
    for (int tick = 0; tick < 30; ++tick) world.step(0);
    assert(!slot.isInUse && world.lives(1) == 3);

    // The same slot must award a loose life normally after the flight.
    pool.SpawnItem(&position(g_Players[2]), ITEM_LIFE, 0);
    assert(slot.isInUse && slot.itemType == ITEM_LIFE);
    world.step(0);
    assert(!slot.isInUse && world.lives(2) == 3);

    // An ordinary life below a pilot at full power must still home to them.
    world.reset();
    SetPlayerPower(1, 128);
    position(g_Players[1]).y = 80;
    pool.SpawnItem(&remote, ITEM_LIFE, 0);
    for (int tick = 0; tick < 45; ++tick) world.step(0);
    assert(items() == 0 && world.lives(0) == 2 && world.lives(1) == 3 && world.lives(2) == 2);

    world.reset();
    world.place(1, 0, 4, true);
    auto session = MultiplayerGameplay::GetState();
    session.players[1].temporarilyAbsent = true;
    assert(MultiplayerGameplay::Configure(session));
    world.taps(5);
    assert(world.lives(0) == 1 && world.lives(2) == 3 && world.ghost(1));
    assert(items(ITEM_LIFE) == 1 && pool.items[0].state == transferState(2));
    session.players[1].temporarilyAbsent = false;
    session.players[2].temporarilyAbsent = true;
    assert(MultiplayerGameplay::Configure(session));
    world.step(0);
    assert(items() == 0 && world.lives(0) == 1 && world.lives(2) == 3 && world.ghost(1));

    world.reset(2);
    world.place(2, 0, 4, true);
    world.taps(5);
    assert(world.lives(0) == 1 && world.lives(1) == 3 && world.ghost(2));

    world.reset();
    SetPlayerLives(1, 8);
    SetPlayerLives(2, 8);
    world.taps(5);
    assert(world.lives(0) == 2 && items() == 0);

    world.reset();
    SetPlayerLives(0, 0);
    world.place(1, 0, 4, true);
    world.taps(5);
    assert(world.lives(0) == 0 && world.ghost(1));
}

// Run the real Shoot edge consumer without loading the shot pattern assets.
void shoot(int count) {
    for (int i = 0; i < count; ++i) {
        for (int buttons : {int(TH_BUTTON_SHOOT), 0}) {
            g_LastFrameGameInputs[0] = g_CurFrameGameInputs[0];
            g_CurFrameGameInputs[0] = buttons;
            UpdatePowerTransfer(&g_Players[0]);
        }
    }
}

void checkPower(World &world) {
    world.reset();
    auto &pool = g_ItemManager;
    assert(pool.CanSpawnItems(0) && pool.CanSpawnItems(6));
    for (unsigned i = 5; i + 1 < std::size(pool.items); ++i) {
        pool.items[i].isInUse = true;
        pool.items[i].itemType = ITEM_POINT;
    }
    assert(!pool.CanSpawnItems(6));
    shoot(5);
    assert(GetPlayerPower(0) == 100 && items(ITEM_POWER_BIG) == 0 && items(ITEM_POWER_SMALL) == 0);
    pool.items[5].isInUse = false;
    assert(pool.CanSpawnItems(6));
    shoot(4);
    assert(GetPlayerPower(0) == 100);
    shoot(1);
    assert(GetPlayerPower(0) == 80 && items(ITEM_POWER_BIG) == 2 && items(ITEM_POWER_SMALL) == 4);
    for (int i = 0; i < 6; ++i) assert(pool.items[i].state == transferState(1));
    shoot(5);
    assert(GetPlayerPower(0) == 80);

    world.reset();
    SetPlayerPower(1, 128);
    SetPlayerPower(2, 128);
    shoot(5);
    assert(GetPlayerPower(0) == 100 && items() == 0);
    world.reset();
    SetPlayerPower(0, 19);
    shoot(5);
    assert(GetPlayerPower(0) == 19 && items() == 0);
}

void miss(unsigned seat) {
    auto &player = g_Players[seat];
    player.playerState = PLAYER_STATE_DEAD;
    player.respawnTimer = 1;
    player.invulnerabilityTimer.current = 0;
    Player::OnUpdate(&player);
    player.invulnerabilityTimer.current = 30;
    Player::OnUpdate(&player);
}

void checkRescue(World &world) {
    for (int count : {2, 3}) {
        for (int donorBombs : {0, 1, 4}) {
            world.reset(count);
            world.place(1, 0, 4, true);
            SetPlayerBombs(0, donorBombs);
            SetPlayerBombs(1, 0);
            SetPlayerPower(1, 0);
            world.taps(4);
            assert(world.lives(0) == 2 && world.ghost(1));
            world.step(0);
            world.step(1);
            auto &revived = g_Players[1];
            assert(world.lives(0) == 1 && world.lives(1) == 0);
            assert(GetPlayerBombs(0) == donorBombs && GetPlayerBombs(1) == initialBombs);
            assert(GetPlayerPower(1) == 64 && revived.bulletGracePeriod == 0 && bulletClears == 0);
            assert(revived.playerState == PLAYER_STATE_INVULNERABLE);
            // P2 has already consumed one of 240 protected ticks on this step.
            assert(revived.invulnerabilityTimer.current == 239);
            AddPlayerLives(1, 1);
            miss(1);
            assert(world.lives(0) == 1 && world.lives(1) == 0);
            assert(GetPlayerBombs(0) == donorBombs && GetPlayerBombs(1) == initialBombs);
        }
    }
    for (int bank : {3, 8}) {
        world.reset(2);
        world.place(1, bank, 4, true);
        world.taps(5);
        assert(!world.ghost(1) && world.lives(1) == bank);
    }

    world.reset(2);
    world.place(1, 0, 4, true);
    world.taps(5);
    for (int tick = 0; tick < 180; ++tick) world.step(1);
    assert(world.lives(0) == 1 && world.lives(1) == 0);
    // Give both callbacks a neutral step before and after sampling Focus.
    world.step(0);
    world.step(0);
    world.taps(5);
    assert(world.lives(0) == 0 && world.lives(1) == 1);

    world.reset();
    g_Supervisor.curState = nextStage;
    world.place(1, 0, 4, true);
    PrepareMultiplayerStageRevival(&g_Players[0]);
    PrepareMultiplayerStageRevival(&g_Players[1]);
    assert(GetPlayerBombs(0) == 4 && GetPlayerBombs(1) == initialBombs);
    g_Supervisor.curState = SUPERVISOR_STATE_INIT;
}

void checkDrops(World &world) {
    for (int count : {2, 3}) {
        world.reset(count);
        ZunVec3 origin{192, 180, 0};
        for (auto kind : {ITEM_POWER_SMALL, ITEM_POWER_BIG, ITEM_FULL_POWER, ITEM_LIFE, ITEM_BOMB})
            g_ItemManager.SpawnEnemyDrop(&origin, kind, 0);
        assert(items(ITEM_POWER_SMALL) == count && items(ITEM_POWER_BIG) == count);
        for (int i = 1; i < count; ++i)
            assert(position(g_ItemManager.items[i]).x != position(g_ItemManager.items[i - 1]).x);
        assert(items(ITEM_FULL_POWER) == 1);
        assert(items(ITEM_LIFE) == count - 1 && items(ITEM_BOMB) == count - 1);
        assert(GetBossParticipantCount() == count);
        g_Players[1].playerState = PLAYER_STATE_DEAD;
        assert(GetBossParticipantCount() == count);
        g_Players[1].playerState = spirit;
        assert(GetBossParticipantCount() == count - 1);
        g_ItemManager.SpawnEnemyDrop(&origin, ITEM_POWER_SMALL, 0);
        assert(items(ITEM_POWER_SMALL) == 2 * count);
    }
    auto session = MultiplayerGameplay::GetState();
    session.players[2].temporarilyAbsent = true;
    assert(MultiplayerGameplay::Configure(session) && GetBossParticipantCount() == 1);
    session.players[2].temporarilyAbsent = false;
    session.players[2].permanentlyDeparted = true;
    assert(MultiplayerGameplay::Configure(session) && GetBossParticipantCount() == 1);

    for (int stock : {0, 1, 3}) {
        world.reset();
        SetPlayerLives(0, stock);
        SetPlayerPower(0, 80);
        miss(0);
        assert(items() == (stock ? 18 : 5));
        assert(items(ITEM_FULL_POWER) == (stock ? 0 : 5));
        assert(GetPlayerPower(0) == (stock ? 64 : 0));
        assert(world.lives(0) == (stock ? stock - 1 : 0) && world.ghost(0) == !stock);
        assert(world.lives(1) == 2 && world.lives(2) == 2);
        assert(GetPlayerBombs(0) == (stock ? initialBombs : terminalBombs));

        world.reset();
        session = MultiplayerGameplay::GetState();
        session.challengeMode = true;
        SetPlayerLives(0, stock);
        for (int n = 0; n < 20; ++n) {
            session.keepBulletsOnMiss = (n % 2 == 0);
            assert(MultiplayerGameplay::Configure(session));
            for (auto &item : g_ItemManager.items) item.isInUse = false;
            SetPlayerPower(0, 80);
            miss(0);
            assert(g_Players[0].suppressRespawnClear == session.keepBulletsOnMiss);
            assert(items() == 18 && items(ITEM_FULL_POWER) == 0 && GetPlayerPower(0) == 64);
            assert(world.lives(0) == stock && GetPlayerBombs(0) == 0);
            assert(g_Players[0].playerState == PLAYER_STATE_SPAWNING);
            assert(g_MultiplayerContributionStats[0].challengeDeaths == unsigned(n + 1));
        }
        world.place(0, stock, 0, false);
        world.taps(5);
        assert(world.lives(0) == (stock ? stock - 1 : 0));
        assert(g_MultiplayerContributionStats[0].challengeDeaths == 20);
    }
}

void checkBomb(World &world) {
    world.reset();
    auto &owner = g_Players[0];
    auto &partner = g_Players[1];
    owner.playerState = PLAYER_STATE_INVULNERABLE;
    owner.invulnerabilityTimer.current = 500;
    g_Players[2].playerState = spirit;
    GrantBombInvulnerability(&owner, 200);
    assert(owner.invulnerabilityTimer.current == 500 && partner.invulnerabilityTimer.current == 200);
    assert(partner.playerState == PLAYER_STATE_INVULNERABLE && world.ghost(2));
    GrantBombInvulnerability(&partner, 360);
    assert(owner.invulnerabilityTimer.current == 500 && partner.invulnerabilityTimer.current == 360);

    world.reset();
    partner.playerState = PLAYER_STATE_SPAWNING;
    GrantBombInvulnerability(&owner, 420);
    assert(partner.playerState == PLAYER_STATE_SPAWNING && partner.invulnerabilityTimer.current == 0);
    for (int i = 0; i < 30; ++i) UpdateTeamBombProtection(&partner);
    assert(partner.teamBombProtectionTimer.current == 390);
    partner.playerState = PLAYER_STATE_INVULNERABLE;
    partner.invulnerabilityTimer.current = 240;
    UpdateTeamBombProtection(&partner);
    assert(partner.invulnerabilityTimer.current == 389);
    for (int i = 0; i < 389; ++i) {
        partner.playerState = PLAYER_STATE_ALIVE;
        partner.invulnerabilityTimer.current = 0;
        UpdateTeamBombProtection(&partner);
    }
    assert(partner.teamBombProtectionTimer.current == 0 && partner.playerState == PLAYER_STATE_ALIVE);
}

#ifndef TEST_TH06
void checkDialogueBorder(World &world) {
    ReplayManager replay{};
    g_ReplayManager = &replay;
    for (int count : {2, 3}) {
        const auto reset = [&] {
            world.reset(count);
            dialogue = false;
            borderEffects = awards = starts = 0;
            replay.replayEventFlags = 0;
            for (int &growth : g_cherryMaxBreakGrowth) growth = 0;
            globals.score = globals.cherryStart = 0;
            g_GameManager.cherry = 100000;
            g_GameManager.cherryMax = 200000;
            g_GameManager.cherryPlus = count * 25000;
        };
        const auto retryPending = [&] {
            for (int i = 0; i < count; ++i)
                if (g_Players[i].hasBorder == BORDER_READY) g_Players[i].ActivateBorder();
        };
        reset();
        dialogue = true;
        ActivateSharedBorder();
        for (int frame = 0; frame < 600; ++frame) {
            retryPending();
            BreakSharedBorderNaturally();
            for (int i = 0; i < count; ++i) assert(g_Players[i].hasBorder == BORDER_READY);
            assert(!awards && !borderEffects && !globals.score && !replay.replayEventFlags);
        }
        dialogue = false;
        retryPending();
        assert(IsSharedBorderActive() && borderEffects == count);
        assert(starts == count && replay.replayEventFlags == 8);
        dialogue = true;
        BreakSharedBorderNaturally();
        const auto score = globals.score;
        assert(awards == 1 && score == 110000);
        assert(g_GameManager.cherryMax == 210000 && g_GameManager.cherryPlus == 0);
        for (int frame = 0; frame < 600; ++frame) {
            retryPending();
            BreakSharedBorderNaturally();
            assert(awards == 1 && globals.score == score);
        }
        for (int i = 0; i < count; ++i) {
            const auto &player = g_Players[i];
            assert(player.hasBorder == BORDER_NONE && player.playerState == PLAYER_STATE_INVULNERABLE);
            assert(player.borderInvulnerabilityTime == 40 && !player.borderEffect);
            assert(!pool[i].inUseFlag && g_cherryMaxBreakGrowth[i] == (i == 0 ? 10000 : 0));
        }

        // A pending bomber can precede or follow the active seat in this traversal.
        for (int i = 0; i < count; ++i) {
            reset();
            auto &waiting = g_Players[i];
            waiting.bombInfo.isInUse = true;
            ActivateSharedBorder();
            assert(waiting.hasBorder == BORDER_READY);
            dialogue = true;
            BreakSharedBorderNaturally();
            assert(awards == 1 && waiting.hasBorder == BORDER_NONE && waiting.playerState == PLAYER_STATE_ALIVE);
            assert(!waiting.borderInvulnerabilityTime);
            dialogue = false;
            waiting.bombInfo.isInUse = false;
            retryPending();
            assert(!IsSharedBorderActive());
        }

        reset();
        g_Players[0].hasBorder = BORDER_READY;
        g_Players[0].BreakBorderNaturally();
        assert(!awards && !globals.score);
        auto &last = g_Players[count - 1];
        last.playerState = spirit;
        ActivateSharedBorder();
        assert(last.hasBorder == BORDER_NONE && borderEffects == count - 1);
    }
    g_ReplayManager = nullptr;
}

void checkPracticeStocks(World &world) {
    ReplayManager replay{};
    g_ReplayManager = &replay;
    const auto reset = [&] {
        world.reset(1);
        globals = {};
        dialogue = false;
        replay.replayEventFlags = 0;
        g_GameManager.isInRetryMenu = 0;
        g_Gui.powerDisplayUpdateFrames = 0;
    };
    for (bool enabled : {false, true}) for (bool playback : {false, true}) {
        const bool protect = enabled && !playback;
        for (int stock : {0, 1, 3}) {
            reset();
            configureStocks(false, enabled, false, false);
            g_GameManager.replay = playback;
            globals.bombsRemaining = stock;
            g_CurFrameGameInputs[0] = TH_BUTTON_BOMB;
            g_Player.respawnTimer = 1;
            g_Player.bombInfo.bombCalc = [](Player *) {};
            g_Player.UpdateBorderAndBombState();
            assert(globals.bombsRemaining == (stock && !protect ? stock - 1 : stock));
            assert(globals.bombsUsed == (stock > 0));
            assert(g_Player.bombInfo.isInUse == (stock > 0));
            assert(replay.replayEventFlags == (stock > 0 ? 1u : 0u));
        }
        for (bool mapLastLife : {false, true}) for (int stock : {0, 1, 3}) {
            reset();
            g_GameManager.replay = playback;
            configureStocks(enabled, false, false, mapLastLife);
            globals.livesRemaining = stock;
            g_Player.playerState = PLAYER_STATE_DEAD;
            g_Player.respawnTimer = 0;
            g_Player.invulnerabilityTimer = 30;
            const bool respawn = stock > 0 || protect;
            const int result = g_Player.UpdateDeath();
            assert(result == int(respawn));
            assert(g_GameManager.isInRetryMenu == !respawn);
            const bool spent = stock > 0 && (!protect || mapLastLife);
            assert(globals.livesRemaining == stock - int(spent));
            assert(globals.bombsRemaining == (respawn ? shooter.initialBombs : 0));
        }
        for (int stock : {0, 1}) for (int value : {0, 15, 16, 17, 128}) {
            reset();
            g_GameManager.replay = playback;
            configureStocks(false, false, enabled, false);
            globals.livesRemaining = stock;
            globals.currentPower = value;
            g_Player.playerState = PLAYER_STATE_DEAD;
            g_Player.respawnTimer = 1;
            g_Player.UpdateDeath();
            assert(globals.currentPower == (protect ? value : stock ? std::max(0, value - 16) : 0));
            assert(items() == (stock ? 6 : 5));
            // SpawnItem converts both sizes to Cherry when F4 keeps Power at MAX.
            const bool cherry = stock && protect && value == 128;
            assert(items(ITEM_CHERRY) == (cherry ? 6 : 0));
            assert(items(ITEM_POWER_BIG) == (stock && !cherry ? 1 : 0));
            assert(items(ITEM_POWER_SMALL) == (stock && !cherry ? 5 : 0));
            assert(items(ITEM_FULL_POWER) == (stock ? 0 : 5));
            assert(replay.replayEventFlags == 4 && g_Gui.powerDisplayUpdateFrames == 2);
        }
    }
    configureStocks(false, false, false, false);
    g_ReplayManager = nullptr;
    g_GameManager.replay = false;
}

void checkBorderAndResources(World &world) {
    world.reset();
    auto &pending = g_Players[1];
    pending.hasBorder = BORDER_READY;
    pending.playerState = spirit;
    pending.invulnerabilityTimer = 13;
    ClearSharedBorderState(&pending);
    assert(pending.hasBorder == BORDER_NONE && world.ghost(1));
    assert(pending.invulnerabilityTimer == 13 && pending.borderInvulnerabilityTime == 0);

    auto &active = g_Players[0];
    active.hasBorder = BORDER_ACTIVE;
    active.playerState = PLAYER_STATE_BORDER;
    Effect effect{};
    effect.inUseFlag = 1;
    active.borderEffect = &effect;
    ClearSharedBorderState(&active);
    assert(active.hasBorder == BORDER_NONE && active.playerState == PLAYER_STATE_INVULNERABLE);
    assert(active.invulnerabilityTimer == 40 && active.borderInvulnerabilityTime == 40);
    assert(!active.borderEffect && !effect.inUseFlag);

    for (int native = 0; native <= 5; ++native) {
        world.reset();
        shooter.initialBombs = native;
        const int expected = std::max(1, native - 1);
        for (int seat : {1, 2}) {
            ResetMultiplayerPlayerResources(seat);
            assert(GetPlayerBombs(seat) == expected);
            assert(world.lives(seat) == 2 && GetPlayerPower(seat) == 0);
        }
        world.place(1, 5, 4, true);
        world.taps(5);
        assert(GetPlayerBombs(1) == expected && world.lives(1) == 5 && GetPlayerPower(1) == 64);
    }
}
#endif
}

int main() {
    World world;
    checkTransfers(world);
    checkGiftPool(world);
    checkPower(world);
    checkRescue(world);
    checkDrops(world);
    checkBomb(world);
#ifndef TEST_TH06
    checkDialogueBorder(world);
    checkBorderAndResources(world);
    checkPracticeStocks(world);
#endif
    std::puts("Cooperative player updates, item collection, rollback, respawn and Bomb protection: PASS");
}
