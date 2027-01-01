#include "GraphicsDevice.hpp"
#include <memory>

// TH16 presents immediately and Application reads the device's first error.
static std::unique_ptr<th16::sdl::GraphicsDevice> device;
#define EX(name) extern "C" __attribute__((export_name(name)))
EX("fixture_create") int create() {
    SDL_SetHint(SDL_HINT_EMSCRIPTEN_CANVAS_SELECTOR, "#screen");
    device = std::make_unique<th16::sdl::GraphicsDevice>();
    return device->initialize(1);
}
EX("fixture_clear") void clear(unsigned flags, unsigned color) {
    device->backend.clear(flags, color, 1, 0, nullptr, 0);
}
EX("fixture_present") int present() {
    device->present();
    return device->error.empty();
}
EX("fixture_error") const char* error() { return device->error.c_str(); }
EX("fixture_destroy") void destroy() { device.reset(); }
