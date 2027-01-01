#pragma once

// Host-side cadence checks supply a deterministic clock and observe browser callbacks.
double emscripten_get_now();
void report(const char* script);
#define EM_ASM(...) report(#__VA_ARGS__)
