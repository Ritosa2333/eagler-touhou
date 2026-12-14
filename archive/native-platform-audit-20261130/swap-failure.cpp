#include <SDL3/SDL.h>
#include <cstdlib>
#include <cstring>
#include <dlfcn.h>
#include <cstdio>
#include <vector>

namespace {
bool mode(const char* expected) {
    const char* actual = std::getenv("EAGLER_TEST_SWAP_FAILURE");
    return actual && std::strcmp(actual, expected) == 0;
}

void capture(SDL_Window* window) {
    const char* path = std::getenv("EAGLER_TEST_CAPTURE");
    if (!path) return;
    using ReadPixels = void (*)(int, int, int, int, unsigned, unsigned, void*);
    using BindFramebuffer = void (*)(unsigned, unsigned);
    const auto read = reinterpret_cast<ReadPixels>(SDL_GL_GetProcAddress("glReadPixels"));
    const auto bind = reinterpret_cast<BindFramebuffer>(SDL_GL_GetProcAddress("glBindFramebuffer"));
    int width = 0, height = 0;
    if (!read || !bind || !SDL_GetWindowSizeInPixels(window, &width, &height) || width <= 0 || height <= 0) return;
    std::vector<unsigned char> pixels(static_cast<size_t>(width) * height * 4);
    bind(0x8CA8, 0);
    read(0, 0, width, height, 0x1908, 0x1401, pixels.data());
    FILE* file = std::fopen(path, "wb");
    if (!file) return;
    std::fprintf(file, "P6\n%d %d\n255\n", width, height);
    for (int y = height - 1; y >= 0; --y)
        for (int x = 0; x < width; ++x)
            std::fwrite(&pixels[(static_cast<size_t>(y) * width + x) * 4], 1, 3, file);
    std::fclose(file);
}
}

extern "C" bool SDL_GL_SwapWindow(SDL_Window* window) {
    using Swap = bool (*)(SDL_Window*);
    static const auto original = reinterpret_cast<Swap>(dlsym(RTLD_NEXT, "SDL_GL_SwapWindow"));
    static unsigned swaps = 0;
    if (mode("present") && ++swaps == 300) {
        capture(window);
        return SDL_SetError("Injected window swap failure after 299 successful submissions");
    }
    return original(window);
}

extern "C" bool SDL_GL_GetSwapInterval(int* interval) {
    if (mode("readback")) {
        *interval = 1;
        return true;
    }
    using Read = bool (*)(int*);
    static const auto original = reinterpret_cast<Read>(dlsym(RTLD_NEXT, "SDL_GL_GetSwapInterval"));
    return original(interval);
}
