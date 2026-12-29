#pragma once

#include <cstdint>
#include <string>
#include <unordered_map>
#include <vector>

namespace th13::sdl {

// The launcher's read-only TH13PK01 file is separate from the install and
// save directories. Assets and the embedded Vorbis stream stay in memory.
class PreparedContent {
    using Bytes = std::vector<std::uint8_t>;
    struct Range {
        std::size_t start, size;
    };
    Bytes data_;
    std::unordered_map<std::string, Range> files_;
    Bytes music_;
    bool parse(std::string& error);
    bool load_music(const std::string& dir, std::string& error);

public:
    bool load(const std::string& path, std::string& error, const std::string& music_dir = {});
    bool mounted() const { return !files_.empty(); }
    bool read(const std::string& name, Bytes& out) const;
    const Bytes& music() const { return music_; }
};

inline PreparedContent prepared_content;

}
