#include <SDL3/SDL.h>
#include <cstring>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

#define SDL_MAIN_USE_CALLBACKS
#include <SDL3/SDL_main.h>

#include "AnmManager.hpp"
#include "Chain.hpp"
#include "Controller.hpp"
#include "Ending.hpp"
#include "FileSystem.hpp"
#include "GameErrorContext.hpp"
#include "GameWindow.hpp"
#include "GameManager.hpp"
#include "AsciiManager.hpp"
#include "BulletManager.hpp"
#include "Gui.hpp"
#include "ItemManager.hpp"
#include "Localization.hpp"
#include "MainMenu.hpp"
#include "Player.hpp"
#include "PracticeRuntime.hpp"
#include "ReplayExtension.hpp"
#include "ReplayManager.hpp"
#include "ResultScreen.hpp"
#include "Rng.hpp"
#include "SoundPlayer.hpp"
#include "Supervisor.hpp"
#include "TextHelper.hpp"
#include "Touch.hpp"
#include "ZunResult.hpp"
#include "i18n.hpp"

#ifdef TH_ENABLE_NETPLAY
#include "netplay/Th06LanStageProbe.hpp"
#ifdef EAGLER_CALLBACK_HOST
#include <eagler/netplay/SdlCallbackRoom.hpp>
using eagler::netplay::callbackRoom;
#endif
#endif
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#include "multiplayer/GameplaySession.hpp"
#endif

#ifdef TH_ENABLE_THPRAC
#include "ThpracImGui.hpp"
#endif

static RenderResult renderResult = RENDER_RESULT_KEEP_RUNNING;
static bool g_ToggleFullscreenRequested = false;
static bool g_AudioSuspendedByFocus = false;
#ifdef TH_ENABLE_NETPLAY
static bool g_NetplayLanProduction = false;
static bool g_NetplayProductionDispatched = false;
#ifdef __EMSCRIPTEN__
extern "C" EMSCRIPTEN_KEEPALIVE void eagler_room_return()
{
    g_GameWindow.webPresentation.ReturnToRoom();
    Netplay::Th06LanStageProbe::ReturnToRoom();
}
extern "C" EMSCRIPTEN_KEEPALIVE void eagler_room_begin_run()
{
    g_NetplayLanProduction = false;
    g_NetplayProductionDispatched = false;
    Netplay::Th06LanStageProbe::BeginRoomRun();
}
#endif
#endif

static void SuspendAudioForInactiveWindow()
{
    if (g_AudioSuspendedByFocus)
    {
        return;
    }
#ifdef __EMSCRIPTEN__
    g_SoundPlayer.SetWebAudioWindowActive(false);
#else
    if (g_SoundPlayer.audioDev != 0)
    {
        SDL_PauseAudioDevice(g_SoundPlayer.audioDev);
    }
#endif
    if (g_Supervisor.midiOutput != nullptr)
    {
        g_Supervisor.midiOutput->SetPaused(true);
    }
    g_AudioSuspendedByFocus = true;
}

