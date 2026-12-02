#pragma once

#include <string>

union SDL_Event;

namespace th10::desktop {
void handle_event(const SDL_Event& event);
void frame_finished(int result,double milliseconds);
bool chinese_saves();
std::string replay_source(const std::string& name);
}
