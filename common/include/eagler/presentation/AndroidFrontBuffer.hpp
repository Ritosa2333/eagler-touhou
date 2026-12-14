#pragma once

#include <SDL3/SDL.h>
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <cstring>

namespace eagler::presentation {

// Run the transition on the thread owning the current surface. SDL owns the
// main swap and its lifecycle lock. The transparent layer owns its own EGL swap.
inline bool FrontBuffer(SDL_Window* window, EGLConfig config, bool enable) {
    const auto display=eglGetCurrentDisplay();
    const auto surface=eglGetCurrentSurface(EGL_DRAW);
    const auto context=eglGetCurrentContext();
    if(!display||!surface||!context)return false;
    if(enable) {
        const char* extensions=eglQueryString(display,EGL_EXTENSIONS);
        EGLint flags=0;
        if(!extensions||!std::strstr(extensions,"EGL_ANDROID_front_buffer_auto_refresh")||
           !std::strstr(extensions,"EGL_KHR_mutable_render_buffer")||
           !eglGetConfigAttrib(display,config,EGL_SURFACE_TYPE,&flags)||
           !(flags&EGL_MUTABLE_RENDER_BUFFER_BIT_KHR))return false;
    }
    auto swap=[&]{return window?SDL_GL_SwapWindow(window):bool(eglSwapBuffers(display,surface));};
    const EGLint mode=enable?EGL_SINGLE_BUFFER:EGL_BACK_BUFFER;
    EGLint actual=0,refresh=0;
    if(!eglSurfaceAttrib(display,surface,EGL_FRONT_BUFFER_AUTO_REFRESH_ANDROID,enable))return false;
    if(eglSurfaceAttrib(display,surface,EGL_RENDER_BUFFER,mode)&&swap()&&
       eglQueryContext(display,context,EGL_RENDER_BUFFER,&actual)&&actual==mode){
        if(!enable)return true;
        if(!eglQuerySurface(display,surface,EGL_FRONT_BUFFER_AUTO_REFRESH_ANDROID,&refresh)){
            eglGetError(); // Some drivers only support setting this attribute.
            return true;
        }
        if(refresh)return true;
    }
    if(enable){
        eglSurfaceAttrib(display,surface,EGL_FRONT_BUFFER_AUTO_REFRESH_ANDROID,EGL_FALSE);
        if(eglSurfaceAttrib(display,surface,EGL_RENDER_BUFFER,EGL_BACK_BUFFER))swap();
    }
    return false;
}

} // namespace eagler::presentation