#ifdef TH_ENABLE_NETPLAY
static ChainCallbackResult StartNetplayGame(MainMenu *menu)
{
    (void)menu;
    i32 requestedDifficulty = NORMAL;
    i32 requestedPlayerCount = 2;
    i32 localSlot = 0;
    i32 requestedSeed = 0x4a3d;
#ifdef __EMSCRIPTEN__
    requestedDifficulty = EM_ASM_INT({
        const value = Number(Module.eaglerOptions?.netplayDifficulty ?? 1);
        return Number.isInteger(value) && value >= 0 && value <= 4 ? value : 1;
    });
    requestedPlayerCount = EM_ASM_INT({
        const value = Number(Module.eaglerOptions?.netplayPlayerCount ?? 2);
        return value === 3 ? 3 : 2;
    });
    localSlot = EM_ASM_INT({
        const value = Number(Module.eaglerOptions?.netplayPlayer ?? 0);
        return Number.isInteger(value) ? value : 0;
    });
    requestedSeed = EM_ASM_INT({
        const value = Number(Module.eaglerOptions?.netplaySeed);
        return Number.isInteger(value) && value >= 0 && value <= 65535 ? value : 0x4a3d;
    });
#elif defined(EAGLER_CALLBACK_HOST)
    requestedDifficulty = callbackRoom.launch->difficulty;
    requestedPlayerCount = callbackRoom.launch->count;
    localSlot = callbackRoom.launch->seat;
    requestedSeed = callbackRoom.launch->seed;
#endif
    if (localSlot < 0 || localSlot >= requestedPlayerCount)
        localSlot = 0;

#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    MultiplayerGameplay::SessionState gameplaySession;
    gameplaySession.playerCount = static_cast<u8>(requestedPlayerCount);
    gameplaySession.localPlayer = static_cast<u8>(localSlot);
    gameplaySession.showStagePlayerNames = true;
#ifdef __EMSCRIPTEN__
    gameplaySession.challengeMode = EM_ASM_INT({ return Module.eaglerOptions?.netplayChallengeMode === true ? 1 : 0; }) != 0;
    gameplaySession.keepBulletsOnMiss = gameplaySession.challengeMode && EM_ASM_INT({ return Module.eaglerOptions?.netplayChallengeKeepBullets === true ? 1 : 0; });
#elif defined(EAGLER_CALLBACK_HOST)
    gameplaySession.challengeMode = callbackRoom.launch->challenge;
    gameplaySession.keepBulletsOnMiss = callbackRoom.launch->keepBullets;
#endif
    for (i32 playerId = 0; playerId < requestedPlayerCount; ++playerId)
    {
        i32 character = playerId == 0 ? CHARA_REIMU : CHARA_MARISA;
        i32 shot = SHOT_TYPE_A;
#ifdef __EMSCRIPTEN__
        character = EM_ASM_INT({
            const entry = Module.eaglerOptions?.netplayLoadouts?.[$0];
            const value = Number(entry?.character);
            return Number.isInteger(value) && value >= 0 && value <= 1 ? value : $1;
        }, playerId, character);
        shot = EM_ASM_INT({
            const entry = Module.eaglerOptions?.netplayLoadouts?.[$0];
            const value = Number(entry?.shot);
            return Number.isInteger(value) && value >= 0 && value <= 1 ? value : 0;
        }, playerId);
#elif defined(EAGLER_CALLBACK_HOST)
        character = callbackRoom.launch->loadouts[playerId] / 2;
        shot = callbackRoom.launch->loadouts[playerId] % 2;
#endif
        gameplaySession.players[playerId].active = true;
        gameplaySession.players[playerId].character = static_cast<u8>(character);
        gameplaySession.players[playerId].shot = static_cast<u8>(shot);
    }
    if (!MultiplayerGameplay::Configure(gameplaySession))
    {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,
                     "th06 netplay: multiplayer gameplay session rejected");
        return CHAIN_CALLBACK_RESULT_EXIT_GAME_ERROR;
    }
    // TH06's original globals remain the P1 compatibility owner for global
    // stage-script branches and save/replay layout.
    g_GameManager.character = gameplaySession.players[0].character;
    g_GameManager.shotType = gameplaySession.players[0].shot;
#else
    g_GameManager.character = CHARA_REIMU;
    g_GameManager.shotType = SHOT_TYPE_A;
