#include "PngWriter.hpp"
#include <cstdio>
#include <cstring>
#include <zlib.h>

namespace th20::web {
namespace {
void store32(std::uint8_t* out, std::uint32_t value) {
    out[0] = std::uint8_t(value >> 24);
    out[1] = std::uint8_t(value >> 16);
    out[2] = std::uint8_t(value >> 8);
    out[3] = std::uint8_t(value);
}
void chunk(std::vector<std::uint8_t>& file, const char* type, const std::uint8_t* data, std::uint32_t size) {
    std::uint8_t header[8];
    store32(header, size);
    std::memcpy(header + 4, type, 4);
    file.insert(file.end(), header, header + 8);
    if (size) file.insert(file.end(), data, data + size);
    uLong crc = crc32(0L, Z_NULL, 0);
    crc = crc32(crc, reinterpret_cast<const Bytef*>(type), 4);
    if (size) crc = crc32(crc, data, size);
    std::uint8_t tail[4];
    store32(tail, std::uint32_t(crc));
    file.insert(file.end(), tail, tail + 4);
}
}

bool encode_png(std::vector<std::uint8_t>& file, const std::uint8_t* rgba, std::uint32_t width, std::uint32_t height) {
    file.clear();
    if (!rgba || !width || !height || width > (UINT32_MAX - 1) / 4 ||
        height > UINT32_MAX / (width * 4 + 1)) return false;
    std::vector<std::uint8_t> raw(std::size_t(height) * (width * 4 + 1));
    for (std::uint32_t y = 0; y < height; ++y) {
        raw[std::size_t(y) * (width * 4 + 1)] = 0;
        std::memcpy(raw.data() + std::size_t(y) * (width * 4 + 1) + 1, rgba + std::size_t(y) * width * 4, width * 4);
    }
    uLongf compressed_size = compressBound(uLong(raw.size()));
    std::vector<std::uint8_t> compressed(compressed_size);
    if (compress2(compressed.data(), &compressed_size, raw.data(), uLong(raw.size()), Z_DEFAULT_COMPRESSION) != Z_OK)
        return false;
    static const std::uint8_t signature[8]{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a};
    file.reserve(57 + std::size_t(compressed_size));
    file.insert(file.end(), signature, signature + 8);
    std::uint8_t ihdr[13];
    store32(ihdr, width);
    store32(ihdr + 4, height);
    ihdr[8] = 8;  // bit depth
    ihdr[9] = 6;  // RGBA
    ihdr[10] = 0; // deflate
    ihdr[11] = 0; // adaptive filters
    ihdr[12] = 0; // no interlace
    chunk(file, "IHDR", ihdr, 13);
    chunk(file, "IDAT", compressed.data(), std::uint32_t(compressed_size));
    chunk(file, "IEND", nullptr, 0);
    return true;
}

bool write_png(const char* path, const std::uint8_t* rgba, std::uint32_t width, std::uint32_t height) {
    std::vector<std::uint8_t> encoded;
    if (!path || !encode_png(encoded, rgba, width, height)) return false;
    auto* file = std::fopen(path, "wb");
    if (!file) return false;
    const bool done = std::fwrite(encoded.data(), 1, encoded.size(), file) == encoded.size();
    return std::fclose(file) == 0 && done;
}
}
