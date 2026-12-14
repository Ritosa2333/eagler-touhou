#pragma once

#if defined(__wasm__) || defined(__EMSCRIPTEN__)
#define EAGLER_WASM_EXPORT(name) __attribute__((export_name(name)))
#else
#define EAGLER_WASM_EXPORT(name)
#endif