#endif

    g_GameManager.difficulty = static_cast<Difficulty>(requestedDifficulty);
    g_Supervisor.cfg.defaultDifficulty = static_cast<u8>(requestedDifficulty);
    g_GameManager.currentStage = requestedDifficulty == EXTRA ? 6 : 0;
    // Room gameplay must not inherit simulation-affecting values from this
    // machine's persistent config. Two peers may have different Options
    // settings (especially phone vs desktop), so using cfg.lifeCount or
    // cfg.bombCount here would make the world diverge before frame zero.
    // TH06's vanilla defaults are the room contract; GameManager copies these
    // values into defaultConfig for later death/respawn handling.
    g_GameManager.livesRemaining = 2;
    g_GameManager.bombsRemaining = 3;
    if (requestedDifficulty == EXTRA)
    {
        // Exact vanilla TH06 Extra-start resource contract.
        g_GameManager.livesRemaining = 2;
        g_GameManager.bombsRemaining = 3;
    }
    g_GameManager.isInPracticeMode = 0;
    g_GameManager.isInReplay = 0;
    g_GameManager.demoMode = 0;
    g_GameManager.demoFrames = 0;

    g_Rng.Initialize(static_cast<u16>(requestedSeed));
#ifdef TH_ENABLE_NETPLAY
    Netplay::Th06LanStageProbe::SetGameplayStartSeed(static_cast<std::uint16_t>(requestedSeed));
#endif

    // Match MainMenu's real start boundary, but force canonical 1x logical
    // time rather than carrying the original refresh-rate compensation into
    // a deterministic room.
    g_Supervisor.framerateMultiplier = 1.0f;
    g_Supervisor.StopAudio();
    g_Supervisor.curState = SUPERVISOR_STATE_GAMEMANAGER;
    SDL_Log("th06 netplay: dispatched LAN game players=%d local=%d difficulty=%d seed=%d",
            requestedPlayerCount, localSlot, requestedDifficulty, requestedSeed);
    return CHAIN_CALLBACK_RESULT_CONTINUE_AND_REMOVE_JOB;
}
#endif

static void ResumeAudioForActiveWindow()
{
    if (!g_AudioSuspendedByFocus)
    {
        return;
    }
#ifdef __EMSCRIPTEN__
    g_SoundPlayer.SetWebAudioWindowActive(true);
#else
    if (g_SoundPlayer.audioDev != 0)
    {
        SDL_ResumeAudioDevice(g_SoundPlayer.audioDev);
    }
#endif
    if (g_Supervisor.midiOutput != nullptr)
    {
        g_Supervisor.midiOutput->SetPaused(false);
    }
    g_AudioSuspendedByFocus = false;
}

#ifdef __EMSCRIPTEN__
extern "C" EMSCRIPTEN_KEEPALIVE void TouhouWebSetAudioActive(i32 active)
{
    if (active)
        ResumeAudioForActiveWindow();
    else
        SuspendAudioForInactiveWindow();
}
#endif

#ifdef EAGLER_CALLBACK_HOST
#include <eagler/input/SdlCallbackInput.hpp>
#ifndef TH_ENABLE_NETPLAY
#include <eagler/presentation/SdlCallbackPresentation.hpp>
#endif

static void NativePointer(int type, int id, float x, float y)
{
    SDL_TouchFingerEvent event{};
    event.touchID = -1;
    event.fingerID = id;
    event.x = x;
    event.y = y;
    event.type = type == 0 ? SDL_EVENT_FINGER_DOWN : type == 1 ? SDL_EVENT_FINGER_MOTION : SDL_EVENT_FINGER_UP;
    if (type == 0) Touch::FingerDown(event);
    else if (type == 1) Touch::FingerMotion(event);
    else Touch::FingerUp(event);
}
#endif

