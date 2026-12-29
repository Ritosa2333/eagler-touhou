#pragma once

#include <cstdint>
#include <map>
#include <string>
#include <vector>

namespace th12host::prepared {

using Bytes = std::vector<std::uint8_t>;
using Files = std::map<std::string, Bytes>;

// A prepared file supplies the same read-only views as the SDL directory
// loader. --content still owns shared fonts and --language-pack its overrides.
class Content {
  public:
    bool open(const std::string& archive, const std::string& content, std::string& error);
    const Bytes* find(const std::string& path) const;
    // Used only for endings reconstructed from the authenticated Web manifest.
    const std::string* original_ending(const std::string& name, const Bytes& rebuilt) const;
    bool list(const std::string& path, std::vector<std::string>& names) const;

  private:
    Files files_;
    std::map<std::string, std::string> endings_;
    std::string archive_, content_;
};

// Installed once at boot, before the scene and its loader threads start.
inline Content mounted;

} // namespace th12host::prepared
