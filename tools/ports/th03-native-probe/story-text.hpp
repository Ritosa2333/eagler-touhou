#pragma once

#include <array>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <optional>
#include <span>
#include <string_view>
#include <vector>

#include "th03/app/classic/persistence/classic_config.hpp"
#include "th03/present/graphics_text.hpp"

namespace th03::eagler_story {

constexpr std::size_t scripts = 28, quote_rows = 9 * 11 * 3, quote_cells = 29;
constexpr std::size_t bitmap_bytes = 32, script_cell_bytes = 1 + bitmap_bytes;
constexpr std::size_t header_bytes = 12 + 12 * scripts;

struct Script {
	std::uint64_t source;
	std::size_t offset;
	std::size_t count;
};

struct Pack {
	std::vector<std::uint8_t> data;
	std::array<Script, scripts> directory{};
	std::size_t quote_offset = 0;
};

using app::ClassicLanguage;
inline std::array<std::optional<Pack>, 2> packs;
inline const Pack *active = nullptr;

inline bool is_chinese(ClassicLanguage language) {
	return language == ClassicLanguage::chinese_simplified ||
		language == ClassicLanguage::chinese_traditional;
}

inline std::size_t pack_index(ClassicLanguage language) {
	return language == ClassicLanguage::chinese_simplified ? 0 : 1;
}

inline std::uint64_t little(std::span<const std::uint8_t> bytes) {
	std::uint64_t value = 0;
	for(std::size_t i = 0; i < bytes.size(); ++i) {
		value |= static_cast<std::uint64_t>(bytes[i]) << (8 * i);
	}
	return value;
}

inline std::optional<Pack> read_pack(const std::filesystem::path &path, std::uint8_t locale) {
	std::ifstream stream(path, std::ios::binary | std::ios::ate);
	const auto size = stream.tellg();
	if(size < static_cast<std::streamoff>(header_bytes) || size > 2 * 1024 * 1024) return {};
	Pack pack;
	pack.data.resize(static_cast<std::size_t>(size));
	stream.seekg(0);
	if(!stream.read(reinterpret_cast<char *>(pack.data.data()), static_cast<std::streamsize>(size))) return {};
	const auto bytes = std::span<const std::uint8_t>(pack.data);
	if(std::string_view(reinterpret_cast<const char *>(bytes.data()), 8) != "T3SB0001" ||
		bytes[8] != locale || bytes[9] != scripts || little(bytes.subspan(10, 2)) != quote_rows) return {};
	auto offset = header_bytes;
	for(std::size_t i = 0; i < scripts; ++i) {
		const auto entry = bytes.subspan(12 + 12 * i, 12);
		const auto count = static_cast<std::size_t>(little(entry.subspan(8)));
		if(!count || count > (bytes.size() - offset) / script_cell_bytes) return {};
		pack.directory[i] = {little(entry.first(8)), offset, count};
		for(std::size_t j = 0; j < count; ++j) {
			if(bytes[offset + j * script_cell_bytes] > 1) return {};
		}
		offset += count * script_cell_bytes;
	}
	if(bytes.size() - offset != quote_rows * quote_cells * bitmap_bytes) return {};
	pack.quote_offset = offset;
	return pack;
}

inline void prepare(bool solo, const std::filesystem::path &content = "/content") {
	active = nullptr;
	packs = {};
	if(solo) {
		packs[0] = read_pack(content / "story/zh-CN.t3sb", 1);
		packs[1] = read_pack(content / "story/zh-TW.t3sb", 2);
	}
}

inline bool available(ClassicLanguage language) {
	return is_chinese(language) && packs[pack_index(language)].has_value();
}

inline void select(ClassicLanguage language) {
	active = available(language) ? &*packs[pack_index(language)] : nullptr;
}

inline const Script *script(std::size_t index) {
	return active ? &active->directory[index] : nullptr;
}

inline present::GraphicsTextGlyph8x16 glyph(const Pack &pack, std::size_t offset) {
	present::GraphicsTextGlyph8x16 result{.width = 16};
	for(std::size_t i = 0; i < result.rows.size(); ++i) {
		result.rows[i] = static_cast<std::uint16_t>(
			little(std::span<const std::uint8_t>(pack.data).subspan(offset + 2 * i, 2))
		);
	}
	return result;
}

inline bool script_glyph(const Script &entry, std::size_t index, std::array<std::uint16_t, 16> &rows) {
	const auto offset = entry.offset + index * script_cell_bytes;
	if(active->data[offset] == 0) return false;
	rows = glyph(*active, offset + 1).rows;
	return true;
}

inline std::expected<present::PreparedGraphicsText8x16, present::GraphicsTextError>
prepare_quote(std::size_t character, std::size_t block, std::size_t line) {
	std::array<present::GraphicsTextGlyph8x16, quote_cells> cells;
	const auto offset = active->quote_offset + ((character * 11 + block) * 3 + line) * quote_cells * bitmap_bytes;
	for(std::size_t i = 0; i < cells.size(); ++i) cells[i] = glyph(*active, offset + i * bitmap_bytes);
	return present::prepare_graphics_glyphs_8x16(cells);
}

} // namespace th03::eagler_story
