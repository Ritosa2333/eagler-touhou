#pragma once

#include "ResultScreen.hpp"
#include "Rng.hpp"
#include "Supervisor.hpp"
#include "ZunResult.hpp"
#include "inttypes.hpp"
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#include "Multiplayer.hpp"
#endif

struct ZunGlobals
{
    u32 guiScore;
    u32 score;
    u32 guiScoreDifference;
    u32 highScore;
    u8 highScoreNumContinues;
    // pad 3
    i32 grazeInStage;
    i32 grazeInTotal;
    i32 spellCardsCaptured;
    u8 numRetries;
    // pad 3
    i32 pointItemsCollectedThisStage;
    i32 pointItemsCollectedForExtend;
    i32 extendsFromPointItems;
    i32 nextNeededPointItemsForExtend;
    i32 rng1[7];
    f32 deaths; // ZUN quirk: Why the fuck are these stored as floats
    f32 rngFloat1[2];
    f32 livesRemaining;
    f32 rngFloat2[2];
    f32 bombsRemaining;
    f32 bombsUsed;
    f32 rngFloat3[3];
    f32 currentPower;
    f32 rngFloat4[2];
    i32 cherryStart;
    i32 rng2[8];
    u32 curCsum;
    i32 csumAsSum;
    i32 csumData[5];
};

#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
// P1 stays in TH07's original integrity-checked globals.  Guest resources are
// sidecar state so neither the save/replay layout nor the original globals are
// enlarged by multiplayer.
struct MultiplayerPlayerResources
{
    i32 livesRemaining;
    i32 bombsRemaining;
    i32 currentPower;
};

struct MultiplayerContributionStats
{
    u32 enemiesDefeated;
    u32 damageDealt;
    u32 challengeDeaths = 0;
};

extern MultiplayerPlayerResources
    g_MultiplayerPlayerResources[TH07_MULTI_MAX_GUESTS];
extern MultiplayerContributionStats
    g_MultiplayerContributionStats[TH07_MULTI_MAX_PLAYERS];

#define g_Player2Resources (g_MultiplayerPlayerResources[0])
#define g_Player3Resources (g_MultiplayerPlayerResources[1])

i32 GetPlayerLives(u8 playerId);
i32 GetPlayerBombs(u8 playerId);
i32 GetPlayerPower(u8 playerId);
i32 GetPlayerCherryPlus(u8 playerId);
u32 GetPlayerEnemiesDefeated(u8 playerId);
u32 GetPlayerDamageDealt(u8 playerId);
void SetPlayerLives(u8 playerId, i32 amount);
void SetPlayerBombs(u8 playerId, i32 amount);
i32 GetPlayerInitialBombs(u8 playerId);
void SetPlayerPower(u8 playerId, i32 amount);
void SetPlayerCherryPlus(u8 playerId, i32 amount);
void AddPlayerLives(u8 playerId, i32 amount);
void AddPlayerBombs(u8 playerId, i32 amount);
void AddPlayerPower(u8 playerId, i32 amount);
void AddPlayerCherryPlus(u8 playerId, i32 amount);
void AddPlayerEnemiesDefeated(u8 playerId, u32 amount);
void AddPlayerDamageDealt(u8 playerId, u32 amount);
void ResetPlayerContributionStats();
void ResetMultiplayerPlayerResources(u8 playerId);
void ResetPlayer2Resources();
void ExtendPlayerFromItem(u8 playerId);
void ExtendAllPlayersFromPoints();
i32 GetSharedBorderThreshold();
f32 GetMultiplayerBossDamageMultiplier();
f32 GetMultiplayerBombDamageMultiplier();
i32 GetMultiplayerRankPenalty(i32 amount);
void ApplyActivePlayerCountParameters(i32 previousCount, i32 newCount);
#endif

struct Rank
{
    i32 rank;
    i32 maxRank;
    i32 minRank;
};

struct GameManager
{
    void StartStageMusic();
    bool StageMusicStarted() const;
    GameManager();

    void RegenerateGameIntegrityCsum()
    {
        this->globals->rng1[2] = g_Rng.GetRandomU32InRange(100000) + 6543;
        this->globals->rng2[3] = g_Rng.GetRandomU32InRange(100000) + 6543;
        this->globals->curCsum = this->globals->rng1[2];

        this->globals->csumAsSum = ComputeGameIntegrityCsum();
        this->csumFloat = (f32)(this->globals->csumAsSum + this->globals->rng2[3]);
    }

    void SetBombsRemainingAndComputeCsum(i32 param_1)
    {
        this->globals->bombsRemaining = (f32)param_1;
        this->globals->curCsum = this->globals->rng1[2];
        this->globals->csumAsSum = ComputeGameIntegrityCsum();
        this->csumFloat = (f32)(this->globals->csumAsSum + this->globals->rng2[3]);
    }

    ZunBool CheckGameIntegrity()
    {
        return FALSE;
    }

    void AddCurrentPower(i32 amount);

