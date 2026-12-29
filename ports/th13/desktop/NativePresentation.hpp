#pragma once

#include <eagler/input/NativeTouch.hpp>
#include <eagler/presentation/SdlGameViewport.hpp>
#ifdef TH13_NATIVE_ROOM
#include <eagler/overlay/RoomChat.hpp>
#endif

namespace th13::sdl {

inline void present_native(SDL_Window* window, int width, int height, bool flipped) {
    const auto view = eagler::presentation::SdlGameViewport(window);
    const int top = view.drawableHeight - view.y, bottom = top - view.height;
    glColorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
    glClearColor(0, 0, 0, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    glBlitFramebuffer(0, 0, width, height, view.x, flipped ? bottom : top, view.x + view.width, flipped ? top : bottom,
                      GL_COLOR_BUFFER_BIT, eagler::presentation::NearestScalingEnabled() ? GL_NEAREST : GL_LINEAR);
    eagler::touch::Render(window);
#ifdef TH13_NATIVE_ROOM
    eagler::overlay::DrawRoomHud(window, view.x, view.y, view.width, view.height);
#endif
}

}
