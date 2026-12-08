"""Keep PC-98 cells and replay-patch menu advances while rendering outlines."""


def apply_runtime_font(root, replace):
    header = 'include/th03/app/content/authentic_text.hpp'
    source = 'src/app/content/authentic_text.cpp'
    menu = 'src/app/new_classic/content/new_classic_assets.cpp'
    include = '#include "th03/eagler_runtime_font.hpp"'
    replace(header, 'font_rom_size = 288768U;', 'font_rom_size = 65536U * 2U;')
    replace(source, '#include <algorithm>', include + '\n\n#include <algorithm>')
    path = root / source
    text = path.read_text(encoding='utf-8')
    first = text.index('constexpr std::size_t ank_offset')
    last = text.index('[[nodiscard]] AuthenticTextError gameft_error', first)
    # byte_value is also used by the game art loader.
    text = text[:first] + '''[[nodiscard]] constexpr std::uint8_t byte_value(std::byte value) noexcept
{
	return std::to_integer<std::uint8_t>(value);
}

''' + text[last:]
    first = text.index('\tif(font_rom.size()')
    last = text.index('std::expected<PreparedGameftGaiji', first)
    path.write_text(text[:first] + '''	if(font_rom.size() != eagler_font::encoding_bytes || !eagler_font::font.open()) {
		return std::unexpected(AuthenticTextError{AuthenticTextErrorCode::font_rom_content});
	}
	return Pc98FontRomProvider(font_rom);
}

std::optional<present::AnkGlyph> Pc98FontRomProvider::glyph(std::uint8_t code) const
{
	present::AnkGlyph result{};
	const auto glyph = eagler_font::font.glyph(eagler_font::scalar(font_rom_, code));
	if(glyph) for(std::size_t row = 0; row < result.rows.size(); ++row) {
		result.rows[row] = static_cast<std::uint8_t>(glyph->rows[row] >> 8);
	}
	return result;
}

std::optional<present::JisGlyph> Pc98FontRomProvider::jis_glyph(std::uint16_t jis) const
{
	const auto first = jis >> 8U, second = jis & 0xff;
	if(first < 0x21 || first > 0x7e || second < 0x21 || second > 0x7e) return std::nullopt;
	const auto glyph = eagler_font::font.glyph(eagler_font::pc98_scalar(font_rom_, jis));
	present::JisGlyph result{};
	if(glyph) for(std::size_t row = 0; row < present::jis_height; ++row) {
		result.row_halves[row*2] = static_cast<std::uint8_t>(glyph->rows[row] >> 8);
		result.row_halves[row*2 + 1] = static_cast<std::uint8_t>(glyph->rows[row]);
	}
	return result;
}

''' + text[last:], encoding='utf-8')

    replace(menu, '#include <algorithm>', include + '\n\n#include <algorithm>')
    path = root / menu
    text = path.read_text(encoding='utf-8')
    first = text.index('\t\t{\n\t\t\tauto character_select = load_new_classic_character_select_assets(')
    last = text.index('\t\tif(!font_rom.empty())', first)
    path.write_text(text[:first] + text[last:], encoding='utf-8')
    # This is the source archive with only the menu/pause letter pixels cleared.
    replace(menu, 'main_executable_sha256(bytes) == source_archive_sha256',
            '''(main_executable_sha256(bytes) == source_archive_sha256 ||
		main_executable_sha256(bytes) == MainExecutableSha256{
			0x98,0x61,0xcd,0xe3,0x2a,0x11,0xe3,0x70,0x25,0xce,0x66,0xe3,0xfd,0xf5,0x3a,0x86,
			0x50,0xbc,0xad,0xe6,0x01,0x16,0xd9,0xf9,0x47,0xed,0xd0,0x0a,0x7c,0xd3,0xeb,0xfc,
		})''')
    path = root / menu
    text = path.read_text(encoding='utf-8')
    first = text.index('\tconst auto plot_glyph =')
    last = text.index('\tconst auto plot_unicode_glyph =', first)
    text = text[:first] + text[last:]
    first = text.index('\tconst auto draw_fallback =', first)
    last = text.index('\tconst auto size =', first)
    text = text[:first] + '''	const auto draw_latin = [&](std::uint8_t scalar) noexcept {
		const auto glyph = eagler_font::menu_font.glyph(scalar, advances_[glyph_index(scalar)]);
		return glyph && plot_unicode_glyph(*glyph);
	};
	const auto draw_scalar = [&](unsigned scalar) noexcept {
		auto glyph = unicode_font_.glyph(scalar);
		if(!glyph) glyph = unicode_font_.glyph(0xfffd);
		return glyph && plot_unicode_glyph(*glyph);
	};
	const auto draw_fallback = [&]() noexcept { return draw_latin(fallback_character); };
''' + text[last:]
    first = text.index('\t\t\tconst auto first = static_cast<std::uint8_t>(jis', first)
    last = text.index('\n\t\t\tleft += 16;', first)
    text = text[:first] + '''			if(left >= 0 && left < present::graphics_width &&
				!(has_machine_font()
					? draw_scalar(eagler_font::pc98_scalar(machine_font_, jis))
					: draw_fallback())) return false;''' + text[last:]
    first = text.index('\t\t\tif(left >= 0', text.index('\t\tif(value >= 0xA1U', first))
    last = text.index('\n\t\t\tleft += 8;', first)
    text = text[:first] + '''			if(left >= 0 && left < present::graphics_width &&
				!(has_machine_font()
					? draw_scalar(eagler_font::scalar(machine_font_, value))
					: draw_fallback())) return false;''' + text[last:]
    text = text.replace('plot_glyph(bitmaps_[index], glyph_width, false)', 'draw_latin(value)', 1)
    text = text.replace('plot_glyph(bitmaps_[index], glyph_width, false)', 'draw_latin(composition.base)', 1)
    text = text.replace('plot_glyph(bitmaps_[index], glyph_width, false)', 'draw_latin(value)', 1)
    path.write_text(text, encoding='utf-8')
    replace(menu, '''	const auto index = glyph_index(static_cast<std::uint8_t>(character));
	const auto &glyph = bitmaps_[index];''', '''	const auto code = static_cast<std::uint8_t>(character);
	const auto glyph = eagler_font::menu_font.glyph(code, advances_[glyph_index(code)]);
	if(!glyph) return false;''')
    replace(menu, '''			const auto byte = glyph[
				(static_cast<std::size_t>(source_row) * 2U) +
				(static_cast<std::size_t>(column) / 8U)
			];
			if((byte & (0x80U >> (column & 7))) != 0U &&''',
            '''			if((glyph->rows[static_cast<std::size_t>(source_row)] & (0x8000U >> column)) != 0U &&''')
    replace(menu, '\tauto &bitmaps = NewClassicAssetsAccess::bitmaps(result);\n', '')
    replace(menu, '''		for(std::size_t index = 0U; index < NewClassicMenuFont::glyph_bytes;
			++index) {
			bitmaps[glyph][index] = std::to_integer<std::uint8_t>(bytes[
				menu_font_bitmap_offset +
				(glyph * NewClassicMenuFont::glyph_bytes) + index
			]);
		}
''', '')
