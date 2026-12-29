// The SDL entry points delegate to the game's real callbacks. Only this
// executable accepts fixture arguments or dispatches scripted menu actions.
#include <SDL3/SDL.h>
#define SDL_MAIN_USE_CALLBACKS
#include <SDL3/SDL_main.h>
#define SDL_AppInit InitializeGame
#define SDL_AppIterate IterateGame
#define SDL_AppQuit QuitGame
#include "main.cpp"
#undef SDL_AppInit
#undef SDL_AppIterate
#undef SDL_AppQuit

namespace Touch { bool DebugStateSelfTest(); }
bool DebugTranslatedLineSelfTest();
bool DebugLocalizedFormatSelfTest();
namespace Localization { bool DebugAsciiTableSelfTest(); }
namespace Localization { bool DebugStringTableSelfTest(); }
bool DebugLocalizedFontMetricsSelfTest();
namespace ThpracImGui { bool DebugLifecycleSelfTest(); }
namespace ThpracImGui { bool DebugInputSamplingSelfTest(); }
namespace PracticeRuntime { void DebugAcceptPracticeMenu(); }
namespace PracticeRuntime { bool DebugReplayMetadataRoundTrip(const char *replayPath); }
namespace PracticeRuntime { bool DebugLoadSessionFile(const char *path); }
namespace PracticeRuntime { bool DebugRestartPreservesConfig(); }
namespace PracticeRuntime { bool DebugSectionCatalogSelfTest(); }
bool DebugThpracResultRoutingSelfTest();
ZunResult DebugRegisterStatsAudit();
ZunResult DebugRegisterSpellAudit();
ZunResult DebugRegisterShotTypeAudit();
void DebugCloseStatsAudit();
static void DebugShowLocalizedStageText()
{
    if (g_Gui.impl == nullptr)
        return;
    g_AnmManager->SetAndExecuteScriptIdx(&g_Gui.impl->stageNameSprite, ANM_SCRIPT_TEXT_STAGE_NAME);
    Localization::ApplyStageTitleImage(&g_Gui.impl->stageNameSprite, 1);
    g_AnmManager->SetAndExecuteScriptIdx(&g_Gui.impl->songNameSprite, ANM_SCRIPT_TEXT_SONG_NAME);
    Localization::ApplyMusicTitleImage(&g_Gui.impl->songNameSprite, 1, 0);
    SDL_Log("th06 dev thcrap: stage title and music title triggered");
}

static void DebugShowLocalizedSpellcard()
{
    if (g_Gui.impl != nullptr)
        g_Gui.ShowSpellcard(0, 0, "");
}

static void DebugShowLocalizedBomb()
{
    if (g_Gui.impl != nullptr)
        g_Gui.ShowBombNamePortrait(ANM_SCRIPT_FACE_BOMB_PORTRAIT,
                             Localization::StringById("th06 Bomb Reimu A", TH_REIMU_A_BOMB_NAME));
}

static void DebugStartStage1BossDialogue()
{
    if (g_Gui.impl == nullptr)
        return;
    g_Gui.impl->MsgRead(0);
}

static ChainCallbackResult DebugStartStage1(MainMenu *)
{
    g_GameManager.difficulty = NORMAL;
    g_GameManager.character = 0;
    g_GameManager.shotType = 0;
    g_GameManager.currentStage = 0;
    g_GameManager.livesRemaining = g_Supervisor.cfg.lifeCount;
    g_GameManager.bombsRemaining = g_Supervisor.cfg.bombCount;
    g_GameManager.isInPracticeMode = 0;
    g_GameManager.isInReplay = 0;
    g_Supervisor.framerateMultiplier = 1.0f;
    g_Supervisor.StopAudio();
    g_Supervisor.curState = SUPERVISOR_STATE_GAMEMANAGER;
    return CHAIN_CALLBACK_RESULT_CONTINUE_AND_REMOVE_JOB;
}

