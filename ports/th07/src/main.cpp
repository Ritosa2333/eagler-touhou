#include <SDL3/SDL.h>
#include <cstdio>
#include <cstring>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

#define SDL_MAIN_USE_CALLBACKS
#include <SDL3/SDL_main.h>

// pull in gameerrorcontext::flush before anmmanager::releasesurfaces
#include "AnmManager.hpp"
#include "AsciiManager.hpp"
#include "Chain.hpp"
#include "Controller.hpp"
#include "EaglerOptions.hpp"
#include "Ending.hpp"
#include "FileSystem.hpp"
#include "GameErrorContext.hpp"
#include "GameManager.hpp"
#include "GameWindow.hpp"
#include "Localization.hpp"
#include "MainMenu.hpp"
#include "PracticeRuntime.hpp"
#include "ReplayExtension.hpp"
#include "ResultScreen.hpp"
#include "Rng.hpp"
#include "SoundPlayer.hpp"
#include "Supervisor.hpp"
#include "TextHelper.hpp"
#include "Touch.hpp"
#include "ZunResult.hpp"
#include "dxutil.hpp"
#ifdef TH_ENABLE_NETPLAY
#include "netplay/Th07LanStageProbe.hpp"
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

static i32 renderRes = RENDER_RESULT_KEEP_RUNNING;
static bool g_AudioSuspendedByFocus = false;
static bool g_ToggleFullscreenRequested = false;
#ifdef TH_ENABLE_NETPLAY
static bool g_NetplayLanProduction = false;
static bool g_NetplayDispatched = false;
static bool g_NetplayPrepared = false;
#ifdef __EMSCRIPTEN__
extern "C" EMSCRIPTEN_KEEPALIVE void eagler_room_return()
{
    g_GameWindow.webPresentation.ReturnToRoom();
    Netplay::Th07LanStageProbe::ReturnToRoom();
}
extern "C" EMSCRIPTEN_KEEPALIVE void eagler_room_begin_run()
{
    g_NetplayLanProduction = false;
    g_NetplayDispatched = g_NetplayPrepared = false;
    Netplay::Th07LanStageProbe::BeginRoomRun();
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
    if (g_SoundPlayer.engine != nullptr)
    {
        ma_engine_stop(g_SoundPlayer.engine);
    }
#endif
    if (g_Supervisor.midiOutput != nullptr)
    {
        g_Supervisor.midiOutput->SetPaused(true);
    }
    g_AudioSuspendedByFocus = true;
}

