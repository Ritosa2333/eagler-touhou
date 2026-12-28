#pragma once

#include <string>

namespace th10::desktop {
void request_stop();
#ifndef __ANDROID__
bool toggle_fullscreen();
#endif
void frame_finished(int result);
bool limit_presentation();
bool chinese_saves();
bool practice_enabled();
int practice_locale();
void write_practice_csv(const char* data);
std::string replay_source(const std::string& name);
}
