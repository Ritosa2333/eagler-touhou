#pragma once

#include <string>

namespace th11 {
#ifndef __EMSCRIPTEN__
std::string sdl_host_path(const char* path);
#else
inline std::string sdl_host_path(const char* path){return path;}
#endif
}