static bool g_OpenMusicRoomForVisualTest = false;
static bool g_MusicRoomVisualTestDispatched = false;
#ifdef TH_DEV_TOOLS
static bool g_StartStage1ForVisualTest = false;
static bool g_ShowStage1TextForVisualTest = false;
static bool g_ShowStage1SpellForVisualTest = false;
static bool g_ShowStage1BombForVisualTest = false;
static bool g_ShowStage1DialogueForVisualTest = false;
static bool g_Stage1VisualTestDispatched = false;
static bool g_Stage1TextVisualTestDispatched = false;
static bool g_Stage1SpellVisualTestDispatched = false;
static bool g_Stage1BombVisualTestDispatched = false;
static bool g_Stage1DialogueVisualTestDispatched = false;
static bool g_TouchStateSelfTest = false;
static bool g_OpenEndingForVisualTest = false;
static int g_EndingViewerSelection = -1;
static bool g_EndingVisualTestDispatched = false;
static int g_EndingVisualTestFrames = 0;
static bool g_ResultSpellAudit = false;
static bool g_ResultSpellAuditDispatched = false;
static int g_ResultSpellAuditFrames = 0;
static bool g_TimeStopInterpolationSelfTest = false;
#ifdef TH_ENABLE_THCRAP
static bool g_ThcrapFontMetricsSelfTest = false;
static bool g_ThcrapAsciiSelfTest = false;
static bool g_ThcrapAsciiFormatSelfTest = false;
static bool g_ThcrapStringSelfTest = false;
static bool g_ThcrapEndingSelfTest = false;
static bool g_ThcrapResultStatsAudit = false;
static bool g_ThcrapResultStatsAuditDispatched = false;
static int g_ThcrapResultStatsAuditFrames = 0;
static bool g_ThcrapResultShotTypeAudit = false;
static bool g_ThcrapResultShotTypeAuditDispatched = false;
static int g_ThcrapResultShotTypeAuditFrames = 0;
#endif
#endif
#ifdef TH_ENABLE_THPRAC
static bool g_OpenThpracMenuForVisualTest = false;
static bool g_ThpracMenuVisualTestDispatched = false;
static bool g_AutoStartThpracVisualTest = false;
static int g_ThpracVisualTestFrames = 0;
static bool g_AutoPauseThpracVisualTest = false;
static bool g_ThpracPauseVisualTestDispatched = false;
static bool g_ThpracReplaySelfTest = false;
#ifdef TH_DEV_TOOLS
static const char *g_ThpracReplayLoadSelfTestPath = nullptr;
#endif
static bool g_ThpracRestartSelfTest = false;
static bool g_ThpracImGuiSelfTest = false;
static bool g_ThpracInputSelfTest = false;
#endif

static bool startedGame = false;

