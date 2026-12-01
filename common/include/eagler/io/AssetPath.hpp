#pragma once

namespace eagler::io {
// Resource names use the launcher's virtual root. A standalone SDL host
// selects its data directory at startup and opens the same names relative to it.
constexpr const char* asset_path(const char* absolute) noexcept {
#ifdef __EMSCRIPTEN__
    return absolute;
#else
    return absolute + 1;
#endif
}
}