SDL_AppResult SDL_AppInit(void **appstate, int argc, char **argv)
{
#ifdef EAGLER_CALLBACK_HOST
    auto &launch = eagler::io::callbackLaunch;
    if (!launch.Parse(argc, argv)) return SDL_APP_FAILURE;
#ifdef TH_ENABLE_NETPLAY
    const auto roomResult = callbackRoom.Prepare("th06mp", EAGLER_NATIVE_TARGET, 4, 4);
    if (roomResult != SDL_APP_CONTINUE) return roomResult;
    g_NetplayLanProduction = true;
#else
    if (launch.generation || launch.launcherRoom || launch.roomJson) return SDL_APP_FAILURE;
#endif
    if (!(FileSystem::PrepareArchives()) ||
        !SDL_CreateDirectory(launch.save.c_str()) ||
        !eagler::input::InitializeCallbackInput<ApplyLauncherVolume>())
    {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot prepare th06 launch: %s", SDL_GetError());
        return SDL_APP_FAILURE;
    }
    *appstate = &launch;
#endif
    (void)appstate;
#ifdef __EMSCRIPTEN__
#ifdef TH_ENABLE_NETPLAY
    g_NetplayLanProduction = EM_ASM_INT({
        return Module.eaglerOptions?.netplayMode === 'lan' ? 1 : 0;
    }) != 0;
    if (g_NetplayLanProduction)
        SDL_Log("th06 netplay: LAN session requested");
#endif
#endif


    if (g_Supervisor.LoadConfig(TH_CONFIG_FILE) != ZUN_SUCCESS)
    {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "th06: configuration initialization failed");
        return SDL_APP_FAILURE;
    }

    GameWindow::CreateGameWindow();
    if (!g_GameWindow.window || !g_GfxBackend)
    {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "th06: window/GLES initialization failed: %s", SDL_GetError());
        return SDL_APP_FAILURE;
    }

    g_AnmManager = new AnmManager();
    // Resource initialization can render temporary glyph/ANM data. Establish
    // the streaming VBO for that work before any DrawPrimitiveUP call.
    g_GfxBackend->BeginFrame();
    if (GameWindow::InitD3dRendering() != ZUN_SUCCESS)
    {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "th06: renderer resource initialization failed");
        return SDL_APP_FAILURE;
    }
    g_GfxBackend->EndFrame();

#if defined(EAGLER_CALLBACK_HOST) && !defined(TH_ENABLE_NETPLAY)
    if (!eagler::presentation::callbackPresentation.Open()) return SDL_APP_FAILURE;
#endif
    g_SoundPlayer.InitializeDSound();
    Controller::GetJoystickCaps();
    Controller::ResetKeyboard();
    if (Supervisor::RegisterChain() != ZUN_SUCCESS)
    {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "th06: supervisor chain initialization failed");
        return SDL_APP_FAILURE;
    }
    if (!g_Supervisor.cfg.windowed)
    {
        SDL_HideCursor();
    }
#if defined(EAGLER_CALLBACK_HOST) && !defined(TH_ENABLE_NETPLAY)
    const auto startup = eagler::presentation::callbackPresentation.StartGame();
    if (startup != SDL_APP_CONTINUE) return startup;
#endif
    g_GameWindow.curFrame = 0;
    g_GameWindow.isAppActive = 1;
    g_GameWindow.lastActiveAppValue = 1;
    return SDL_APP_CONTINUE;
}

