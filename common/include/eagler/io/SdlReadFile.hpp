#pragma once

#include <SDL3/SDL_error.h>
#include <SDL3/SDL_iostream.h>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <vector>

namespace eagler::io {

inline bool ReadSdlFile(const char* path, std::vector<std::uint8_t>& data,
                        std::size_t limit, bool* oversized = nullptr) {
    if (oversized) *oversized = false;
    std::unique_ptr<SDL_IOStream, decltype(&SDL_CloseIO)> stream(
        SDL_IOFromFile(path, "rb"), SDL_CloseIO);
    if (!stream) return false;
    const auto size = SDL_GetIOSize(stream.get());
    if (size < 0) return false;
    if (static_cast<std::uint64_t>(size) > limit) {
        if (oversized) *oversized = true;
        SDL_SetError("File exceeds the input size limit");
        return false;
    }
    data.resize(static_cast<std::size_t>(size));
    return SDL_ReadIO(stream.get(), data.data(), data.size()) == data.size();
}

}
