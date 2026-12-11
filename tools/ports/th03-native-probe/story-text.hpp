#pragma once

#include <array>
#include <cstdint>
#include <fstream>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <vector>

#include "th03/app/classic/persistence/classic_config.hpp"
#include "th03/eagler_runtime_font.hpp"
#include "th03/present/graphics_text.hpp"

namespace th03::eagler_story {

constexpr std::size_t scripts = 28, quote_rows = 9 * 11 * 3, quote_cells = 29;
using Glyph = present::GraphicsTextGlyph8x16;

struct Run {
	std::size_t start, cells;
	std::string text;
};

struct Script {
	std::uint64_t source;
	std::size_t count;
	std::vector<Run> runs;
};

struct Pack {
	std::array<Script, scripts> directory{};
	std::array<std::string, quote_rows> quotes;
};

using app::ClassicLanguage;
inline std::array<std::optional<Pack>, 2> packs;
inline const Pack *active = nullptr;
inline const Run *last_run = nullptr;
inline std::vector<Glyph> last_cells;

inline bool is_chinese(ClassicLanguage language) {
	return language == ClassicLanguage::chinese_simplified ||
		language == ClassicLanguage::chinese_traditional;
}

inline std::size_t pack_index(ClassicLanguage language) {
	return language == ClassicLanguage::chinese_simplified ? 0 : 1;
}

inline std::uint64_t little(std::istream &stream, std::size_t count) {
	std::uint64_t value = 0;
	for(std::size_t i = 0; i < count; ++i) {
		const auto next = stream.get();
		if(next == std::char_traits<char>::eof()) return 0;
		value |= static_cast<std::uint64_t>(next) << (8 * i);
	}
	return value;
}

inline bool read_text(std::istream &stream, std::string &text) {
	text.resize(static_cast<std::size_t>(little(stream, 2)));
	return !!stream.read(text.data(), static_cast<std::streamsize>(text.size())) &&
		app::valid_new_classic_utf8(text);
}

inline std::optional<Pack> read_pack(const char *path, std::uint8_t locale) {
	std::ifstream stream(path, std::ios::binary | std::ios::ate);
	const auto size = stream.tellg();
	if(size < 12 || size > 2 * 1024 * 1024) return {};
	Pack pack;
	stream.seekg(0);
	char magic[8];
	if(!stream.read(magic, sizeof(magic)) || std::string_view(magic, 8) != "T3ST0001" ||
		stream.get() != locale || stream.get() != scripts || little(stream, 2) != quote_rows) return {};
	for(auto &entry : pack.directory) {
		entry.source = little(stream, 8);
		entry.count = static_cast<std::size_t>(little(stream, 2));
		const auto runs = little(stream, 2);
		if(!stream || !entry.count || runs > entry.count) return {};
		std::size_t end = 0;
		for(std::size_t i = 0; i < runs; ++i) {
			Run run{.start=static_cast<std::size_t>(little(stream, 2)),
				.cells=static_cast<std::size_t>(little(stream, 2)), .text={}};
			if(run.start < end || !run.cells || run.start + run.cells > entry.count ||
				!read_text(stream, run.text)) return {};
			end = run.start + run.cells;
			entry.runs.push_back(std::move(run));
		}
	}
	for(auto &text : pack.quotes) if(!read_text(stream, text)) return {};
	if(stream.peek() != std::char_traits<char>::eof()) return {};
	return pack;
}

inline void prepare(bool solo) {
	active = nullptr;
	last_run = nullptr;
	last_cells.clear();
	packs = {};
	if(solo) {
		packs[0] = read_pack("/content/story/zh-CN.t3st", 1);
		packs[1] = read_pack("/content/story/zh-TW.t3st", 2);
	}
}

inline bool available(ClassicLanguage language) {
	return is_chinese(language) && packs[pack_index(language)].has_value();
}

inline void select(ClassicLanguage language) {
	last_run = nullptr;
	active = available(language) ? &*packs[pack_index(language)] : nullptr;
}

inline const Script *script(std::size_t index) {
	return active ? &active->directory[index] : nullptr;
}

inline std::vector<Glyph> render(std::string_view text, std::size_t cells) {
	std::vector<Glyph> result(cells, Glyph{.width = 16});
	std::vector<app::NewClassicUnicodeGlyph> letters;
	std::size_t width = 0;
	for(std::size_t offset = 0; offset < text.size();) {
		const auto scalar = app::next_new_classic_utf8_scalar(text, offset);
		if(!scalar) break;
		offset += scalar->bytes;
		auto glyph = eagler_font::font.glyph(scalar->value);
		if(!glyph) glyph = eagler_font::font.glyph(0xfffd);
		if(!glyph) continue;
		letters.push_back(*glyph);
		width += glyph->width;
	}
	const auto target = std::min(width, cells * 16);
	std::size_t first = 0;
	for(const auto &glyph : letters) {
		for(std::size_t x = 0; x < glyph.width; ++x) {
			const auto dx = (first + x) * target / width;
			for(std::size_t y = 0; y < 16; ++y) {
				if(glyph.rows[y] & (0x8000U >> x)) {
					result[dx / 16].rows[y] |= static_cast<std::uint16_t>(0x8000U >> (dx % 16));
				}
			}
		}
		first += glyph.width;
	}
	return result;
}

inline bool script_glyph(const Script &entry, std::size_t index, std::array<std::uint16_t, 16> &rows) {
	auto run = std::upper_bound(entry.runs.begin(), entry.runs.end(), index,
		[](std::size_t cell, const Run &item) { return cell < item.start; });
	if(run == entry.runs.begin()) return false;
	--run;
	const auto cell = index - run->start;
	if(cell >= run->cells) return false;
	if(last_run != &*run) {
		last_cells = render(run->text, run->cells);
		last_run = &*run;
	}
	rows = last_cells[cell].rows;
	return true;
}

inline std::expected<present::PreparedGraphicsText8x16, present::GraphicsTextError>
prepare_quote(std::size_t character, std::size_t block, std::size_t line) {
	return present::prepare_graphics_glyphs_8x16(render(
		active->quotes[(character * 11 + block) * 3 + line], quote_cells
	));
}

} // namespace th03::eagler_story