static void ResumeAudioForActiveWindow()
{
    if (!g_AudioSuspendedByFocus)
    {
        return;
    }
#ifdef __EMSCRIPTEN__
    g_SoundPlayer.SetWebAudioWindowActive(true);
#else
    if (g_SoundPlayer.engine != nullptr)
    {
        ma_engine_start(g_SoundPlayer.engine);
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

void AnmManager::TakeScreenshotIfRequested()
{
    if (this->screenshotTextureId >= 0)
    {
        Flush();

        TakeScreenshot(this->screenshotTextureId, this->screenshotSrcLeft, this->screenshotSrcTop,
                       this->screenshotSrcWidth, this->screenshotSrcHeight, this->screenshotDstLeft,
                       this->screenshotDstTop, this->screenshotDstWidth, this->screenshotDstHeight);
        this->screenshotTextureId = -1;
    }
}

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
    const auto roomResult = callbackRoom.Prepare("th07mp", EAGLER_NATIVE_TARGET, 5, 6);
    if (roomResult != SDL_APP_CONTINUE) return roomResult;
    g_NetplayLanProduction = true;
#else
    if (launch.generation || launch.launcherRoom || launch.roomJson) return SDL_APP_FAILURE;
#endif
    SDL_PathInfo archive{};
    if (!(SDL_GetPathInfo(launch.archive.c_str(), &archive) && archive.type == SDL_PATHTYPE_FILE && archive.size > 0) ||
        !SDL_CreateDirectory(launch.save.c_str()) ||
        !eagler::input::InitializeCallbackInput<ApplyLauncherVolume>())
    {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot prepare th07 launch: %s", SDL_GetError());
        return SDL_APP_FAILURE;
    }
    *appstate = &launch;
#endif
#ifdef __EMSCRIPTEN__
#ifdef TH_ENABLE_NETPLAY
    g_NetplayLanProduction = EM_ASM_INT({
        return Module.eaglerOptions?.netplayMode === 'lan' ? 1 : 0;
    }) != 0;
    if (g_NetplayLanProduction)
        std::printf("th07 netplay: LAN session requested\n");
#endif
#endif


    if (g_Supervisor.LoadConfig("th07.cfg") != ZUN_SUCCESS)
    {
        return SDL_APP_FAILURE;
    }

    GameWindow::ChecksumExecutable();
    g_GameWindow.frequency = eagler::presentation::FrameCounterFrequency();

start:
    if (GameWindow::CreateGameWindow())
    {
        return SDL_APP_FAILURE;
    }

    if (GameWindow::InitInterface())
    {
        return SDL_APP_FAILURE;
    }

    if (GameWindow::InitRendering())
    {
        return SDL_APP_FAILURE;
    }

#if defined(EAGLER_CALLBACK_HOST) && !defined(TH_ENABLE_NETPLAY)
    if (!eagler::presentation::callbackPresentation.Open()) return SDL_APP_FAILURE;
#endif
    g_SoundPlayer.InitializeSound();
    Controller::ResetKeyboard();
    g_AnmManager = new AnmManager();
    if (!g_Supervisor.cfg.windowed)
    {
        SDL_HideCursor();
    }
    renderRes = g_Supervisor.RegisterChain();
    if (renderRes != ZUN_SUCCESS)
    {
        return SDL_APP_FAILURE;
    }
    renderRes = RENDER_RESULT_KEEP_RUNNING;
#if defined(EAGLER_CALLBACK_HOST) && !defined(TH_ENABLE_NETPLAY)
    const auto startup = eagler::presentation::callbackPresentation.StartGame();
    if (startup != SDL_APP_CONTINUE) return startup;
#endif
    g_GameWindow.curFrame = -30;

    return SDL_APP_CONTINUE;
}

SDL_AppResult SDL_AppIterate(void *appstate)
{
#ifdef EAGLER_CALLBACK_HOST
    if (!eagler::touch::Healthy()) return SDL_APP_FAILURE;
#ifdef TH_ENABLE_NETPLAY
    const auto result = Netplay::Th07LanStageProbe::PumpRoom();
    if (result != SDL_APP_CONTINUE) return result;
#endif
#endif
#if defined(__EMSCRIPTEN__) && defined(TH_ENABLE_NETPLAY)
    if(!g_NetplayLanProduction&&EM_ASM_INT({return !Module.eaglerRoomPreview&&Module.eaglerOptions?.netplayMode==='lan'?1:0;})){
        g_NetplayLanProduction = true;
    }
#endif
#ifdef __EMSCRIPTEN__
    extern bool g_ReplayWorkspaceDriving;
    if (g_ReplayWorkspaceDriving) return SDL_APP_CONTINUE;
#endif
#ifdef TH_ENABLE_NETPLAY
    bool playerLaunchAllowed = true;
#ifdef __EMSCRIPTEN__
    playerLaunchAllowed = EM_ASM_INT({
        return !Module.eaglerRoomPreview ? 1 : 0;
    }) != 0;
#endif
    if (g_NetplayLanProduction && playerLaunchAllowed && !g_NetplayDispatched &&
        g_MainMenuForDebug && g_MainMenuForDebug->calcChain &&
        Netplay::Th07LanStageProbe::TransportReady())
    {
        i32 requestedDifficulty = 1;
#ifdef __EMSCRIPTEN__
        if (g_NetplayLanProduction)
        {
            requestedDifficulty = EM_ASM_INT({
                const difficulty = Number(Module.eaglerOptions?.netplayDifficulty ?? 1);
                return Number.isInteger(difficulty) && difficulty >= 0 && difficulty <= 5
                    ? difficulty : 1;
            });
        }
#elif defined(EAGLER_CALLBACK_HOST)
        requestedDifficulty = callbackRoom.launch->difficulty;
#endif
        g_Supervisor.cfg.defaultDifficulty = (u8)requestedDifficulty;
        g_GameManager.difficulty = requestedDifficulty;
#ifdef __EMSCRIPTEN__
        if (g_NetplayLanProduction)
        {
            EM_ASM({
                globalThis.__eaglerNetplayRequestedDifficulty = $0;
            }, requestedDifficulty);
        }
#endif
        g_GameManager.character = CHAR_REIMU;
        g_GameManager.shotType = 0;
        g_GameManager.practice = 0;
        g_GameManager.demo = 0;
        g_GameManager.SetIsReplay(0);
        if (g_NetplayLanProduction)
        {
#ifdef __EMSCRIPTEN__
            const int requestedSeed = EM_ASM_INT({
                const seed = Number(Module.eaglerOptions?.netplaySeed);
                return Number.isInteger(seed) && seed >= 0 && seed <= 65535 ? seed : 0x4a3d;
            });
#elif defined(EAGLER_CALLBACK_HOST)
            const int requestedSeed = callbackRoom.launch->seed;
#endif
#if defined(__EMSCRIPTEN__) || defined(EAGLER_CALLBACK_HOST)
            g_Rng.seed = (u16)requestedSeed;
            g_Rng.seedBackup = (u16)requestedSeed;
            g_Rng.generationCount = 0;
#endif
        }
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        if (g_NetplayLanProduction)
        {
            MultiplayerGameplay::SessionState gameplaySession;
            i32 requestedPlayerCount = 2;
#ifdef __EMSCRIPTEN__
            requestedPlayerCount = EM_ASM_INT({
                const count = Number(Module.eaglerOptions?.netplayPlayerCount ?? 2);
                return count === 3 ? 3 : 2;
            });
            const int localSlot = EM_ASM_INT({
                return Module.eaglerOptions?.netplayPlayer ?? 0;
            });
            gameplaySession.localPlayer =
                localSlot >= 0 && localSlot < requestedPlayerCount ? localSlot : 0;
#elif defined(EAGLER_CALLBACK_HOST)
            requestedPlayerCount = callbackRoom.launch->count;
            gameplaySession.localPlayer = callbackRoom.launch->seat;
#else
            gameplaySession.localPlayer = 0;
#endif
            gameplaySession.playerCount = (u8)requestedPlayerCount;
            gameplaySession.showStagePlayerNames = true;
#ifdef __EMSCRIPTEN__
    gameplaySession.challengeMode = EM_ASM_INT({ return Module.eaglerOptions?.netplayChallengeMode === true ? 1 : 0; }) != 0;
    gameplaySession.keepBulletsOnMiss = gameplaySession.challengeMode && EM_ASM_INT({ return Module.eaglerOptions?.netplayChallengeKeepBullets === true ? 1 : 0; });
#elif defined(EAGLER_CALLBACK_HOST)
            gameplaySession.challengeMode = callbackRoom.launch->challenge;
            gameplaySession.keepBulletsOnMiss = callbackRoom.launch->keepBullets;
#endif
            gameplaySession.stage4BossChain = EaglerOptions::NetplayStage4BossChain();
            for (i32 playerId = 0; playerId < requestedPlayerCount; ++playerId)
            {
                i32 character = playerId == 0 ? CHAR_REIMU :
                                playerId == 1 ? CHAR_MARISA : CHAR_SAKUYA;
                i32 shot = 0;
#ifdef __EMSCRIPTEN__
                if (g_NetplayLanProduction)
                {
                    character = EM_ASM_INT({
                        const entry = Module.eaglerOptions?.netplayLoadouts?.[$0];
                        const value = Number(entry?.character);
                        return Number.isInteger(value) && value >= 0 && value <= 2 ? value : $1;
                    }, playerId, character);
                    shot = EM_ASM_INT({
                        const entry = Module.eaglerOptions?.netplayLoadouts?.[$0];
                        const value = Number(entry?.shot);
                        return Number.isInteger(value) && value >= 0 && value <= 1 ? value : 0;
                    }, playerId);
                }
#elif defined(EAGLER_CALLBACK_HOST)
                character = callbackRoom.launch->loadouts[playerId] / 2;
                shot = callbackRoom.launch->loadouts[playerId] % 2;
#endif
                gameplaySession.players[playerId].active = true;
                gameplaySession.players[playerId].character = (u8)character;
                gameplaySession.players[playerId].shot = (u8)shot;
            }
            // TH07's original GameManager globals remain P1's compatibility
            // owner. Match them to the negotiated P1 loadout before
            // GameManager::RegisterChain consumes the values.
            g_GameManager.character = gameplaySession.players[0].character;
            g_GameManager.shotType = gameplaySession.players[0].shot;
            if (!MultiplayerGameplay::Configure(gameplaySession))
            {
                SDL_Log("th07 netplay: multiplayer gameplay session rejected");
                return SDL_APP_FAILURE;
            }
        }
#endif
        // MainMenu::StartSelectedGame uses 0 for the normal route, 6 for
        // Extra and 7 for Phantasm; GameManager increments that value while
        // registering the first stage. Preserve that original TH07 mapping.
        g_GameManager.currentStage = requestedDifficulty < DIFF_EXTRA
            ? 0 : requestedDifficulty + DIFF_HARD;
        g_GameManager.finished = 0;
        MainMenu *menu = g_MainMenuForDebug;
        g_Chain.Cut(menu->calcChain);
        g_Supervisor.curState = 2;
        g_NetplayDispatched = true;
        SDL_Log("th07 netplay: dispatched real LAN Stage 1 at 1x");
    }
    if (g_NetplayDispatched && !g_NetplayPrepared &&
        g_Supervisor.curState == 2 && g_GameManager.notInMenu && g_GameManager.globals)
    {
        g_NetplayPrepared = true;
#ifdef __EMSCRIPTEN__
        if (g_NetplayLanProduction)
        {
            EM_ASM({
                globalThis.__eaglerNetplayGameplayDifficulty = $0;
                globalThis.__eaglerNetplayGameplayStage = $1;
            }, g_GameManager.difficulty, g_GameManager.currentStage);
        }
#endif
        SDL_Log("th07 netplay: Stage 1 gameplay ready at canonical 60 Hz");
    }
#endif
    if (g_ToggleFullscreenRequested)
    {
        // Do not change native window styles from inside SDL_AppEvent. SDL can
        // otherwise apply a delayed geometry restore after the callback.
        g_ToggleFullscreenRequested = false;
        GameWindow::ToggleFullscreen();
    }
    renderRes = g_GameWindow.Render();
#if defined(EAGLER_CALLBACK_HOST) && !defined(TH_ENABLE_NETPLAY)
    if (!eagler::presentation::callbackPresentation.EndFrame()) return SDL_APP_FAILURE;
#endif
    if (renderRes != RENDER_RESULT_KEEP_RUNNING)
    {
        return SDL_APP_SUCCESS;
    }
    g_Supervisor.flags &= ~16;

    return SDL_APP_CONTINUE;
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
#ifdef TH_ENABLE_THPRAC
    ThpracImGui::ProcessEvent(*event);
#endif
    switch (event->type)
    {
    case SDL_EVENT_KEY_DOWN:
#ifdef TH_DEV_TOOLS
        if (event->key.scancode == SDL_SCANCODE_RETURN ||
            event->key.scancode == SDL_SCANCODE_KP_ENTER)
        {
            SDL_Log("th07 window input: keydown scancode=%d mod=0x%x repeat=%d",
                    static_cast<int>(event->key.scancode), static_cast<unsigned>(event->key.mod),
                    event->key.repeat ? 1 : 0);
        }
#endif
#if !defined(__ANDROID__) && !(defined(__APPLE__) && TARGET_OS_IPHONE) && !defined(__EMSCRIPTEN__)
        if (event->key.repeat == 0 &&
            (event->key.scancode == SDL_SCANCODE_RETURN ||
             event->key.scancode == SDL_SCANCODE_KP_ENTER) &&
            (event->key.mod & (SDL_KMOD_LALT | SDL_KMOD_RALT)) != 0)
        {
            g_ToggleFullscreenRequested = true;
            // TH07 polls SDL keyboard state directly, so consuming the event
            // alone would still expose Enter to the game on this frame.
            Controller::SetEnterSuppressed(true);
#ifdef TH_DEV_TOOLS
            SDL_Log("th07 window input: Alt+Enter toggle requested");
#endif
        }
#ifdef TH_DEV_TOOLS
        else
#endif
#endif
#if defined(TH_DEV_TOOLS) && !defined(TH_ENABLE_THPRAC)
        if (event->key.repeat == 0 && event->key.scancode == SDL_SCANCODE_F5)
        {
            g_DevSpeedMultiplier = g_DevSpeedMultiplier == 1.0f ? 4.0f :
                                   g_DevSpeedMultiplier == 4.0f ? 8.0f : 1.0f;
            SDL_Log("th07 dev: logic speed = %gx", g_DevSpeedMultiplier);
        }
#endif
        break;
    case SDL_EVENT_KEY_UP:
        if (event->key.scancode == SDL_SCANCODE_RETURN ||
            event->key.scancode == SDL_SCANCODE_KP_ENTER)
        {
            Controller::SetEnterSuppressed(false);
        }
        break;
    case SDL_EVENT_WINDOW_FOCUS_GAINED:
        ResumeAudioForActiveWindow();
        g_GameWindow.isAppActive = 1;
        GameWindow::RememberWindowedState();
        if (GameWindow::IsFullscreen())
        {
            SDL_HideCursor();
        }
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
        g_GameWindow.isAppActive = 0;
        SDL_ShowCursor();
        break;
    case SDL_EVENT_WILL_ENTER_FOREGROUND:
    case SDL_EVENT_DID_ENTER_FOREGROUND:
        ResumeAudioForActiveWindow();
        g_GameWindow.isAppActive = 1;
        break;
    case SDL_EVENT_GAMEPAD_ADDED:
        if (!g_Supervisor.controller)
        {
            g_Supervisor.controller = SDL_OpenGamepad(event->gdevice.which);
        }
        break;
    case SDL_EVENT_GAMEPAD_REMOVED:
        if (g_Supervisor.controller)
        {
            SDL_Joystick *joy = SDL_GetGamepadJoystick(g_Supervisor.controller);

            if (SDL_GetJoystickID(joy) == event->gdevice.which)
            {
                SDL_CloseGamepad(g_Supervisor.controller);
                g_Supervisor.controller = nullptr;
            }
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
    case SDL_EVENT_QUIT:
        return SDL_APP_SUCCESS;
    }

    return SDL_APP_CONTINUE;
}

void SDL_AppQuit(void *appstate, SDL_AppResult result)
{
#ifdef EAGLER_CALLBACK_HOST
    if (!appstate) return;
#ifdef TH_ENABLE_NETPLAY
    Netplay::Th07LanStageProbe::ReturnToRoom();
    callbackRoom.Finish();
#endif
    eagler::input::ShutdownCallbackInput();
#endif
    if (g_GameManager.plst.base.magic != 0)
    {
        ResultScreen::RegisterChain(2);
    }
    g_Chain.Release();
    while (g_SoundPlayer.ProcessQueues())
        ;
    g_SoundPlayer.Release();

    SAFE_DELETE(g_AnmManager);
    SAFE_DELETE(g_Supervisor.gfxDevice);
    if (g_GameWindow.window)
    {
        SDL_DestroyWindow(g_GameWindow.window);
        g_GameWindow.window = NULL;
    }
    SDL_ShowCursor();
    if (renderRes == RENDER_RESULT_EXIT_ERROR)
    {
        g_GameErrorContext.m_BufferEnd = g_GameErrorContext.m_Buffer;
        *g_GameErrorContext.m_BufferEnd = '\0';
        g_GameErrorContext.Log("再起動を要するオプションが変更されたので再起動します\n");
        // we normally should restart the application but thats not really possible in this
        // model
        // however, this is really only ever used when the application is restarting after enabling
        // vsync. afaik, it should be pretty safe to just not have the application restart after
        // enabling vsync since theres nothing before the checkvsync call that needs vsyncDisabled
        // to be there beforehand
    }
    FileSystem::WriteDataToFile("th07.cfg", &g_Supervisor.cfg, sizeof(GameConfiguration));
    g_GameErrorContext.Flush();
#ifdef __EMSCRIPTEN__
    EM_ASM({ globalThis.EaglerTouhouGameExited?.($0); }, static_cast<int>(result));
#endif
}
