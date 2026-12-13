#pragma once

#include <SDL3/SDL_video.h>
#include <algorithm>
#include <cstdlib>

namespace eagler::presentation {

#ifdef __ANDROID__
inline constexpr auto SdlGameWindowFlags=SDL_WINDOW_OPENGL|SDL_WINDOW_FULLSCREEN|SDL_WINDOW_HIGH_PIXEL_DENSITY;
#else
inline constexpr auto SdlGameWindowFlags=SDL_WINDOW_OPENGL;
#endif

// Only the final game image is filtered. Standalone launches keep the title's default.
inline bool NearestScalingEnabled(bool standalone = true)
{
    static const char mode = [] {
        const char* value = std::getenv("EAGLER_PIXEL_PERFECT");
        return value && value[0] && !value[1] ? value[0] : '\0';
    }();
    return mode == '1' || (mode != '0' && standalone);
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

} // namespace eagler::presentation
