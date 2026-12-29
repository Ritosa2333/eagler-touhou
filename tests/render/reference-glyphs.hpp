#pragma once
#include <array>
#include <cstdint>
#include <cstring>
#include <string>
#include <unordered_map>
#include <vector>

// The native GDI comparisons replay coverage measured offline. Install it via
// the same draw callback as the runtime font renderer, one cache per raster.
template<class Raster, class TextureImage>
class ReferenceTextRaster : public Raster {
    using u8 = std::uint8_t;
    using u16 = std::uint16_t;
    using u32 = std::uint32_t;
    using u64 = std::uint64_t;
    using i16 = std::int16_t;
    using i32 = std::int32_t;
    const char (&magic)[5];
    std::array<std::vector<u8>, 13> fonts;
    std::vector<u8> encoding, blend;
    std::array<std::unordered_map<u32, std::vector<u8>>, 13> decoded;

    template<class T> static T read(const u8* source) {
        T value;
        std::memcpy(&value, source, sizeof value);
        return value;
    }

    bool draw(TextureImage& image, i32 x, i32 y, u32 font, u32 color, const std::string& text) {
        if (encoding.empty() || blend.empty() || font >= fonts.size() || fonts[font].empty()
            || image.format != decltype(image.format)::Argb4444 || image.pitch < image.width * 2
            || image.pixels.size() < u64(image.pitch) * image.height) return false;
        const auto& table = fonts[font];
        const u32 count = read<u32>(table.data() + 16), bits = read<u32>(table.data() + 28);
        const auto* p = reinterpret_cast<const u8*>(text.data());
        const auto* end = p + text.size();
        while (p < end && *p) {
            u32 bytes = *p++;
            if (((bytes >= 0x81 && bytes <= 0x9f) || (bytes >= 0xe0 && bytes <= 0xfc)) && p < end && *p)
                bytes = (bytes << 8) | *p++;
            u32 code = read<u16>(encoding.data() + bytes * 2), lo = 0;
            for (u32 attempt = 0; attempt < 2; ++attempt) {
                lo = 0;
                u32 hi = count;
                while (lo < hi) {
                    const u32 mid = (lo + hi) / 2;
                    if (read<u32>(table.data() + 32 + mid * 20) < code) lo = mid + 1;
                    else hi = mid;
                }
                if (lo < count && read<u32>(table.data() + 32 + lo * 20) == code) break;
                code = 0x30fb;
            }
            if (lo >= count || read<u32>(table.data() + 32 + lo * 20) != code) return false;
            const auto* glyph = table.data() + 32 + lo * 20;
            const u32 at = read<u32>(glyph + 4), w = read<u16>(glyph + 14), h = read<u16>(glyph + 16);
            const i32 left = x + read<i16>(glyph + 10), top = y + read<i16>(glyph + 12);
            auto& cache = decoded[font];
            if (cache.size() >= 256 && !cache.count(lo)) cache.clear();
            auto& pixels = cache[lo];
            if (pixels.empty() && w && h) {
                pixels.resize(w * h * 3);
                for (u32 n = 0; n < pixels.size(); ++n) {
                    const u32 bit = n * bits, byte = at + (bit >> 3);
                    const u32 value = table[byte] | (byte + 1 < table.size() ? u32(table[byte + 1]) << 8 : 0);
                    pixels[n] = (value >> (bit & 7)) & ((1u << bits) - 1);
                    if ((u32(pixels[n]) + 1) * 4096 > blend.size()) return false;
                }
            }
            for (u32 gy = 0; gy < h; ++gy) {
                const i32 dy = top + i32(gy);
                if (dy < 0 || dy >= i32(image.height)) continue;
                for (u32 gx = 0; gx < w; ++gx) {
                    const i32 dx = left + i32(gx);
                    const auto* coverage = pixels.data() + (gy * w + gx) * 3;
                    if ((!coverage[0] && !coverage[1] && !coverage[2]) || dx < 0 || dx >= i32(image.width)) continue;
                    for (u32 channel = 0; channel < 3; ++channel)
                        if ((coverage[channel] + 1) * 4096 > blend.size()) return false;
                    auto* to = image.pixels.data() + dy * image.pitch + dx * 2;
                    const u16 before = read<u16>(to);
                    // GDI COLORREF has the opposite channel order from ARGB4444.
                    const u16 result = u16((blend[coverage[2] * 4096 + ((before >> 8) & 15) * 256 + (color & 255)] << 8)
                        | (blend[coverage[1] * 4096 + ((before >> 4) & 15) * 256 + ((color >> 8) & 255)] << 4)
                        | blend[coverage[0] * 4096 + (before & 15) * 256 + ((color >> 16) & 255)]);
                    std::memcpy(to, &result, 2);
                }
            }
            x += read<i16>(glyph + 8);
        }
        return true;
    }

public:
    explicit ReferenceTextRaster(const char (&tag)[5]) : magic(tag) {
        this->glyphs.renderer(this, [](void* owner, TextureImage& image, i32 x, i32 y, u32 font,
                                       u32 color, const std::string& text) {
            return static_cast<ReferenceTextRaster*>(owner)->draw(image, x, y, font, color, text);
        });
    }
    ReferenceTextRaster(const ReferenceTextRaster&) = delete;
    ReferenceTextRaster& operator=(const ReferenceTextRaster&) = delete;

    bool load(u32 slot, const u8* data, u32 size) {
        if (!data) return false;
        if (slot == 13) {
            if (size != 131072) return false;
            encoding.assign(data, data + size);
            return true;
        }
        if (slot == 14) {
            if (size < 8192 || size > 1048576 || size % 4096) return false;
            for (u32 i = 0; i < size; ++i) if (data[i] > 15) return false;
            blend.assign(data, data + size);
            return true;
        }
        if (slot >= fonts.size() || size < 32 || std::memcmp(data, magic, 4)
            || read<u32>(data + 4) != 3 || read<u32>(data + 8) != slot || read<u32>(data + 24) != size) return false;
        const u32 bits = read<u32>(data + 28);
        if (bits < 1 || bits > 8) return false;
        const u32 count = read<u32>(data + 16), begin = read<u32>(data + 20);
        if (count > 65536 || begin != 32 + count * 20 || begin > size) return false;
        u32 previous = 0;
        for (u32 n = 0; n < count; ++n) {
            const auto* p = data + 32 + n * 20;
            const u32 code = read<u32>(p), at = read<u32>(p + 4), w = read<u16>(p + 14), h = read<u16>(p + 16);
            if (code > 65535 || (n && code <= previous) || at < begin || at > size
                || (u64(w) * h * 3 * bits + 7) / 8 > size - at || w > 128 || h > 128) return false;
            previous = code;
        }
        decoded[slot].clear();
        fonts[slot].assign(data, data + size);
        return true;
    }
};
