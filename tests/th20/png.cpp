#include "../../ports/th20/web/cpp/platform/PngWriter.hpp"
#include <algorithm>
#include <array>
#include <cstring>
#include <zlib.h>

static unsigned word(const std::uint8_t* p) {
    return (unsigned(p[0]) << 24) | (p[1] << 16) | (p[2] << 8) | p[3];
}
int main() {
    constexpr std::uint8_t image[]{1,2,3,4, 5,6,7,8, 9,10,11,12, 13,14,15,16};
    std::vector<std::uint8_t> file{42};
    if (!th20::web::encode_png(file, image, 2, 2) || file.size() < 57 ||
        std::memcmp(file.data(), "\x89PNG\r\n\x1a\n", 8)) return 1;
    unsigned cursor = 8;
    for (const char* name : {"IHDR", "IDAT", "IEND"}) {
        if (cursor + 12 > file.size()) return 2;
        const auto length = word(file.data() + cursor);
        const auto* type = file.data() + cursor + 4;
        if (length > file.size() - cursor - 12 || std::memcmp(name, type, 4) ||
            word(type + 4 + length) != crc32(0, type, length + 4)) return 3;
        if (!std::strcmp(name, "IHDR") && (length != 13 || word(type + 4) != 2 ||
            word(type + 8) != 2 || type[12] != 8 || type[13] != 6)) return 4;
        if (!std::strcmp(name, "IDAT")) {
            std::array<std::uint8_t, 18> decoded{};
            uLongf size = decoded.size();
            if (uncompress(decoded.data(), &size, type + 4, length) != Z_OK ||
                size != decoded.size() || decoded[0] || decoded[9] ||
                std::memcmp(decoded.data() + 1, image, 8) ||
                std::memcmp(decoded.data() + 10, image + 8, 8)) return 5;
        }
        cursor += length + 12;
    }
    if (cursor != file.size() || th20::web::encode_png(file, image, UINT32_MAX, 1) || !file.empty() ||
        th20::web::encode_png(file, image, 1, UINT32_MAX) ||
        th20::web::encode_png(file, nullptr, 1, 1)) return 6;
    return 0;
}
