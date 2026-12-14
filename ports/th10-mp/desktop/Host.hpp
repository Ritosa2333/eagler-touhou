#pragma once

#include <string>

union SDL_Event;
struct SDL_Window;

namespace th10::desktop {
void handle_event(const SDL_Event& event);
void frame_finished(int result,double milliseconds);
bool chinese_saves();
bool limit_presentation();
std::string replay_source(const std::string& name);
#ifdef TH10_MP_CHAT_PREVIEW
void open_chat_preview(SDL_Window* window);
void close_chat_preview();
void draw_chat_preview();
bool chat_preview_event(const SDL_Event& event);
#endif
}
