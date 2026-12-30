#include <eagler/presentation/AndroidSurface.hpp>
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#include <SDL3/SDL_init.h>

#include <cassert>

using namespace eagler::presentation;
using namespace eagler::presentation::android_surface;

static void Push(SDL_EventType type)
{
    SDL_Event event{};
    event.type = type;
    assert(SDL_PushEvent(&event));
}

static void CheckLifecycle(SDL_EventType failure)
{
    SDL_FlushEvents(SDL_EVENT_FIRST, SDL_EVENT_LAST);
    assert(!CanSubmitAndroidFrame(false));
    assert(CanSubmitAndroidFrame(true));
    SdlAndroidLifecycle lifecycle;
    assert(lifecycle.Start());
    unsigned transitions = 0;
    const auto apply = [&](bool paused) {
        assert(paused == lifecycle.IsPaused());
        ++transitions;
    };

    Push(SDL_EVENT_WILL_ENTER_BACKGROUND);
    assert(lifecycle.Pump(apply));
    assert(lifecycle.IsPaused());
    assert(lifecycle.Pump(apply));
    assert(transitions == 1);
    Push(SDL_EVENT_DID_ENTER_FOREGROUND);
    assert(lifecycle.Pump(apply));
    assert(!lifecycle.IsPaused());
    assert(transitions == 2);
    assert(CanSubmitAndroidFrame(true));

    // A foreground event already in the queue must not restart a broken device.
    Push(SDL_EVENT_WILL_ENTER_BACKGROUND);
    Push(failure);
    Push(SDL_EVENT_DID_ENTER_FOREGROUND);
    assert(!CanSubmitAndroidFrame(true));
    assert(SDL_HasEvent(failure));
    assert(!lifecycle.Pump(apply));
    assert(!lifecycle.Pump(apply));
    assert(transitions == 2);
}

int main()
{
    assert(IsAndroidSurfaceLoss("eglSwapBuffers failed, reporting an error of EGL_BAD_SURFACE)"));
    assert(!IsAndroidSurfaceLoss("eglSwapBuffers failed, reporting an error of EGL_CONTEXT_LOST)"));
    assert(!IsAndroidSurfaceLoss("eglCreateWindowSurface failed, reporting an error of EGL_BAD_SURFACE)"));
    assert(!IsAndroidSurfaceLoss("other failure"));

    // Even the matching EGL error without an active, restored window stays fatal.
    for (const char* error : {"graphics failure", "eglSwapBuffers failed (EGL_BAD_SURFACE)"}) {
        SDL_SetError("%s", error);
        assert(!RecoverAndroidSurface());
        assert(std::string_view(SDL_GetError()) == error);
    }

    AndroidSurfaceTransition transition;
    transition.Record(SDL_EVENT_DID_ENTER_FOREGROUND);
    assert(!transition.Recovered());
    transition.Record(SDL_EVENT_WILL_ENTER_BACKGROUND);
    assert(!transition.Recovered());
    transition.Record(SDL_EVENT_DID_ENTER_FOREGROUND);
    assert(transition.Recovered());
    transition.Record(SDL_EVENT_WILL_ENTER_BACKGROUND);
    assert(!transition.Recovered());

    for (auto error : {SDL_EVENT_RENDER_DEVICE_RESET, SDL_EVENT_RENDER_DEVICE_LOST, SDL_EVENT_QUIT}) {
        AndroidSurfaceTransition lost;
        lost.Record(SDL_EVENT_WILL_ENTER_BACKGROUND);
        lost.Record(error);
        lost.Record(SDL_EVENT_DID_ENTER_FOREGROUND);
        assert(!lost.Recovered());
    }

    assert(SDL_Init(SDL_INIT_EVENTS));
    CheckLifecycle(SDL_EVENT_RENDER_DEVICE_RESET);
    CheckLifecycle(SDL_EVENT_RENDER_DEVICE_LOST);
    SDL_Quit();
}
