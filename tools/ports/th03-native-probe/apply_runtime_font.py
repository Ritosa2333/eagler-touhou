"""Use the host text raster when a content package has no machine font."""
from pathlib import Path
from shutil import copyfile


def apply_runtime_font(root, replace):
    copyfile(Path(__file__).with_name('runtime-font.hpp'), root / 'include/th03/eagler_runtime_font.hpp')
    text = 'src/app/content/authentic_text.cpp'
    menu = 'src/app/new_classic/content/new_classic_assets.cpp'
    runner = 'src/app/classic/classic_runner.cpp'
    for file in [text, menu, runner]:
        include = '#include "th03/app/content/authentic_text.hpp"'
        replace(file, include, include + '\n#include "th03/eagler_runtime_font.hpp"')

    # An empty span selects the host provider only when it was installed.
    # An existing, malformed ROM continues to go through upstream validation.
    replace(runner, '\tconst auto status = std::filesystem::status(path, error);',
            '''\tif(file == ClassicContentFile::font_rom && runtime_font::render &&
        !std::filesystem::exists(path, error) && !error) return std::vector<std::byte>{};
    const auto status = std::filesystem::status(path, error);''')
    replace(text, '\tif(font_rom.size() != font_rom_size) {',
            '''    if(font_rom.empty() && runtime_font::render) return Pc98FontRomProvider(font_rom);
    if(font_rom.size() != font_rom_size) {''')
    replace(text, '\tpresent::AnkGlyph result{};',
            '''    present::AnkGlyph result{};
    if(font_rom_.empty()) {
        const auto& cell = runtime_font::Glyph(code);
        std::copy_n(cell.begin(), result.rows.size(), result.rows.begin());
        return result;
    }''')
    replace(text, '\tpresent::JisGlyph result{};',
            '''    present::JisGlyph result{};
    if(font_rom_.empty()) {
        const auto& cell = runtime_font::Glyph(runtime_font::ShiftJis(canonical_jis));
        for(unsigned row = 0; row < 16; ++row) {
            result.row_halves[row * 2] = cell[row];
            result.row_halves[row * 2 + 1] = cell[row + 16];
        }
        return result;
    }''')
    replace(menu, 'if(!font_rom.empty()) {',
            'if(!font_rom.empty() && (!runtime_font::render || std::filesystem::exists(font_rom))) {')
    replace(menu, 'return machine_font_.size() == Pc98FontRomProvider::font_rom_size;',
            'return runtime_font::render || machine_font_.size() == Pc98FontRomProvider::font_rom_size;')
    for domain, code, subscript in [('jis', 'runtime_font::ShiftJis(jis)', 'half * glyph_height +\n' + '\t'*9 + 'static_cast<std::size_t>(row)'),
                                    ('ank', 'value', 'static_cast<std::size_t>(row)')]:
        prefix = f'const auto offset = machine_{domain}_offset +'
        replace(menu, prefix,
                f'const auto* cell = machine_font_.empty() ? runtime_font::Glyph({code}).data() : nullptr;\n' +
                '\t'*5 + prefix)
        replace(menu, f'machine_font_[offset + {subscript}]',
                f'cell ? std::byte{{cell[{subscript}]}} : machine_font_[offset + {subscript}]')

    # The custom character selection data is only consumed by the upstream
    # Spanish test locale. Eagler's supported locales don't require this file.
    replace(menu, '\t\t{\n\t\t\tauto character_select = load_new_classic_character_select_assets(',
            '''        if(std::filesystem::exists(*loose_background_root / character_select_asset_filename)) {
            auto character_select = load_new_classic_character_select_assets(''')
    replace(menu, '\t\t{\n\t\t\tconst auto unicode_path =',
            '''        if(!runtime_font::render) {
            const auto unicode_path =''')
    replace(menu, 'return unicode_font_.glyph_count() != 0U;',
            'return runtime_font::render || unicode_font_.glyph_count() != 0U;')

    unicode = 'src/app/new_classic/content/new_classic_unicode.cpp'
    replace(unicode, '#include <algorithm>', '#include <algorithm>\n#include "th03/eagler_runtime_font.hpp"')
    replace(unicode, '\tconst auto found = std::ranges::lower_bound(',
            '''    if(runtime_font::render && glyphs_.empty() && new_classic_unicode_printable_scalar(scalar)) {
        const auto& cell = runtime_font::Glyph(scalar, true);
        const auto width = new_classic_unicode_cell_width(scalar);
        NewClassicUnicodeGlyph glyph{.scalar = scalar, .width = width};
        for(unsigned i = 0; i < 16; ++i) {
            glyph.rows[i] = static_cast<std::uint16_t>((cell[i] << 8) | (width == 8 ? 0 : cell[i + 16]));
        }
        return glyph;
    }
    const auto found = std::ranges::lower_bound(''')
