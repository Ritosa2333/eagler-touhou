#pragma once

#ifndef __EMSCRIPTEN__
#include <chrono>
#else
#include <emscripten/emscripten.h>
#endif

namespace th08 {
inline double monotonic_ms(){
#ifndef __EMSCRIPTEN__
    using namespace std::chrono;
    return duration<double,std::milli>(steady_clock::now().time_since_epoch()).count();
#else
    return emscripten_get_now();
#endif
}
}
