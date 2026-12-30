#include <SDL3/SDL_error.h>
#include <wasm-rt-impl.h>
#include <wasm-rt-exceptions.h>

struct w2c_env;

// Keep the setjmp frame and its thread-local variables in the same language
// as wasm-rt. WABT 1.0.36 selects thread-local storage from the C11 macros.
int th20_run_guarded(struct w2c_env* host, int (*run)(struct w2c_env*)) {
    const int trap = wasm_rt_impl_try();
    if (trap == WASM_RT_TRAP_NONE) return run(host);
    SDL_SetError("TH20 core: %s", wasm_rt_strerror((wasm_rt_trap_t)trap));
    return 1;
}