SDL_AppResult SDL_AppIterate(void *appstate)
{
#ifdef EAGLER_CALLBACK_HOST
    if (!eagler::touch::Healthy()) return SDL_APP_FAILURE;
#ifdef TH_ENABLE_NETPLAY
    const auto result = Netplay::Th06LanStageProbe::PumpRoom();
    if (result != SDL_APP_CONTINUE) return result;
#endif
#endif
#ifdef __EMSCRIPTEN__
    extern bool g_ReplayWorkspaceDriving;
    if (g_ReplayWorkspaceDriving) return SDL_APP_CONTINUE;
#endif
    (void)appstate;
#ifdef TH_ENABLE_NETPLAY
#ifdef __EMSCRIPTEN__
    if(!g_NetplayLanProduction&&EM_ASM_INT({return !Module.eaglerRoomPreview&&Module.eaglerOptions?.netplayMode==='lan'?1:0;}))
        g_NetplayLanProduction=true;
#endif
    bool playerLaunchAllowed = true;
#ifdef __EMSCRIPTEN__
    playerLaunchAllowed = EM_ASM_INT({
        return !Module.eaglerRoomPreview && !Module.eaglerOptions?.netplaySpectator ? 1 : 0;
    }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    playerLaunchAllowed = !callbackRoom.launch->spectator;
#endif
    if (g_NetplayLanProduction && playerLaunchAllowed && !g_NetplayProductionDispatched &&
        g_MainMenu.chainCalc != nullptr &&
        Netplay::Th06LanStageProbe::TransportReady())
    {
        // Transport setup began from GameWindow's title-screen calc ticks.
        // Once the route is open, replace exactly one MainMenu calc callback;
        // the callback then enters the same GameManager boundary as vanilla.
        g_MainMenu.chainCalc->callback =
            reinterpret_cast<ChainCallback>(StartNetplayGame);
        g_NetplayProductionDispatched = true;
    }
#endif
    if (g_ToggleFullscreenRequested)
    {
        // Toggling inside SDL_AppEvent re-enters SDL's message handling and
        // the window can be reset to its windowed geometry shortly afterwards;
        // perform it here, from the regular frame loop instead.
        g_ToggleFullscreenRequested = false;
        GameWindow::ToggleFullscreen();
    }
    renderResult = g_GameWindow.Render();
#if defined(EAGLER_CALLBACK_HOST) && !defined(TH_ENABLE_NETPLAY)
    if (!eagler::presentation::callbackPresentation.EndFrame()) return SDL_APP_FAILURE;
#endif
    if (renderResult == RENDER_RESULT_KEEP_RUNNING)
    {
        return SDL_APP_CONTINUE;
    }
    SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,
                 "th06: render loop exited (%d), supervisor wanted=%d current=%d\n%s",
                 static_cast<int>(renderResult), g_Supervisor.wantedState,
                 g_Supervisor.curState, g_GameErrorContext.m_Buffer);
    return renderResult == RENDER_RESULT_EXIT_SUCCESS ? SDL_APP_SUCCESS : SDL_APP_FAILURE;
}

