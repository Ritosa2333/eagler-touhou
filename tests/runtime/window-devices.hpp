#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#ifdef TEST_WEB
#define __EMSCRIPTEN__
#include <eagler/presentation/WebCallbackPresentation.hpp>
#endif
#undef _WIN32
#undef WIN32
#include <eagler/presentation/FrameDeadline.hpp>
#include <eagler/presentation/Extrapolation.hpp>

using i32 = int;
using u32 = unsigned;
using u64 = std::uint64_t;
using f64 = double;
enum RenderResult { RENDER_RESULT_KEEP_RUNNING, RENDER_RESULT_EXIT_ERROR, RENDER_RESULT_EXIT_SUCCESS };
enum ZunResult { ZUN_SUCCESS };
enum { CHAIN_CALLBACK_RESULT_CONTINUE = 1, GAME_WINDOW_WIDTH = 640, GAME_WINDOW_HEIGHT = 480,
       CLEAR_COLOR_BUFFER = 1, CLEAR_DEPTH_BUFFER = 2, PROJECTION_MODE_PERSPECTIVE = 1 };

constexpr u64 frequency = 237600000;
u64 now, delay, g_LastPerfCounter;
unsigned g_FrameCount, g_WebStartupPhase, g_WebStartupImageShownAt;
bool g_SuppressAnmAdvance, g_PresentationVsyncEnabled;
namespace eagler::io {
struct { bool noVsync, limit60; } callbackLaunch;
}
float g_RenderAlpha;
struct {
    unsigned steps, draws, swaps, audio, interpolated, sounds, roomTicks;
} count;
unsigned firstFrames, firstSwap;
std::vector<int> intervals;

namespace eagler::presentation {
u64 FrameCounter() { return now; }
u64 FrameCounterFrequency() { return frequency; }
}
#define EM_ASM_INT(...) eagler::io::callbackLaunch.limit60
namespace PracticeRuntime { double SimulationInterval() { return 1. / 60; } }

using Uint64 = u64;
struct SDL_Window {};
using SDL_DisplayID = unsigned;
struct SDL_DisplayMode { float refresh_rate; } screen;
SDL_DisplayID SDL_GetDisplayForWindow(SDL_Window*) { return 1; }
const SDL_DisplayMode* SDL_GetCurrentDisplayMode(SDL_DisplayID) { return &screen; }
void SDL_DelayPrecise(u64 ns) { delay = ns; }
void SDL_Delay(int) {}
void SDL_WaitEventTimeout(void*, int) {}
double emscripten_get_now() { return now * 1000. / frequency; }
u64 SDL_GetTicks() { return now * 1000 / frequency; }
u64 SDL_GetTicksNS() { return now * 1000000 / (frequency / 1000); }
bool SDL_GL_SetSwapInterval(int interval) { intervals.push_back(interval); return interval >= 0; }
void SDL_GL_GetSwapInterval(int* interval) { *interval = intervals.back(); }
const char* SDL_GetError() { return ""; }
#define SDL_LogError(...) std::abort()
void report(const char* script) {
    if (std::strstr(script, "EaglerTouhouFirstFrame")) {
        ++firstFrames;
        firstSwap = count.swaps;
    }
}

struct Point { float x, y; Point Lerp(Point, float) { return {}; } };
struct ZunViewport { float x, y, width, height, minZ, maxZ; void Set() {} };
struct Graphics {
    void BeginFrame() {}
    void EndFrame() {}
    void Clear(int) {}
    void SetClearColor(float, float, float, float) {}
    void SetViewport(ZunViewport) {}
    void BindTexture(int) {}
    bool acceptSwap = true;
    void SwapBuffers();
} graphics, *g_GfxBackend = &graphics;
namespace utils { void DebugPrint(const char*, ...) {} }
struct Supervisor {
    float framerateMultiplier, effectiveFramerateMultiplier;
    int wantedState, curState, fogEnabled, startupTimeBeforeMenuMusic;
    ZunViewport viewport;
    Graphics* gfxDevice = &graphics;
    void DisableFog() {}
    bool RedrawWholeFrame() { return false; }
    static void DebugPrint(const char*, ...) {}
    static int DrawStartupLogo();
} g_Supervisor;
ZunResult FinishWebStartup(Supervisor*) { return ZUN_SUCCESS; }
void DrawStartupBranding() {}
struct { struct { unsigned color; } skyFog; } g_Stage;
struct {
    bool replay, isInReplay, isInGameMenu, isInRetryMenu, isInPauseMenu;
    Point arcadeRegionSize, arcadeRegionTopLeftPos;
} g_GameManager;
struct {
    void ProcessQueues() {}
    void PlaySounds() { ++count.sounds; }
    void PumpNativeAudio() { ++count.audio; }
    bool PumpWebAudio() { ++count.audio; return true; }
} g_SoundPlayer;
struct Animator {
    Point offset, prevShakeOffset, shakeOffset;
    int flushesThisFrame;
    void SetProjectionMode(int) {}
    void ClearVertexBuffer() {}
    void ResetVertexBuffer() {}
    void SetCurrentTexture(int) {}
    void SetCurrentSprite(void*) {}
    void FlushVertexBuffer() {}
    void Flush() {}
    void CopySurfaceToBackBuffer(int, int, int, int, int) {}
    void ReleaseSurface(int) {}
} animator, *g_AnmManager = &animator;
struct {
    int RunCalcChain() { ++count.steps; return 1; }
    void RunDrawChain() { ++count.draws; count.interpolated += g_RenderAlpha != 1.f; }
} g_Chain;
struct { bool enabled; u64 calcNs, drawNs, maxDrawNs, callbacks, updates, draws; } g_NativePerfTelemetry;
void ReportNativePerfTelemetry(u64) {}
struct GameWindow {
#ifdef TEST_WEB
    eagler::presentation::WebCallbackPresentation webPresentation;
#endif
    bool isAppActive = true;
    int lastActiveAppValue = 1;
    SDL_Window* window = nullptr;
    double accumulator = 0;
    u64 frequency = ::frequency, lastPerformanceCounter = 0;
    void Present() { graphics.SwapBuffers(); }
    static void RememberWindowedState() {}
    RenderResult Render();
} g_GameWindow;

void Graphics::SwapBuffers() {
#ifdef TEST_WEB
    g_GameWindow.webPresentation.Submitted(acceptSwap);
#endif
    if (acceptSwap) ++count.swaps;
}

#ifdef TH_ENABLE_NETPLAY
#include <eagler/netplay/FrameBudget.hpp>
namespace Netplay {
namespace Room {
bool stalled, spectator;
unsigned attempts;
bool Requested() { return true; }
bool SpectatorViewing() { return spectator; }
double SimulationIntervalScale() { return 1.; }
bool LastTickAdvanced() { return !stalled; }
int RunCalcChain() {
    ++attempts;
    return stalled ? CHAIN_CALLBACK_RESULT_CONTINUE : g_Chain.RunCalcChain();
}
}
namespace Th06LanStageProbe = Room;
namespace Th07LanStageProbe = Room;
namespace Th07DeterminismProbe {
void BeforeSimulationTick() {}
void AfterSimulationTick(int) {}
}
namespace Th07RollbackProbe { int RunCalcChain() { return g_Chain.RunCalcChain(); } }
}
namespace Controller {
void FinishRoomTick(bool advanced) {
    if (advanced == Netplay::Room::stalled || ++count.roomTicks != Netplay::Room::attempts) std::exit(1);
}
}
#endif