SDL_AppResult SDL_AppInit(void **appstate, int argc, char **argv)
{
    for (int index = 1; index < argc; index++)
        if (std::strcmp(argv[index], "--music-room") == 0)
            g_OpenMusicRoomForVisualTest = true;
#ifdef TH_DEV_TOOLS
        else if (std::strcmp(argv[index], "--stage1") == 0)
            g_StartStage1ForVisualTest = g_ShowStage1TextForVisualTest = g_ShowStage1SpellForVisualTest = true;
        else if (std::strcmp(argv[index], "--stage1-text") == 0)
            g_StartStage1ForVisualTest = g_ShowStage1TextForVisualTest = true;
        else if (std::strcmp(argv[index], "--stage1-spell") == 0)
            g_StartStage1ForVisualTest = g_ShowStage1SpellForVisualTest = true;
        else if (std::strcmp(argv[index], "--stage1-bomb") == 0)
            g_StartStage1ForVisualTest = g_ShowStage1BombForVisualTest = true;
        else if (std::strcmp(argv[index], "--stage1-dialogue") == 0)
            g_StartStage1ForVisualTest = g_ShowStage1DialogueForVisualTest = true;
        else if (std::strcmp(argv[index], "--ending-reimu-a") == 0)
            g_OpenEndingForVisualTest = true;
        else if (std::strcmp(argv[index], "--touch-selftest") == 0)
            g_TouchStateSelfTest = true;
        else if (std::strcmp(argv[index], "--result-spells-audit") == 0)
            g_ResultSpellAudit = true;
        else if (std::strcmp(argv[index], "--time-stop-interp-selftest") == 0)
            g_TimeStopInterpolationSelfTest = true;
#ifdef TH_ENABLE_THCRAP
        else if (std::strcmp(argv[index], "--thcrap-font-selftest") == 0)
            g_ThcrapFontMetricsSelfTest = true;
        else if (std::strcmp(argv[index], "--thcrap-ascii-selftest") == 0)
            g_ThcrapAsciiSelfTest = true;
        else if (std::strcmp(argv[index], "--thcrap-ascii-format-selftest") == 0)
            g_ThcrapAsciiFormatSelfTest = true;
        else if (std::strcmp(argv[index], "--thcrap-strings-selftest") == 0)
            g_ThcrapStringSelfTest = true;
        else if (std::strcmp(argv[index], "--thcrap-ending-selftest") == 0)
            g_ThcrapEndingSelfTest = true;
        else if (std::strcmp(argv[index], "--thcrap-result-stats") == 0)
            g_ThcrapResultStatsAudit = true;
        else if (std::strcmp(argv[index], "--thcrap-result-shottype") == 0)
            g_ThcrapResultShotTypeAudit = true;
        else if (std::strcmp(argv[index], "--thcrap-result-spells") == 0)
            g_ResultSpellAudit = true;
#endif
#endif
#ifdef TH_ENABLE_THPRAC
        else if (std::strcmp(argv[index], "--thprac-menu") == 0)
            g_OpenThpracMenuForVisualTest = true;
        else if (std::strcmp(argv[index], "--thprac-run") == 0)
            g_OpenThpracMenuForVisualTest = g_AutoStartThpracVisualTest = true;
        else if (std::strcmp(argv[index], "--thprac-pause") == 0)
            g_OpenThpracMenuForVisualTest = g_AutoStartThpracVisualTest = g_AutoPauseThpracVisualTest = true;
        else if (std::strcmp(argv[index], "--thprac-replay-selftest") == 0)
            g_ThpracReplaySelfTest = true;
#ifdef TH_DEV_TOOLS
        else if (std::strcmp(argv[index], "--thprac-replay-load-selftest") == 0 && index + 1 < argc)
            g_ThpracReplayLoadSelfTestPath = argv[++index];
#endif
        else if (std::strcmp(argv[index], "--thprac-restart-selftest") == 0)
            g_ThpracRestartSelfTest = true;
        else if (std::strcmp(argv[index], "--thprac-imgui-selftest") == 0)
            g_ThpracImGuiSelfTest = true;
        else if (std::strcmp(argv[index], "--thprac-input-selftest") == 0)
            g_ThpracInputSelfTest = true;
#endif
#ifdef __EMSCRIPTEN__
    g_OpenMusicRoomForVisualTest = EM_ASM_INT({ return Module.eaglerOptions?.debugHarness === 'music-room'; }) != 0;
#ifdef TH_DEV_TOOLS
    g_EndingViewerSelection = EM_ASM_INT({
        const id = Module.eaglerOptions?.debugHarness;
        return id === 'ending-reimu-a' ? 0 :
               id === 'ending-reimu-b' ? 1 :
               id === 'ending-marisa-a' ? 2 :
               id === 'ending-marisa-b' ? 3 :
               id === 'ending-reimu-bad' ? 4 :
               id === 'ending-marisa-bad' ? 5 : -1;
    });
    if (g_EndingViewerSelection >= 0)
        g_OpenEndingForVisualTest = true;
    g_StartStage1ForVisualTest = EM_ASM_INT({
        return Module.eaglerOptions?.debugHarness === 'stage1';
    }) != 0;
#endif
#if defined(TH_DEV_TOOLS) && defined(TH_ENABLE_THCRAP)
    g_ThcrapFontMetricsSelfTest = EM_ASM_INT({ return Module.eaglerOptions?.debugHarness === 'font-metrics'; }) != 0;
    g_ThcrapAsciiSelfTest = EM_ASM_INT({ return Module.eaglerOptions?.debugHarness === 'ascii'; }) != 0;
#endif
#ifdef TH_ENABLE_THPRAC
    g_OpenThpracMenuForVisualTest = EM_ASM_INT({ return Module.eaglerOptions?.debugHarness === 'thprac-menu'; }) != 0;
#endif
#endif

#if defined(TH_DEV_TOOLS) && defined(TH_ENABLE_THCRAP)
    if (g_ThcrapAsciiFormatSelfTest)
    {
        const bool passed = DebugLocalizedFormatSelfTest();
        SDL_Log("th06 thcrap legacy ASCII formatter self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThcrapStringSelfTest)
    {
        bool passed = Localization::DebugStringTableSelfTest();
        if (passed)
        {
            // Exercise the actual variadic Log/Fatal production entry points,
            // not only Localization::LogString().  base_tsa installs
            // strings_lookup#cavesize_6 on both of these functions.
            static const char unableToReadFallback[] = "%sが読み込めないです。\n";
            const char *expectedLogFmt = Localization::LogString(unableToReadFallback);
            g_GameErrorContext.ResetContext();
            g_GameErrorContext.m_ShowMessageBox = false;
            const char *usedLogFmt = g_GameErrorContext.Log(unableToReadFallback, "audit.dat");
            passed = usedLogFmt == expectedLogFmt &&
                     std::strstr(g_GameErrorContext.m_Buffer, "audit.dat") != nullptr;

            static const char twoInstancesFallback[] = "二つは起動できません\n";
            const char *expectedFatalFmt = Localization::LogString(twoInstancesFallback);
            g_GameErrorContext.ResetContext();
            g_GameErrorContext.m_ShowMessageBox = false;
            const char *usedFatalFmt = g_GameErrorContext.Fatal(twoInstancesFallback);
            passed = passed && usedFatalFmt == expectedFatalFmt &&
                     g_GameErrorContext.m_Buffer[0] != '\0' &&
                     g_GameErrorContext.m_ShowMessageBox;

            static const char unknownFallback[] = "TH06 diagnostic audit %s\n";
            g_GameErrorContext.ResetContext();
            g_GameErrorContext.m_ShowMessageBox = false;
            const char *usedUnknownFmt = g_GameErrorContext.Log(unknownFallback, "fallback");
            passed = passed && usedUnknownFmt == unknownFallback &&
                     std::strstr(g_GameErrorContext.m_Buffer, "TH06 diagnostic audit fallback") != nullptr;
            g_GameErrorContext.ResetContext();
            g_GameErrorContext.m_ShowMessageBox = false;
        }
        SDL_Log("th06 thcrap EST1 loader self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThcrapEndingSelfTest)
    {
        const bool passed = DebugTranslatedLineSelfTest();
        SDL_Log("th06 thcrap ending direct-line self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThcrapAsciiSelfTest)
    {
        const bool passed = Localization::DebugAsciiTableSelfTest();
        SDL_Log("th06 thcrap EAS1 loader self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThcrapFontMetricsSelfTest)
    {
        const bool passed = DebugLocalizedFontMetricsSelfTest();
        SDL_Log("th06 thcrap localized SDL_ttf font metrics self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
#endif

#ifdef TH_DEV_TOOLS
    if (g_TimeStopInterpolationSelfTest)
    {
        g_GameManager.isTimeStopped = 1;

        Bullet &bullet = g_BulletManager.bullets[0];
        bullet.state = 1;
        bullet.pos = ZunVec3(123.0f, 234.0f, 0.1f);
        bullet.prevPos = ZunVec3(-10.0f, -20.0f, 0.1f);
        bullet.angle = 2.4f;
        bullet.prevAngle = -1.1f;
        bullet.sprites.spriteBullet.rotation.z = 0.75f;
        bullet.sprites.spriteBullet.prevRotation.z = -0.25f;

        Laser &laser = g_BulletManager.lasers[0];
        laser.inUse = 1;
        laser.pos = ZunVec3(30.0f, 40.0f, 0.0f);
        laser.prevPos = ZunVec3(-30.0f, -40.0f, 0.0f);
        laser.angle = 1.6f;
        laser.prevAngle = -2.0f;
        laser.startOffset = 12.0f;
        laser.prevStartOffset = -12.0f;
        laser.endOffset = 80.0f;
        laser.prevEndOffset = 4.0f;

        Item &item = g_ItemManager.items[0];
        item.isInUse = 1;
        item.currentPosition = ZunVec3(55.0f, 66.0f, 0.0f);
        item.prevPosition = ZunVec3(-55.0f, -66.0f, 0.0f);

        g_Player.positionCenter = ZunVec3(192.0f, 384.0f, 0.0f);
        g_Player.prevPositionCenter = ZunVec3(100.0f, 300.0f, 0.0f);
        PlayerBullet &playerBullet = g_Player.bullets[0];
        playerBullet.bulletState = BULLET_STATE_FIRED;
        playerBullet.position = ZunVec3(200.0f, 250.0f, 0.495f);
        playerBullet.prevPosition = ZunVec3(10.0f, 20.0f, 0.495f);

        Player::OnUpdate(&g_Player);
        BulletManager::OnUpdate(&g_BulletManager);

        const bool playerFrozen = g_Player.prevPositionCenter.x == g_Player.positionCenter.x &&
                                  g_Player.prevPositionCenter.y == g_Player.positionCenter.y &&
                                  playerBullet.prevPosition.x == playerBullet.position.x &&
                                  playerBullet.prevPosition.y == playerBullet.position.y;
        const bool bulletFrozen = bullet.prevPos.x == bullet.pos.x && bullet.prevPos.y == bullet.pos.y &&
                                  bullet.prevAngle == bullet.angle &&
                                  bullet.sprites.spriteBullet.prevRotation.z == bullet.sprites.spriteBullet.rotation.z;
        const bool laserFrozen = laser.prevPos.x == laser.pos.x && laser.prevPos.y == laser.pos.y &&
                                 laser.prevAngle == laser.angle && laser.prevStartOffset == laser.startOffset &&
                                 laser.prevEndOffset == laser.endOffset;
        const bool itemFrozen = item.prevPosition.x == item.currentPosition.x &&
                                item.prevPosition.y == item.currentPosition.y;
        const bool passed = playerFrozen && bulletFrozen && laserFrozen && itemFrozen;
        SDL_Log("th06 Sakuya time-stop interpolation self-test: player=%s bullet=%s laser=%s item=%s overall=%s",
                playerFrozen ? "PASS" : "FAIL", bulletFrozen ? "PASS" : "FAIL",
                laserFrozen ? "PASS" : "FAIL", itemFrozen ? "PASS" : "FAIL", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_TouchStateSelfTest)
    {
        const bool passed = Touch::DebugStateSelfTest();
        SDL_Log("th06 touch finger-state self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
#endif
#ifdef TH_ENABLE_THPRAC
    if ((g_ThpracReplayLoadSelfTestPath || g_ThpracReplaySelfTest || g_ThpracRestartSelfTest ||
         g_ThpracImGuiSelfTest || g_ThpracInputSelfTest) &&
        g_Supervisor.LoadConfig(TH_CONFIG_FILE) != ZUN_SUCCESS)
        return SDL_APP_FAILURE;
#ifdef TH_DEV_TOOLS
    if (g_ThpracReplayLoadSelfTestPath != nullptr)
    {
        ReplayHeader *replay = reinterpret_cast<ReplayHeader *>(FileSystem::OpenPath(g_ThpracReplayLoadSelfTestPath, 1));
        const i32 replaySize = g_LastFileSize;
        const bool replayValid = replay != nullptr &&
            ReplayManager::ValidateReplayData(replay, replaySize) == ZUN_SUCCESS;
        std::free(replay);
        const bool loaded = PracticeRuntime::LoadReplayMetadata(g_ThpracReplayLoadSelfTestPath);
        const PracticeRuntime::Config &config = PracticeRuntime::GetConfig();
        const bool passed = replayValid && loaded && config.active && config.mode != 0;
        SDL_Log("th06 thprac upstream replay load self-test: %s path=%s replay=%s mode=%d stage=%d section=%d",
                passed ? "PASS" : "FAIL", g_ThpracReplayLoadSelfTestPath,
                replayValid ? "VALID" : "INVALID",
                config.mode, config.stage, config.section);
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
#endif
    if (g_ThpracReplaySelfTest)
    {
        const bool passed = PracticeRuntime::DebugReplayMetadataRoundTrip("thprac-replay-selftest.rpy");
        SDL_Log("th06 thprac replay metadata round-trip: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThpracRestartSelfTest)
    {
        const bool passed = PracticeRuntime::DebugRestartPreservesConfig();
        SDL_Log("th06 thprac restart parameter preservation: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThpracImGuiSelfTest)
    {
        const bool lifecyclePassed = ThpracImGui::DebugLifecycleSelfTest();
        const bool resultRoutingPassed = DebugThpracResultRoutingSelfTest();
        SDL_Log("th06 thprac Result routing self-test: %s", resultRoutingPassed ? "PASS" : "FAIL");
        const bool sectionPassed = PracticeRuntime::DebugSectionCatalogSelfTest() && resultRoutingPassed;
        const bool passed = lifecyclePassed && sectionPassed;
        SDL_Log("th06 thprac ImGui/font + section-catalog self-test: lifecycle=%s sections=%s overall=%s",
                lifecyclePassed ? "PASS" : "FAIL", sectionPassed ? "PASS" : "FAIL",
                passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThpracInputSelfTest)
    {
        const bool passed = ThpracImGui::DebugInputSamplingSelfTest();
        SDL_Log("th06 thprac Gen1 input sampling self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
#endif

    startedGame = true;
    return InitializeGame(appstate, argc, argv);
}

#if defined(__EMSCRIPTEN__) && defined(TH_ENABLE_NETPLAY)
static ChainCallbackResult StartEndingCycle(MainMenu *menu)
{
    const auto result = StartNetplayGame(menu);
    if (g_GameManager.difficulty != EXTRA)
        g_GameManager.currentStage = 5;
    return result;
}
#endif

SDL_AppResult SDL_AppIterate(void *appstate)
{
    if (g_OpenMusicRoomForVisualTest && !g_MusicRoomVisualTestDispatched &&
        g_MainMenu.chainCalc != nullptr)
    {
        // Drive the same transition as selecting Music Room in the real main
        // menu, after its shared title resources have finished loading.
        g_MainMenu.gameState = STATE_MUSIC_ROOM;
        g_MainMenu.stateTimer = 60;
        for (AnmVm &vm : g_MainMenu.vm)
            vm.pendingInterrupt = 4;
        g_MusicRoomVisualTestDispatched = true;
    }
#ifdef TH_DEV_TOOLS
    if (g_OpenEndingForVisualTest && !g_EndingVisualTestDispatched && g_MainMenu.chainCalc != nullptr)
    {
        // Developer viewer/audit only. Seed the same fields that select the
        // requested production ending; registration, AddedCallback, END
        // parsing, ANM/background/text drawing remain the real game path.
        const int selection = g_EndingViewerSelection >= 0 ? g_EndingViewerSelection : 0;
        const bool badEnding = selection >= 4;
        g_GameManager.character = (selection == 2 || selection == 3 || selection == 5) ? CHARA_MARISA : CHARA_REIMU;
        g_GameManager.shotType = (selection == 1 || selection == 3) ? SHOT_TYPE_B : SHOT_TYPE_A;
        g_GameManager.difficulty = NORMAL;
        g_GameManager.numRetries = badEnding ? 1 : 0;
        const int shotTypeAndCharacter = g_GameManager.character * 2 + g_GameManager.shotType;
        g_GameManager.clrd[shotTypeAndCharacter].difficultyClearedWithRetries[NORMAL] = 99;
        g_GameManager.clrd[shotTypeAndCharacter].difficultyClearedWithoutRetries[NORMAL] = 99;
        ChainElem *mainMenuCalc = g_MainMenu.chainCalc;
        g_Chain.Cut(mainMenuCalc);
        g_MainMenu.chainCalc = nullptr;
        // This is the exact state pair consumed by Supervisor::OnUpdate after
        // gameplay sets curState=ENDING and returns to the main-menu target.
        g_Supervisor.curState = SUPERVISOR_STATE_ENDING;
        g_Supervisor.wantedState = SUPERVISOR_STATE_MAINMENU;
        g_EndingVisualTestDispatched = true;
        g_EndingVisualTestFrames = 0;
        SDL_Log("TH06 ending viewer: dispatched selection=%d localization=%d",
                selection, Localization::Active() ? 1 : 0);
    }
    if (g_EndingVisualTestDispatched && g_EndingViewerSelection < 0 && ++g_EndingVisualTestFrames == 240)
    {
        SDL_Log("TH06 ending audit: PASS window completed localization=%d",
                Localization::Active() ? 1 : 0);
        return SDL_APP_SUCCESS;
    }
#ifdef TH_ENABLE_THCRAP
    if (g_ThcrapResultStatsAudit && !g_ThcrapResultStatsAuditDispatched && g_MainMenu.chainCalc != nullptr)
    {
        ChainElem *mainMenuCalc = g_MainMenu.chainCalc;
        g_Chain.Cut(mainMenuCalc);
        g_MainMenu.chainCalc = nullptr;
        g_Supervisor.framerateMultiplier = 1.0f;
        if (DebugRegisterStatsAudit() != ZUN_SUCCESS)
        {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "TH06 thcrap result stats audit: failed to register");
            return SDL_APP_FAILURE;
        }
        g_Supervisor.curState = SUPERVISOR_STATE_RESULTSCREEN_FROMGAME;
        g_Supervisor.wantedState = SUPERVISOR_STATE_RESULTSCREEN_FROMGAME;
        g_ThcrapResultStatsAuditDispatched = true;
        g_ThcrapResultStatsAuditFrames = 0;
    }
    if (g_ThcrapResultStatsAuditDispatched && ++g_ThcrapResultStatsAuditFrames == 180)
    {
        DebugCloseStatsAudit();
        SDL_Log("TH06 thcrap result stats audit: PASS window completed");
        return SDL_APP_SUCCESS;
    }
    if (g_ThcrapResultShotTypeAudit && !g_ThcrapResultShotTypeAuditDispatched && g_MainMenu.chainCalc != nullptr)
    {
        ChainElem *mainMenuCalc = g_MainMenu.chainCalc;
        g_Chain.Cut(mainMenuCalc);
        g_MainMenu.chainCalc = nullptr;
        g_Supervisor.framerateMultiplier = 1.0f;
        if (DebugRegisterShotTypeAudit() != ZUN_SUCCESS)
        {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "TH06 thcrap result shot-type audit: failed to register");
            return SDL_APP_FAILURE;
        }
        g_Supervisor.curState = SUPERVISOR_STATE_RESULTSCREEN_FROMGAME;
        g_Supervisor.wantedState = SUPERVISOR_STATE_RESULTSCREEN_FROMGAME;
        g_ThcrapResultShotTypeAuditDispatched = true;
        g_ThcrapResultShotTypeAuditFrames = 0;
    }
    if (g_ThcrapResultShotTypeAuditDispatched && ++g_ThcrapResultShotTypeAuditFrames == 90)
    {
        DebugCloseStatsAudit();
        SDL_Log("TH06 thcrap result shot-type audit: PASS window completed");
        return SDL_APP_SUCCESS;
    }
#endif
    if (g_ResultSpellAudit && !g_ResultSpellAuditDispatched && g_MainMenu.chainCalc != nullptr)
    {
        ChainElem *mainMenuCalc = g_MainMenu.chainCalc;
        g_Chain.Cut(mainMenuCalc);
        g_MainMenu.chainCalc = nullptr;
        g_Supervisor.framerateMultiplier = 1.0f;
        if (DebugRegisterSpellAudit() != ZUN_SUCCESS)
        {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "TH06 result spell audit: failed to register");
            return SDL_APP_FAILURE;
        }
        g_Supervisor.curState = SUPERVISOR_STATE_RESULTSCREEN_FROMGAME;
        g_Supervisor.wantedState = SUPERVISOR_STATE_RESULTSCREEN_FROMGAME;
        g_ResultSpellAuditDispatched = true;
        g_ResultSpellAuditFrames = 0;
    }
    if (g_ResultSpellAuditDispatched && ++g_ResultSpellAuditFrames == 120)
    {
        DebugCloseStatsAudit();
        SDL_Log("TH06 result spell audit: PASS window completed localization=%d",
                Localization::Active() ? 1 : 0);
        return SDL_APP_SUCCESS;
    }
    if (g_StartStage1ForVisualTest && !g_Stage1VisualTestDispatched && g_MainMenu.chainCalc != nullptr)
    {
        g_MainMenu.chainCalc->callback = reinterpret_cast<ChainCallback>(DebugStartStage1);
        g_Stage1VisualTestDispatched = true;
    }
    if (g_StartStage1ForVisualTest && g_Stage1VisualTestDispatched && g_Gui.impl != nullptr)
    {
        if (g_ShowStage1TextForVisualTest && !g_Stage1TextVisualTestDispatched && g_GameManager.gameFrames >= 180)
        {
            DebugShowLocalizedStageText();
            g_Stage1TextVisualTestDispatched = true;
        }
        if (g_ShowStage1SpellForVisualTest && !g_Stage1SpellVisualTestDispatched && g_GameManager.gameFrames >= 180)
        {
            DebugShowLocalizedSpellcard();
            g_Stage1SpellVisualTestDispatched = true;
        }
        if (g_ShowStage1BombForVisualTest && !g_Stage1BombVisualTestDispatched && g_GameManager.gameFrames >= 180)
        {
            DebugShowLocalizedBomb();
            g_Stage1BombVisualTestDispatched = true;
        }
        if (g_ShowStage1DialogueForVisualTest && !g_Stage1DialogueVisualTestDispatched &&
            g_GameManager.gameFrames >= 180)
        {
            DebugStartStage1BossDialogue();
            g_Stage1DialogueVisualTestDispatched = true;
        }
    }
#endif
#ifdef TH_ENABLE_THPRAC
    if (g_OpenThpracMenuForVisualTest && !g_ThpracMenuVisualTestDispatched &&
        g_MainMenu.chainCalc != nullptr)
    {
        // Desktop-only UI harness: provide the same character data that the
        // vanilla Practice flow has already committed before stage selection.
        g_GameManager.difficulty = NORMAL;
        g_GameManager.character = 0;
        g_GameManager.shotType = 0;
        g_GameManager.isInPracticeMode = 1;
        g_MainMenu.gameState = STATE_PRACTICE_LVL_SELECT;
        g_MainMenu.stateTimer = 0;
        g_ThpracMenuVisualTestDispatched = true;
    }
    if (g_AutoStartThpracVisualTest && g_ThpracMenuVisualTestDispatched &&
        ++g_ThpracVisualTestFrames == 1)
    {
#ifdef TH_DEV_TOOLS
        // Explicit developer harness only. The real desktop entry remains
        // vanilla Practice -> character/shot -> stage-selection position.
        PracticeRuntime::DebugLoadSessionFile("thprac-session.json");
#endif
    }
    if (g_AutoStartThpracVisualTest && g_ThpracMenuVisualTestDispatched &&
        g_ThpracVisualTestFrames == 30)
        PracticeRuntime::DebugAcceptPracticeMenu();
    if (g_AutoPauseThpracVisualTest && !g_ThpracPauseVisualTestDispatched &&
        PracticeRuntime::Active() && g_Supervisor.curState == SUPERVISOR_STATE_GAMEMANAGER &&
        g_ThpracVisualTestFrames > 180)
    {
        g_GameManager.isInGameMenu = 1;
        g_ThpracPauseVisualTestDispatched = true;
    }
#endif
#if defined(__EMSCRIPTEN__) && defined(TH_ENABLE_NETPLAY)
    if (EM_ASM_INT({ return Module.eaglerOptions?.netplayEndingCycle ? 1 : 0; }))
    {
        if (g_NetplayLanProduction && !g_NetplayProductionDispatched && g_MainMenu.chainCalc &&
            Netplay::Th06LanStageProbe::TransportReady())
        {
            g_MainMenu.chainCalc->callback = reinterpret_cast<ChainCallback>(StartEndingCycle);
            g_NetplayProductionDispatched = true;
        }
        bool found = false;
        for (auto *link = g_Chain.calcChain.next; link; link = link->next)
        {
            if (link->callback != reinterpret_cast<ChainCallback>(ResultScreen::OnUpdate)) continue;
            found = true;
            EM_ASM({ globalThis.__eaglerNetplayResultState = $0; },
                   static_cast<int>(static_cast<ResultScreen *>(link->arg)->resultScreenState));
        }
        EM_ASM({
            if (globalThis.__eaglerNetplayResultEntered && !$0) {
                globalThis.__eaglerNetplayResultCompleted = true;
                globalThis.__eaglerNetplayResultState = -1;
            }
        }, found);
    }
#endif
    return IterateGame(appstate);
}

void SDL_AppQuit(void *appstate, SDL_AppResult result)
{
    if (startedGame)
        QuitGame(appstate, result);
}
