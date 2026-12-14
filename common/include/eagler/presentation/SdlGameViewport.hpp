#pragma once

#include <SDL3/SDL_video.h>
#include <algorithm>
#include <cstdlib>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

namespace eagler::presentation {

#if defined(__EMSCRIPTEN__) && defined(EAGLER_NATIVE_TOUCH)
inline constexpr auto SdlGameWindowFlags=SDL_WINDOW_OPENGL|SDL_WINDOW_RESIZABLE|SDL_WINDOW_HIGH_PIXEL_DENSITY;
#elif defined(__ANDROID__)
inline constexpr auto SdlGameWindowFlags=SDL_WINDOW_OPENGL|SDL_WINDOW_FULLSCREEN|SDL_WINDOW_HIGH_PIXEL_DENSITY;
#else
inline constexpr auto SdlGameWindowFlags=SDL_WINDOW_OPENGL;
#endif

// Only the final game image is filtered. Standalone launches keep the title's default.
inline bool NearestScalingEnabled(bool standalone = true)
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return Module.eaglerPixelPerfect ?? $0; }, int(standalone)) != 0;
#else
    static const char mode = [] {
        const char* value = std::getenv("EAGLER_PIXEL_PERFECT");
        return value && value[0] && !value[1] ? value[0] : '\0';
    }();
    return mode == '1' || (mode != '0' && standalone);
#endif
}

struct NativeViewportTransform {float offsetX=0,scale=1,panX=0,panY=0;};
inline NativeViewportTransform nativeViewport;

// The GL destination and normalized touch coordinates use the same 4:3 fit.
struct GameViewport {
    int x=0,y=0,width=640,height=480,drawableWidth=640,drawableHeight=480;
    float TouchX(float value)const {return (value*drawableWidth-x)/width;}
    float TouchY(float value)const {return (value*drawableHeight-y)/height;}
};

inline GameViewport SdlGameViewport(int width,int height)
{
    if(width<=0||height<=0)return {};
    const int fittedWidth=std::max(1,std::min(width,height*4/3));
    const int fittedHeight=std::max(1,fittedWidth*3/4);
    const auto t=nativeViewport;
    return {int((width-fittedWidth)/2*t.scale+width*t.offsetX+t.panX),
        int((height-fittedHeight)/2*t.scale+t.panY),
        std::max(1,int(fittedWidth*t.scale)),std::max(1,int(fittedHeight*t.scale)),width,height};
}

inline GameViewport SdlGameViewport(SDL_Window* window)
{
    int width=0,height=0;
    if(!window||!SDL_GetWindowSizeInPixels(window,&width,&height))return {};
    return SdlGameViewport(width,height);
}

// Mouse events use logical window units. The original game UI uses 640x480.
inline bool GamePointer(SDL_Window* window,float& x,float& y)
{
    int width=0,height=0;
    if(!window||!SDL_GetWindowSize(window,&width,&height)||width<=0||height<=0)return false;
    const auto view=SdlGameViewport(window);
    x=view.TouchX(x/width)*640;
    y=view.TouchY(y/height)*480;
    return true;
}

} // namespace eagler::presentation
