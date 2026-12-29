#pragma once

#include <array>
#include <cstdint>
#include <nlohmann/json.hpp>
#include <string>

namespace th128::sdl {
// Same document as OriginalMainSettingsStore. Only committed options belong to this page.
class MainSettings {
  public:
    int bgm = 100, se = 80, rapid = 0;
    std::array<int, 5> mapping{0, 1, 3, 2, 4};
    unsigned load(const std::string &directory);
    void sync(const nlohmann::json &snapshot);

  private:
    std::string path;
    nlohmann::json observed;
};
} // namespace th128::sdl
