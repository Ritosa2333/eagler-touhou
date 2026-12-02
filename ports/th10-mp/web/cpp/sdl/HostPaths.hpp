#pragma once

#include <string>

namespace th10 {
#ifdef __EMSCRIPTEN__
inline std::string sdl_host_path(const char* path){return path;}
#else
std::string sdl_host_path(const char* path);
#endif
}
