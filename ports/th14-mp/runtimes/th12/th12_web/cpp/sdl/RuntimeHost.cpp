#include "../game/RuntimeHost.hpp"
#include "RuntimePaths.hpp"
#include <SDL3/SDL.h>

namespace th11::RuntimeHost {
std::string AssetPath(const char* relative) {
    return runtime::asset_path(relative ? relative : "");
}

bool FileExists(const char* path) {
    return path && SDL_GetPathInfo(path, nullptr);
}

bool ReadFile(const char* path, std::vector<u8>& data, std::size_t limit, bool* oversized) {
    if (oversized) *oversized = false;
    if (!path) return false;
    size_t length = 0;
    void* bytes = SDL_LoadFile(path, &length);
    if (!bytes) return false;
    if (length > limit) {
        SDL_free(bytes);
        if (oversized) *oversized = true;
        return false;
    }
    const auto* begin = static_cast<const u8*>(bytes);
    data.assign(begin, begin + length);
    SDL_free(bytes);
    return true;
}
}
