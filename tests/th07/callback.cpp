// The SDL entry points delegate to the game's real callbacks. Only this
// executable accepts fixture arguments or dispatches scripted menu actions.
#include <SDL3/SDL.h>
#define SDL_MAIN_USE_CALLBACKS
#include <SDL3/SDL_main.h>
#define SDL_AppInit InitializeGame
#define SDL_AppIterate IterateGame
#define SDL_AppQuit QuitGame
#if defined(__EMSCRIPTEN__) && defined(TH_ENABLE_NETPLAY)
#include "Chain.hpp"
#include "GameManager.hpp"
#include <emscripten.h>

namespace
{
// The main callback cuts the menu immediately before registering the stage.
struct LaunchChain
{
    void Cut(ChainElem *elem)
    {
        const int stage = EM_ASM_INT({
            const o = Module.eaglerOptions;
            return o?.debugHarness === 'netplay-lan-stage1' &&
                Number.isInteger(o.netplayTestStage) && o.netplayTestStage >= 1 &&
                o.netplayTestStage <= 6 ? o.netplayTestStage : 0;
        });
        if (stage) g_GameManager.currentStage = stage - 1;
        g_Chain.Cut(elem);
    }
    void Release() { g_Chain.Release(); }
} launchChain;
}
#define g_Chain launchChain
#endif
#include "main.cpp"
#undef g_Chain
#undef SDL_AppInit
#undef SDL_AppIterate
#undef SDL_AppQuit

namespace Touch { bool DebugStateSelfTest(); }
bool DebugTranslatedLineSelfTest();
bool DebugLocalizedFormatSelfTest();
namespace Localization { bool DebugAsciiTableSelfTest(); }
namespace Localization { bool DebugStringTableSelfTest(); }
namespace Localization { bool DebugBossImageRowContractSelfTest(); }
bool DebugLocalizedFontMetricsSelfTest();
bool DebugLayoutSelfTest();
namespace ThpracImGui { bool DebugLifecycleSelfTest(); }
namespace ThpracImGui { bool DebugInputSamplingSelfTest(); }
namespace PracticeRuntime { void DebugAcceptPracticeMenu(); }
namespace PracticeRuntime { bool DebugReplayMetadataRoundTrip(const char *replayPath); }
ZunResult OpenResultScreenFixture(i32 type);

#ifdef TH_ENABLE_THPRAC
static bool g_OpenThpracMenuForVisualTest = false;
static bool g_ThpracMenuVisualTestDispatched = false;
static bool g_AutoStartThpracVisualTest = false;
static bool g_AutoPauseThpracVisualTest = false;
static bool g_ThpracPauseVisualTestDispatched = false;
static int g_ThpracVisualTestFrames = 0;
#endif
static bool g_OpenMusicRoomForVisualTest = false;
static bool g_MusicRoomVisualTestDispatched = false;
static bool g_DemoDeterminismHarness = false;
static bool g_DemoDeterminismHarnessDispatched = false;
static i32 g_DemoDeterminismIndex = 0;
#ifdef TH_DEV_TOOLS
static i32 g_StageVisualTestIndex = -1;
static bool g_Stage1VisualTestDispatched = false;
static bool g_Stage1VisualTestPrepared = false;
static bool g_OpenResultSpellsForVisualTest = false;
static bool g_ResultSpellsVisualTestDispatched = false;
static bool g_OpenResultStatsForVisualTest = false;
static bool g_ResultStatsVisualTestDispatched = false;
static bool g_OpenResultStatsPhantasmForVisualTest = false;
static bool g_OpenEndingForVisualTest = false;
static i32 g_EndingViewerSelection = -1;
static bool g_EndingVisualTestDispatched = false;
static i32 g_CharacterSelectVisualTestIndex = -1;
static bool g_CharacterSelectVisualTestDispatched = false;
static i32 g_MenuStringVisualTestState = -1;
static bool g_MenuStringVisualTestDispatched = false;
static bool g_TouchStateSelfTest = false;
#ifdef TH_ENABLE_THCRAP
static bool g_ThcrapFontMetricsSelfTest = false;
static bool g_ThcrapTextImageSelfTest = false;
static bool g_ThcrapAsciiSelfTest = false;
static bool g_ThcrapStringSelfTest = false;
static bool g_ThcrapAsciiFormatSelfTest = false;
static bool g_ThcrapLayoutSelfTest = false;
static bool g_ThcrapEndingSelfTest = false;
#endif
#endif
#ifdef TH_ENABLE_THPRAC
static bool g_ThpracImGuiSelfTest = false;
static bool g_ThpracInputSelfTest = false;
static bool g_ThpracReplaySelfTest = false;
#endif

