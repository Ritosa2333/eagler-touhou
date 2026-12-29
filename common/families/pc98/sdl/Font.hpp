#pragma once
#include "Content.hpp"

#include <eagler/text/RuntimeFontRaster.hpp>
#include <filesystem>
#include <memory>

namespace eagler::pc98 {

// Keep a single active raster behind the PC-98 code page callback. It must
// be destroyed on the game thread before SDL shuts down.
class Font {
public:
    bool Open(const std::string& directory) {
        const std::string root = directory.empty() ? "" : directory + "/";
        std::size_t bytes = 0;
        mapping_.reset(static_cast<std::uint8_t*>(SDL_LoadFile((root + "codepages.bin").c_str(), &bytes)));
        if (!mapping_ || bytes < 131072) return false;
        const auto gothic = root + "msgothic.ttc";
        auto fallback = root + "unifont.otf";
        if (!std::filesystem::exists(Utf8Path(fallback))) fallback = root + "../unifont.otf";
        return raster_.initialize(mapping_.get(), 131072, gothic.c_str(),
                                  nullptr, fallback.c_str());
    }

    std::uint16_t Unicode(std::uint16_t code) const {
        const auto* data = mapping_.get() + 2 * code;
        return std::uint16_t(data[0] | (unsigned(data[1]) << 8));
    }

    bool Draw(unsigned code, bool unicode, std::uint8_t* cell) {
        eagler::text::RuntimeFontRaster::GlyphView glyph{};
        const bool available = unicode ? raster_.unicodeGlyphView(code, 0, glyph)
            : raster_.glyphView(static_cast<std::uint16_t>(code), 0, glyph);
        if (!available) return false;
        const int width = !unicode && code < 256 ? 8 : 16;
        const int yOffset = (16 - glyph.height) / 2;
        for (int row = 0; row < 16; ++row) {
            const int y = row - yOffset;
            if (y < 0 || y >= glyph.height) continue;
            for (int col = 0; col < width; ++col) {
                const int x = col - glyph.left;
                if (x >= 0 && x < glyph.width && glyph.alpha[y * glyph.stride + x] >= 96)
                    cell[(col / 8) * 16 + row] |= 0x80U >> (col & 7);
            }
        }
        return true;
    }
private:
    std::unique_ptr<std::uint8_t, decltype(&SDL_free)> mapping_{nullptr, SDL_free};
    eagler::text::RuntimeFontRaster raster_{{16, 400}};
};
}
