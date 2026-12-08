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
#include FT_OUTLINE_H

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
	const char *path_;
	unsigned pixels_;
	FT_Library library_{};
	FT_Face face_{};
	std::unordered_map<std::uint32_t, app::NewClassicUnicodeGlyph> cache_;
public:
	Font(const char *path, unsigned pixels) : path_(path), pixels_(pixels) {}
	~Font() { if(library_) FT_Done_FreeType(library_); }

	bool open() {
		if(face_) return true;
		if(!library_ && FT_Init_FreeType(&library_)) return false;
		if(FT_New_Face(library_, path_, 0, &face_)) return false;
		if(!FT_Set_Pixel_Sizes(face_, 0, pixels_)) return true;
		FT_Done_Face(face_);
		face_ = nullptr;
		return false;
	}

	std::optional<app::NewClassicUnicodeGlyph> glyph(std::uint32_t scalar, int menu_advance = 0) {
		if(const auto match = cache_.find(scalar); match != cache_.end()) return match->second;
		if(!open()) return {};
		const auto index = FT_Get_Char_Index(face_, scalar);
		if(!index || FT_Load_Glyph(face_, index,
			FT_LOAD_TARGET_MONO | FT_LOAD_NO_BITMAP | (menu_advance ? FT_LOAD_NO_HINTING : 0))) return {};
		if(menu_advance) {
			// Replay Patch keeps its original proportional advances, one pixel
			// of letter spacing, and a baseline at row 15 of the menu cell.
			auto &outline = face_->glyph->outline;
			FT_Outline_EmboldenXY(&outline, 48, 32);
			FT_BBox box{};
			FT_Outline_Get_CBox(&outline, &box);
			if(box.xMax > box.xMin) {
				FT_Outline_Translate(&outline, -box.xMin, 0);
				const FT_Matrix fit{
					FT_DivFix((menu_advance - 1) * 64, box.xMax - box.xMin),
					0, 0, 0x10000
				};
				FT_Outline_Transform(&outline, &fit);
			}
		}
		if(FT_Render_Glyph(face_->glyph, FT_RENDER_MODE_MONO)) return {};
		const auto &slot = *face_->glyph;
		const auto &bitmap = slot.bitmap;
		const auto width = menu_advance ? menu_advance :
			static_cast<int>(std::clamp<FT_Pos>(slot.advance.x / 64, 1, 16));
		app::NewClassicUnicodeGlyph result{.scalar=scalar, .width=static_cast<std::uint8_t>(width)};
		const auto baseline = menu_advance ? 15 : static_cast<int>(face_->size->metrics.ascender / 64);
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

inline Font font("/content/PODDUI/unifont.otf", 16);
inline Font menu_font("/content/PODDUI/menu.ttf", 19);

} // namespace th03::eagler_font