static bool startedGame = false;

SDL_AppResult SDL_AppInit(void **appstate, int argc, char **argv)
{
    for (int index = 1; index < argc; index++)
        if (std::strcmp(argv[index], "--music-room") == 0)
            g_OpenMusicRoomForVisualTest = true;
#ifdef TH_DEV_TOOLS
        else if (std::strcmp(argv[index], "--stage1") == 0)
            g_StageVisualTestIndex = 0;
        else if (std::strcmp(argv[index], "--stage4") == 0)
            g_StageVisualTestIndex = 3;
        else if (std::strcmp(argv[index], "--result-spells") == 0)
            g_OpenResultSpellsForVisualTest = true;
        else if (std::strcmp(argv[index], "--result-stats") == 0)
            g_OpenResultStatsForVisualTest = true;
        else if (std::strcmp(argv[index], "--result-stats-phantasm") == 0)
            g_OpenResultStatsPhantasmForVisualTest = true;
        else if (std::strcmp(argv[index], "--ending-reimu-a") == 0)
            g_OpenEndingForVisualTest = true;
        else if (std::strcmp(argv[index], "--character-select-reimu") == 0)
            g_CharacterSelectVisualTestIndex = CHAR_REIMU;
        else if (std::strcmp(argv[index], "--character-select-marisa") == 0)
            g_CharacterSelectVisualTestIndex = CHAR_MARISA;
        else if (std::strcmp(argv[index], "--character-select-sakuya") == 0)
            g_CharacterSelectVisualTestIndex = CHAR_SAKUYA;
        else if (std::strcmp(argv[index], "--options-menu-audit") == 0)
            g_MenuStringVisualTestState = MENU_STATE_OPTIONS;
        else if (std::strcmp(argv[index], "--key-config-menu-audit") == 0)
            g_MenuStringVisualTestState = MENU_STATE_KEY_CONFIG;
        else if (std::strcmp(argv[index], "--touch-selftest") == 0)
            g_TouchStateSelfTest = true;
#ifdef TH_ENABLE_THCRAP
        else if (std::strcmp(argv[index], "--thcrap-font-selftest") == 0)
            g_ThcrapFontMetricsSelfTest = true;
        else if (std::strcmp(argv[index], "--thcrap-textimage-selftest") == 0)
            g_ThcrapTextImageSelfTest = true;
        else if (std::strcmp(argv[index], "--thcrap-ascii-selftest") == 0)
            g_ThcrapAsciiSelfTest = true;
        else if (std::strcmp(argv[index], "--thcrap-string-selftest") == 0)
            g_ThcrapStringSelfTest = true;
        else if (std::strcmp(argv[index], "--thcrap-ascii-format-selftest") == 0)
            g_ThcrapAsciiFormatSelfTest = true;
        else if (std::strcmp(argv[index], "--thcrap-layout-selftest") == 0)
            g_ThcrapLayoutSelfTest = true;
        else if (std::strcmp(argv[index], "--thcrap-ending-selftest") == 0)
            g_ThcrapEndingSelfTest = true;
#endif
#endif
#ifdef TH_ENABLE_THPRAC
        else if (std::strcmp(argv[index], "--thprac-menu") == 0)
            g_OpenThpracMenuForVisualTest = true;
        else if (std::strcmp(argv[index], "--thprac-run") == 0)
            g_OpenThpracMenuForVisualTest = g_AutoStartThpracVisualTest = true;
        else if (std::strcmp(argv[index], "--thprac-pause") == 0)
            g_OpenThpracMenuForVisualTest = g_AutoStartThpracVisualTest = g_AutoPauseThpracVisualTest = true;
        else if (std::strcmp(argv[index], "--thprac-imgui-selftest") == 0)
            g_ThpracImGuiSelfTest = true;
        else if (std::strcmp(argv[index], "--thprac-input-selftest") == 0)
            g_ThpracInputSelfTest = true;
        else if (std::strcmp(argv[index], "--thprac-replay-selftest") == 0)
            g_ThpracReplaySelfTest = true;
#endif

#if defined(TH_DEV_TOOLS) && defined(__EMSCRIPTEN__)
    // Hosted/browser audit paths already communicate through eaglerOptions.
    // SDL3's callback-main wrapper does not preserve Module.callMain argv in
    // the same shape as the native test executable, so bind this Web-only
    // visual audit directly to the hidden debugHarness instead of changing the
    // production launch argument contract.
    if (EM_ASM_INT({
            return Module.eaglerOptions?.debugHarness === 'result-stats-phantasm' ? 1 : 0;
        }))
        g_OpenResultStatsPhantasmForVisualTest = true;
#endif
#ifdef __EMSCRIPTEN__
    g_OpenMusicRoomForVisualTest = EM_ASM_INT({ return Module.eaglerOptions?.debugHarness === 'music-room'; }) != 0;
#ifdef TH_ENABLE_NETPLAY
    g_DemoDeterminismHarness = EM_ASM_INT({
        return Module.eaglerOptions?.debugHarness === 'demo-determinism' ? 1 : 0;
    }) != 0;
    if (g_DemoDeterminismHarness)
    {
        g_DemoDeterminismIndex = EM_ASM_INT({
            const index = Number(Module.eaglerOptions?.demoDeterminismIndex ?? 0);
            return Number.isInteger(index) && index >= 0 && index <= 2 ? index : 0;
        });
    }
#endif
#ifdef TH_DEV_TOOLS
    const i32 webStageVisual = EM_ASM_INT({
        const id = Module.eaglerOptions?.debugHarness;
        return id === 'netplay-stage1' || id === 'netplay-dual-stage1' || id === 'stage1-visual' ? 0 : id === 'stage4-visual' ? 3 : -1;
    });
    if (webStageVisual >= 0) g_StageVisualTestIndex = webStageVisual;
    g_EndingViewerSelection = EM_ASM_INT({
        const id = Module.eaglerOptions?.debugHarness;
        return id === 'ending-reimu-a' ? 0 :
               id === 'ending-reimu-b' ? 1 :
               id === 'ending-marisa-a' ? 2 :
               id === 'ending-marisa-b' ? 3 :
               id === 'ending-sakuya-a' ? 4 :
               id === 'ending-sakuya-b' ? 5 :
               id === 'ending-reimu-bad' ? 6 :
               id === 'ending-marisa-bad' ? 7 :
               id === 'ending-sakuya-bad' ? 8 : -1;
    });
    if (g_EndingViewerSelection >= 0)
        g_OpenEndingForVisualTest = true;
#endif
#ifdef TH_ENABLE_THPRAC
    g_OpenThpracMenuForVisualTest = EM_ASM_INT({ return Module.eaglerOptions?.debugHarness === 'thprac-menu'; }) != 0;
#endif
#endif

#if defined(TH_DEV_TOOLS) && defined(TH_ENABLE_THCRAP)
    if (g_ThcrapAsciiFormatSelfTest)
    {
        const bool passed = DebugLocalizedFormatSelfTest();
        SDL_Log("th07 thcrap legacy ASCII formatter self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThcrapEndingSelfTest)
    {
        const bool passed = DebugTranslatedLineSelfTest();
        SDL_Log("th07 thcrap ending direct-line self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThcrapLayoutSelfTest)
    {
        const bool passed = DebugLayoutSelfTest();
        SDL_Log("th07 thcrap persistent layout self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThcrapAsciiSelfTest)
    {
        const bool passed = Localization::DebugAsciiTableSelfTest();
        SDL_Log("th07 thcrap EAS1 loader self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThcrapStringSelfTest)
    {
        const bool passed = Localization::DebugStringTableSelfTest();
        SDL_Log("th07 thcrap EST1 loader self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThcrapTextImageSelfTest)
    {
        const bool passed = Localization::DebugBossImageRowContractSelfTest();
        SDL_Log("th07 thcrap boss textimage row contract: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
    if (g_ThcrapFontMetricsSelfTest)
    {
        const bool passed = DebugLocalizedFontMetricsSelfTest();
        SDL_Log("th07 thcrap localized SDL_ttf font metrics self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
#endif

#ifdef TH_DEV_TOOLS
    if (g_TouchStateSelfTest)
    {
        const bool passed = Touch::DebugStateSelfTest();
        SDL_Log("th07 touch finger-state self-test: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
#endif

#ifdef TH_ENABLE_THPRAC
    if (g_ThpracImGuiSelfTest)
        return ThpracImGui::DebugLifecycleSelfTest() ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    if (g_ThpracInputSelfTest)
        return ThpracImGui::DebugInputSamplingSelfTest() ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    if (g_ThpracReplaySelfTest)
    {
        const bool passed = PracticeRuntime::DebugReplayMetadataRoundTrip("thprac-replay-selftest.rpy");
        SDL_Log("th07 thprac replay metadata round-trip: %s", passed ? "PASS" : "FAIL");
        return passed ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
    }
#endif

    startedGame = true;
    return InitializeGame(appstate, argc, argv);
}

SDL_AppResult SDL_AppIterate(void *appstate)
{
    if (g_OpenMusicRoomForVisualTest && !g_MusicRoomVisualTestDispatched &&
        g_MainMenuForDebug && g_MainMenuForDebug->calcChain)
    {
        g_Supervisor.curState = 8;
        g_MusicRoomVisualTestDispatched = true;
#ifdef TH_DEV_TOOLS
        SDL_Log("th07 music room audit: dispatch requested");
#endif
    }
#ifdef TH_ENABLE_NETPLAY
    if (g_DemoDeterminismHarness && !g_GameManager.demo &&
        g_MainMenuForDebug && g_MainMenuForDebug->calcChain)
    {
        // Enter the stock title-demo path on its next update.  Keeping the
        // menu as the owner preserves the retail replay validation and setup.
        // Keep it armed until the menu consumes it so an intro-skip key-up
        // cannot reset the idle counter on the same logical tick.
        g_GameManager.demoIdx = (g_DemoDeterminismIndex + 2) % 3;
        g_MainMenuForDebug->demoFramesCount = 901;
        if (!g_DemoDeterminismHarnessDispatched)
        {
            g_DemoDeterminismHarnessDispatched = true;
            SDL_Log("th07 demo determinism: armed built-in demo %d", g_DemoDeterminismIndex);
        }
    }
#endif
#ifdef TH_DEV_TOOLS
    if (g_MenuStringVisualTestState >= 0 && !g_MenuStringVisualTestDispatched &&
        g_MainMenuForDebug && g_MainMenuForDebug->calcChain)
    {
        g_MainMenuForDebug->SetMenuState(static_cast<MenuState>(g_MenuStringVisualTestState));
        g_MenuStringVisualTestDispatched = true;
        SDL_Log("th07 strings_lookup menu audit: dispatch state=%d", g_MenuStringVisualTestState);
    }
    if (g_CharacterSelectVisualTestIndex >= 0 && !g_CharacterSelectVisualTestDispatched &&
        g_MainMenuForDebug && g_MainMenuForDebug->calcChain)
    {
        // Enter the real normal character-select state through MainMenu's own
        // transition helper. Only the requested starting character is seeded;
        // the production state machine still owns all VM activation/scripts.
        g_Supervisor.cfg.defaultDifficulty = 1;
        g_GameManager.difficulty = 1;
        g_GameManager.character = g_CharacterSelectVisualTestIndex;
        g_GameManager.practice = 0;
        g_MainMenuForDebug->SetMenuState(MENU_STATE_NORMAL_SELECT_CHARACTER);
        g_CharacterSelectVisualTestDispatched = true;
        SDL_Log("th07 character-select audit: dispatch character=%d",
                g_CharacterSelectVisualTestIndex);
    }
    if (g_OpenResultSpellsForVisualTest && !g_ResultSpellsVisualTestDispatched &&
        g_MainMenuForDebug && g_MainMenuForDebug->calcChain)
    {
        MainMenu *menu = g_MainMenuForDebug;
        g_Chain.Cut(menu->calcChain);
        g_Supervisor.curState = 9;
        g_Supervisor.wantedState = 9;
        if (OpenResultScreenFixture(3) != ZUN_SUCCESS)
            return SDL_APP_FAILURE;
        g_ResultSpellsVisualTestDispatched = true;
        SDL_Log("th07 dev: dispatched real Result spell-history visual test");
    }
    if ((g_OpenResultStatsForVisualTest || g_OpenResultStatsPhantasmForVisualTest) &&
        !g_ResultStatsVisualTestDispatched &&
        g_MainMenuForDebug && g_MainMenuForDebug->calcChain)
    {
        MainMenu *menu = g_MainMenuForDebug;
        g_Chain.Cut(menu->calcChain);
        g_Supervisor.curState = 9;
        g_Supervisor.wantedState = 9;
        if (OpenResultScreenFixture(g_OpenResultStatsPhantasmForVisualTest ? 5 : 4) != ZUN_SUCCESS)
            return SDL_APP_FAILURE;
        g_ResultStatsVisualTestDispatched = true;
        SDL_Log("th07 dev: dispatched real Result Stats visual test phantasm=%d",
                g_OpenResultStatsPhantasmForVisualTest ? 1 : 0);
    }
    if (g_OpenEndingForVisualTest && !g_EndingVisualTestDispatched &&
        g_MainMenuForDebug && g_MainMenuForDebug->calcChain && g_GameManager.globals)
    {
        // Developer viewer/audit only. Seed the production ending selector
        // fields; the Ending parser/ANM/background/text renderer remain real.
        const i32 selection = g_EndingViewerSelection >= 0 ? g_EndingViewerSelection : 0;
        const bool badEnding = selection >= 6;
        const i32 character = badEnding ? selection - 6 : selection / 2;
        const i32 shotType = badEnding ? 0 : selection % 2;
        const i32 shotTypeAndCharacter = character * 2 + shotType;
        g_GameManager.character = character;
        g_GameManager.shotType = shotType;
        g_GameManager.shotTypeAndCharacter = shotTypeAndCharacter;
        g_GameManager.difficulty = 1;
        g_GameManager.globals->numRetries = badEnding ? 1 : 0;
        g_GameManager.clrd[shotTypeAndCharacter].difficultyClearedWithRetries[1] = 99;
        g_GameManager.clrd[shotTypeAndCharacter].difficultyClearedWithoutRetries[1] = 99;
        MainMenu *menu = g_MainMenuForDebug;
        g_Chain.Cut(menu->calcChain);
        // Once the production Supervisor has registered an Ending from the
        // gameplay path, both state fields settle on 9 for the lifetime of
        // that Ending. Ending::DeletedCallback then changes only curState to
        // 6, producing the real wanted=9/cur=6 transition that registers the
        // post-ending ResultScreen. Keep that ownership pair here as well;
        // using the main-menu pair (1/1) leaves no consumer for curState=6
        // and strands the final ending frame under the FPS overlay.
        g_Supervisor.curState = 9;
        g_Supervisor.wantedState = 9;
        if (Ending::RegisterChain() != ZUN_SUCCESS)
            return SDL_APP_FAILURE;
        g_EndingVisualTestDispatched = true;
        SDL_Log("th07 dev: dispatched real Ending viewer selection=%d", selection);
    }
    if (g_StageVisualTestIndex >= 0 && !g_Stage1VisualTestDispatched &&
        g_MainMenuForDebug && g_MainMenuForDebug->calcChain)
    {
        // This keeps the production menu untouched while providing a repeatable
        // desktop-only path through the real GameManager/Stage initialization.
        g_Supervisor.cfg.defaultDifficulty = 1;
        g_GameManager.difficulty = 1;
        g_GameManager.character = CHAR_REIMU;
        g_GameManager.shotType = 0;
        g_GameManager.practice = 0;
        g_GameManager.demo = 0;
        g_GameManager.SetIsReplay(0);
#if defined(__EMSCRIPTEN__) && defined(TH_ENABLE_NETPLAY)
        if (EM_ASM_INT({ return Module.eaglerOptions?.debugHarness === 'netplay-dual-stage1'; }))
        {
            g_Rng.seed = g_Rng.seedBackup = 0x4a3d;
            g_Rng.generationCount = 0;
        }
#endif
        g_GameManager.currentStage = g_StageVisualTestIndex;
        g_GameManager.finished = 0;
        MainMenu *menu = g_MainMenuForDebug;
        g_Chain.Cut(menu->calcChain);
        g_Supervisor.curState = 2;
        g_Stage1VisualTestDispatched = true;
        SDL_Log("th07 dev: dispatched real Stage %d visual test", g_StageVisualTestIndex + 1);
    }
    if (g_Stage1VisualTestDispatched && !g_Stage1VisualTestPrepared &&
        g_Supervisor.curState == 2 && g_GameManager.notInMenu && g_GameManager.globals)
    {
        // Keep the real ECL timeline and collision code, but make a long visual
        // inspection run practical without changing ordinary gameplay.
        g_GameManager.SetLivesRemaining(99);
        g_DevSpeedMultiplier = 8.0f;
        g_Stage1VisualTestPrepared = true;
#ifdef __EMSCRIPTEN__
        EM_ASM({
            globalThis.__eaglerOrdinaryStageVisualPrepared = true;
            globalThis.__eaglerOrdinaryStageVisualStage = $0;
        }, g_StageVisualTestIndex + 1);
#endif
        SDL_Log("th07 dev: Stage %d visual test prepared (99 lives, 8x logic)",
                g_StageVisualTestIndex + 1);
    }
#endif
#ifdef TH_ENABLE_THPRAC
    if (g_OpenThpracMenuForVisualTest && !g_ThpracMenuVisualTestDispatched &&
        g_MainMenuForDebug && g_MainMenuForDebug->calcChain)
    {
        g_Supervisor.cfg.defaultDifficulty = 1;
        g_GameManager.difficulty = 1;
        g_GameManager.character = 0;
        g_GameManager.shotType = 0;
        g_GameManager.practice = 1;
        g_MainMenuForDebug->SetMenuState(MENU_STATE_SELECT_PRACTICE_STAGE);
        g_MainMenuForDebug->stateTimer = 0;
        g_ThpracMenuVisualTestDispatched = true;
    }
    if (g_AutoStartThpracVisualTest && g_ThpracMenuVisualTestDispatched &&
        ++g_ThpracVisualTestFrames == 30)
        PracticeRuntime::DebugAcceptPracticeMenu();
    if (g_AutoPauseThpracVisualTest && !g_ThpracPauseVisualTestDispatched &&
        PracticeRuntime::Active() && g_Supervisor.curState == 2 && g_ThpracVisualTestFrames > 180)
    {
        g_GameManager.isInPauseMenu = 1;
        g_ThpracPauseVisualTestDispatched = true;
    }
#endif
    return IterateGame(appstate);
}

void SDL_AppQuit(void *appstate, SDL_AppResult result)
{
    if (startedGame)
        QuitGame(appstate, result);
}
