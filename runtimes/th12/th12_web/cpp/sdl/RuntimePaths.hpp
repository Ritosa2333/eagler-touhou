#pragma once

#include <string>
#include <string_view>

#if defined(TH_NATIVE_PLATFORM)
#include "../../../../../desktop/Host.hpp"
#endif

namespace th11::runtime {
inline std::string asset_path(std::string_view name) {
#if defined(TH_NATIVE_PLATFORM)
    return desktop::paths.assets + "/" + std::string(name);
#else
    return "/" + std::string(name);
#endif
}
inline std::string save_path(std::string_view name = {}) {
#if defined(TH_NATIVE_PLATFORM)
    if (name.empty()) return desktop::paths.saves;
    return desktop::paths.saves + "/" + std::string(name);
#else
    if (name.empty()) return "/save";
    return "/save/" + std::string(name);
#endif
}
}  // namespace th11::runtime
