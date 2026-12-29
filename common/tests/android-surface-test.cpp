#include <eagler/presentation/AndroidSurface.hpp>

#include <cassert>

using namespace eagler::presentation;
using namespace eagler::presentation::android_surface;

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
}
