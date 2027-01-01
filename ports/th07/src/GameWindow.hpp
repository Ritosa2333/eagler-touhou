#pragma once
#ifdef __EMSCRIPTEN__
#include <eagler/presentation/WebCallbackPresentation.hpp>
#endif

#include <eagler/presentation/SdlFrameClock.hpp>
#include <SDL3/SDL_video.h>

#include "ZunResult.hpp"
#include "inttypes.hpp"

extern u64 g_LastPerfCounter;

enum RenderResult
{
    RENDER_RESULT_EXIT_SUCCESS_2 = -1,
    RENDER_RESULT_KEEP_RUNNING = 0,
    RENDER_RESULT_EXIT_SUCCESS = 1,
    RENDER_RESULT_EXIT_ERROR = 2
};

struct GameWindow
{
    static i32 ChecksumExecutable();
    static ZunResult CreateGameWindow();
    static ZunResult InitInterface();
    static ZunResult InitRendering();
    static void Present();
    static void RememberWindowedState();
    static void ToggleFullscreen();
    static bool IsFullscreen();
    RenderResult Render();
    static void ResetRenderState();

    void ResetAccumulator()
    {
        this->accumulator = 0.0;
        g_LastPerfCounter = eagler::presentation::FrameCounter();
    }

    SDL_Window *window;
    i32 isAppActive;
    i8 curFrame;
    // pad 3
    i64 frequency;
    f64 accumulator = 0.0;
    bool usesRelativePath;
#ifdef __EMSCRIPTEN__
    eagler::presentation::WebCallbackPresentation webPresentation;
#endif
};

extern GameWindow g_GameWindow;

extern f32 g_RenderAlpha;
extern bool g_SuppressAnmAdvance;
#ifdef TH_DEV_TOOLS
extern f32 g_DevSpeedMultiplier;
#endif