    void RerollRng()
    {
        this->globals->rng1[0] = g_Rng.GetRandomU32InRange(100000) + 6543;
        this->globals->rng1[1] = g_Rng.GetRandomU32InRange(100000) + 6543;
        this->globals->rng1[2] = g_Rng.GetRandomU32InRange(100000) + 6543;
        this->globals->rng1[3] = g_Rng.GetRandomU32InRange(100000) + 6543;
        this->globals->rng1[4] = g_Rng.GetRandomU32InRange(100000) + 6543;
        this->globals->rngFloat3[0] = g_Rng.GetRandomFloatInRange(100000.0f) + 6543.0f;
        this->globals->rngFloat3[1] = g_Rng.GetRandomFloatInRange(100000.0f) + 6543.0f;
        this->globals->rngFloat3[2] = g_Rng.GetRandomFloatInRange(100000.0f) + 6543.0f;
    }

    void CheckGameIntegrityOnDeath(i32 amount)
    {
        if (CheckGameIntegrity())
        {
            NUKE_SUPERVISOR();
        }
        this->globals->deaths += (f32)amount;
        RegenerateGameIntegrityCsum();
    }

    void AddBombsUsed(i32 amount)
    {
        if (CheckGameIntegrity())
        {
            NUKE_SUPERVISOR();
        }
        this->globals->bombsUsed += (f32)amount;
        RegenerateGameIntegrityCsum();
    }

    void SetIsReplay(ZunBool replay)
    {
        this->replay = replay;
    }

    void AddScore(i32 score)
    {
        this->globals->score += score / 10;
    }

    ZunBool IsCherryAtMax()
    {
        return this->cherry >= this->cherryMax;
    }

    void SetCurrentPower(i32 amount)
    {
        this->globals->currentPower = (f32)amount;
    }

    void SetLivesRemaining(i32 amount)
    {
        this->globals->livesRemaining = (f32)amount;
    }

    static ZunResult RegisterChain();
    static void CutChain();

    static ZunResult AddedCallback(GameManager *arg);
    static ZunResult DeletedCallback(GameManager *arg);
    static u32 OnUpdate(GameManager *arg);
    static u32 OnDraw(GameManager *arg);

    static i32 ByteCsumAccumulator(u8 *param_1, i32 param_2);
    i32 ComputeGameIntegrityCsum();

    ZunBool HasReachedMaxClearsAnyDifficulty(i32 shotType);
    ZunBool HasReachedMaxClearsAnyShotType();
    ZunBool HasUnlockedPhantasm(i32 shotType);
    ZunBool HasUnlockedPhantasmAndMaxClears();

    void AddBombsRemaining(i32 amount);
    void AddCherryPlus(i32 amount);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    void AddCherryPlusForPlayer(i32 amount, u8 playerId);
#endif
    void AddCherry(i32 amount);
    void AddLivesRemaining(i32 amount);
    void ExtendFromPoints();

    void DecreaseSubrank(i32 amount);
    void IncreaseCherry(i32 amount);
    void IncreaseCherryMax(i32 amount);
    void IncreaseSubrank(i32 amount);
    void InitializeRank();
    static void InitializeRngAndCsum();
    i32 IsInBounds(f32 x, f32 y, f32 widthPx, f32 heightPx);
    void ResetRegionsPos();

    static void DrawLoadingSprite();

    void Pause();

    void *tmpBuffer;
    GameConfiguration *defaultCfg;
    ZunGlobals *globals;
    i8 isTimeStopped;
    i8 slowModeSlowActive;
    // pad 2
    i32 difficulty;
    u32 difficultyMask;
    struct Catk catk[SPELLCARD_COUNT];
    struct Catk catkAgain[SPELLCARD_COUNT];
    struct Clrd clrd[SHOT_COUNT];
    struct Pscr pscr[6][6][4];
    struct Plst plst;
    ZunBool isPaused;
    i8 powerItemCountForScore;
    u8 character;
    u8 shotType;
    u8 shotTypeAndCharacter;
    union {
        u32 flags;
        struct
        {
            u32 practice : 1;
            u32 demo : 1;
            u32 notInMenu : 1;
            u32 replay : 1;
            u32 finished : 1;
        };
    };
    u8 isInPauseMenu;
    u8 isInRetryMenu;
    u8 demoIdx;
    u8 replayStage;
    i32 demoFrames;
    char replayFilename[512];
    u16 stageRngSeed;
    // pad 2
    i32 framesThisStage;
    i32 currentStage;
    i32 unused_95f0;
    Float2 arcadeRegionTopLeftPos;
    Float2 arcadeRegionSize;
    Float2 playerMovementAreaTopLeftPos;
    Float2 playerMovementAreaSize;
    f32 csumFloat;
    i32 cherryMax;
    i32 cherry;
    i32 cherryPlus;
    ZunBool phantasmUnlocked;
    i32 playTimeAll; // ZUN name: PlayTimeAll
    u32 bulletLagTime;
    i32 maxRetries;
    Rank rank;
    i32 subrank;
};

extern GameManager g_GameManager;
