#pragma once

#include <SDL3/SDL_video.h>
#include <GLES3/gl3.h>
#include <GLES2/gl2ext.h>

namespace eagler::presentation {

inline bool UseZeroToOneClipDepth()
{
    if (!SDL_GL_ExtensionSupported("GL_EXT_clip_control")) return false;

    const auto clip = reinterpret_cast<PFNGLCLIPCONTROLEXTPROC>(SDL_GL_GetProcAddress("glClipControlEXT"));
    if (!clip) return false;

    clip(GL_LOWER_LEFT_EXT, GL_ZERO_TO_ONE_EXT);
    return true;
}

} // namespace eagler::presentation