SDL_AppResult SDL_AppEvent(void *appstate, SDL_Event *event)
{
#ifdef EAGLER_CALLBACK_HOST
    if (!eagler::touch::Healthy()) return SDL_APP_FAILURE;
#ifdef TH_ENABLE_NETPLAY
    if (eagler::overlay::HandleRoomChatEvent(*event)) return SDL_APP_CONTINUE;
#else
    if (eagler::presentation::callbackPresentation.CloseRequested(*event)) return SDL_APP_SUCCESS;
#endif
    if (eagler::input::CallbackEvent(*event, NativePointer))
    {
        if (eagler::touch::CapturesInput()) Touch::CancelTouches();
        return SDL_APP_CONTINUE;
    }
#endif
    (void)appstate;
#ifdef TH_ENABLE_THPRAC
    ThpracImGui::ProcessEvent(*event);
#endif
    switch (event->type)
    {
    case SDL_EVENT_WINDOW_FOCUS_GAINED:
    case SDL_EVENT_WILL_ENTER_FOREGROUND:
    case SDL_EVENT_DID_ENTER_FOREGROUND:
        ResumeAudioForActiveWindow();
        g_GameWindow.lastActiveAppValue = 1;
        g_GameWindow.ResetTiming();
        g_GameWindow.isAppActive = 1;
        break;
    case SDL_EVENT_WINDOW_FOCUS_LOST:
#ifdef __EMSCRIPTEN__
        // Canvas/iframe focus on Web, especially iOS WebKit, is not an app
        // lifecycle signal. A touch ending can transiently drop DOM focus while
        // the page remains visible; treating that as background freezes Render()
        // until another finger is held down. Real backgrounding is handled by
        // the SDL background events and the shell visibility/pagehide owner.
        Touch::CancelTouches();
        break;
#endif
    case SDL_EVENT_WILL_ENTER_BACKGROUND:
    case SDL_EVENT_DID_ENTER_BACKGROUND:
        Touch::CancelTouches();
        SuspendAudioForInactiveWindow();
        g_GameWindow.lastActiveAppValue = 0;
        g_GameWindow.isAppActive = 0;
        SDL_ShowCursor();
        break;
    case SDL_EVENT_QUIT:
        return SDL_APP_SUCCESS;
    case SDL_EVENT_KEY_DOWN:
        // Toggle windowed <-> borderless fullscreen with Alt+Enter. Deferred to
        // SDL_AppIterate: see g_ToggleFullscreenRequested above.
        if (event->key.repeat == 0 &&
            (event->key.scancode == SDL_SCANCODE_RETURN || event->key.scancode == SDL_SCANCODE_KP_ENTER) &&
            (event->key.mod & (SDL_KMOD_LALT | SDL_KMOD_RALT)) != 0)
        {
            g_ToggleFullscreenRequested = true;
            // Don't let the Enter used for the toggle trigger in-game actions.
            Controller::SetEnterSuppressed(true);
        }
#if defined(TH_DEV_TOOLS) && !defined(TH_ENABLE_THPRAC)
        else if (event->key.repeat == 0 && event->key.scancode == SDL_SCANCODE_F5)
        {
            // Developer fast-forward: cycle 1x -> 4x -> 8x -> 1x.
            g_DevSpeedMultiplier = (g_DevSpeedMultiplier == 1.0f) ? 4.0f
                                  : (g_DevSpeedMultiplier == 4.0f) ? 8.0f
                                                                   : 1.0f;
            SDL_Log("th06 dev: logic speed = %gx", g_DevSpeedMultiplier);
        }
#endif
        break;
    case SDL_EVENT_KEY_UP:
        if (event->key.scancode == SDL_SCANCODE_RETURN || event->key.scancode == SDL_SCANCODE_KP_ENTER)
        {
            Controller::SetEnterSuppressed(false);
        }
        break;
    case SDL_EVENT_GAMEPAD_ADDED:
        if (g_Supervisor.gameController == NULL)
        {
            g_Supervisor.gameController = SDL_OpenGamepad(event->gdevice.which);
        }
        break;
    case SDL_EVENT_GAMEPAD_REMOVED:
        if (g_Supervisor.gameController != NULL &&
            SDL_GetGamepadID(g_Supervisor.gameController) == event->gdevice.which)
        {
            SDL_CloseGamepad(g_Supervisor.gameController);
            g_Supervisor.gameController = NULL;
        }
        break;
    case SDL_EVENT_FINGER_DOWN:
        Touch::FingerDown(event->tfinger);
        break;
    case SDL_EVENT_FINGER_CANCELED:
    case SDL_EVENT_FINGER_UP:
        Touch::FingerUp(event->tfinger);
        break;
    case SDL_EVENT_FINGER_MOTION:
        Touch::FingerMotion(event->tfinger);
        break;
    default:
        break;
    }
    return SDL_APP_CONTINUE;
}

void SDL_AppQuit(void *appstate, SDL_AppResult result)
{
#ifdef EAGLER_CALLBACK_HOST
    if (!appstate) return;
#ifdef TH_ENABLE_NETPLAY
    Netplay::Th06LanStageProbe::ReturnToRoom();
    callbackRoom.Finish();
#endif
    eagler::input::ShutdownCallbackInput();
#endif
    (void)appstate;
    (void)result;

    g_Chain.Release();
    g_SoundPlayer.Release();
    delete g_AnmManager;
    g_AnmManager = nullptr;
#ifdef TH_ENABLE_THPRAC
    ThpracImGui::Shutdown();
#endif
    delete g_GfxBackend;
    g_GfxBackend = nullptr;

    if (g_GameWindow.window)
    {
        SDL_DestroyWindow(g_GameWindow.window);
        g_GameWindow.window = nullptr;
    }

    FileSystem::WriteDataToFile(TH_CONFIG_FILE, &g_Supervisor.cfg, sizeof(g_Supervisor.cfg));
    SDL_ShowCursor();
    g_GameErrorContext.Flush();
#ifdef __EMSCRIPTEN__
    EM_ASM({ globalThis.EaglerTouhouGameExited?.($0); }, static_cast<int>(result));
#endif
}
