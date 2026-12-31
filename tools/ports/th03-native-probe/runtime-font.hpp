#pragma once

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <span>
#include <unordered_map>

#include <ft2build.h>
#include FT_FREETYPE_H

#include "th03/app/new_classic/content/new_classic_unicode.hpp"

namespace th03::eagler_font {

constexpr std::size_t encoding_bytes = 65536U * 2U;
inline unsigned scalar(std::span<const std::byte> encoding, std::uint16_t code) {
	const auto at = static_cast<std::size_t>(code) * 2;
	return std::to_integer<unsigned>(encoding[at]) |
		(std::to_integer<unsigned>(encoding[at+1]) << 8);
}
inline std::uint16_t shift_jis(std::uint16_t jis) {
	const unsigned row = jis >> 8, column = jis & 0xff;
	const unsigned lead = (row + 1) / 2 + (row < 0x5f ? 0x70 : 0xb0);
	const unsigned trail = (row & 1) ? column + (column < 0x60 ? 0x1f : 0x20) : column + 0x7e;
	return static_cast<std::uint16_t>((lead << 8) | trail);
}
inline unsigned pc98_scalar(std::span<const std::byte> encoding, std::uint16_t jis) {
	// The original graphics text API addresses half-width glyphs through
	// PC-98-specific JIS rows, including the English Patch's private blank.
	if(jis >= 0x2921 && jis <= 0x297e) return jis - 0x2900;
	if(jis >= 0x2a21 && jis <= 0x2a5f) return jis - 0x2a21 + 0xff61;
	if(jis == 0x2b21) return ' ';
	return scalar(encoding, shift_jis(jis));
}

class Font {
	FT_Library library_{};
	FT_Face face_{};
	std::unordered_map<std::uint32_t, app::NewClassicUnicodeGlyph> cache_;
public:
	~Font() { if(library_) FT_Done_FreeType(library_); }

	bool open() {
		if(face_) return true;
		if(!library_ && FT_Init_FreeType(&library_)) return false;
		if(FT_New_Face(library_, "/content/PODDUI/unifont.otf", 0, &face_)) return false;
		if(!FT_Set_Pixel_Sizes(face_, 0, 16)) return true;
		FT_Done_Face(face_);
		face_ = nullptr;
		return false;
	}

	std::optional<app::NewClassicUnicodeGlyph> glyph(std::uint32_t scalar) {
		if(const auto match = cache_.find(scalar); match != cache_.end()) return match->second;
		if(!open()) return {};
		const auto index = FT_Get_Char_Index(face_, scalar);
		if(!index || FT_Load_Glyph(face_, index,
			FT_LOAD_RENDER | FT_LOAD_TARGET_MONO | FT_LOAD_MONOCHROME | FT_LOAD_NO_BITMAP)) return {};
		const auto &slot = *face_->glyph;
		const auto &bitmap = slot.bitmap;
		const auto width = static_cast<int>(std::clamp<FT_Pos>(slot.advance.x / 64, 1, 16));
		app::NewClassicUnicodeGlyph result{.scalar=scalar, .width=static_cast<std::uint8_t>(width)};
		const auto baseline = static_cast<int>(face_->size->metrics.ascender / 64);
		for(unsigned y = 0; y < bitmap.rows; ++y) {
			const auto dy = baseline - slot.bitmap_top + static_cast<int>(y);
			if(dy < 0 || dy >= 16) continue;
			const auto *row = bitmap.buffer + static_cast<int>(y) * bitmap.pitch;
			for(unsigned x = 0; x < bitmap.width; ++x) {
				const auto dx = slot.bitmap_left + static_cast<int>(x);
				if(dx >= 0 && dx < width && (row[x / 8] & (0x80U >> (x % 8)))) {
					result.rows[static_cast<std::size_t>(dy)] |= static_cast<std::uint16_t>(0x8000U >> dx);
				}
			}
		}
		if(cache_.size() == 512) cache_.clear();
		cache_.emplace(scalar, result);
		return result;
	}
};

inline Font font;

} // namespace th03::eagler_font
