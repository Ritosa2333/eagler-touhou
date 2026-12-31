"""Connect the Simplified and Traditional Chinese native UI catalogs."""
from pathlib import Path
from shutil import copyfile


def apply_ui_text(root, replace):
    messages_h = 'include/th03/app/new_classic/content/new_classic_messages.hpp'
    messages_cpp = 'src/app/new_classic/content/new_classic_messages.cpp'
    copyfile(Path(__file__).with_name('menu-zh.inc'), root / 'src/app/new_classic/content/menu-zh.inc')
    replace(messages_h, '\tspanish_test,', '\tspanish_test,\n\tchinese_simplified,\n\tchinese_traditional,')
    replace(messages_h, '\tcase ClassicLanguage::japanese:',
            '''	case ClassicLanguage::chinese_simplified:
		return NewClassicLanguageAssetProfile::chinese_simplified;
	case ClassicLanguage::chinese_traditional:
		return NewClassicLanguageAssetProfile::chinese_traditional;
	case ClassicLanguage::japanese:''')
    replace(messages_cpp, '\tswitch(profile) {\n\tcase NewClassicLanguageAssetProfile::japanese:',
            '''	const auto chinese_values = [](bool traditional) {
		auto values = builtin_english;
#define TH03_ZH(id, simplified, traditional_text) \\
		values[static_cast<std::size_t>(NewClassicMessageId::id)] = traditional ? traditional_text : simplified;
#include "menu-zh.inc"
#undef TH03_ZH
		return values;
	};
	static const auto simplified = builtin(
		"zh-CN", "en-US", NewClassicLanguageAssetProfile::chinese_simplified,
		NewClassicMessageEncoding::utf8, chinese_values(false)
	);
	static const auto traditional = builtin(
		"zh-TW", "en-US", NewClassicLanguageAssetProfile::chinese_traditional,
		NewClassicMessageEncoding::utf8, chinese_values(true)
	);
	switch(profile) {
	case NewClassicLanguageAssetProfile::chinese_simplified:
		return simplified;
	case NewClassicLanguageAssetProfile::chinese_traditional:
		return traditional;
	case NewClassicLanguageAssetProfile::japanese:''')

    # Keep credits inside Options instead of painting them on the title art.
    title = 'src/app/classic/op/classic_op_scene.cpp'
    replace(title, '''	if(patch_assets_ && !draw_title_credit()) {
		return false;
	}
''', '')
    options = 'src/app/classic/op/classic_op_options_scene.cpp'
    replace(options, '''			present::graphics_width - (box_left + box_option_width), box_height) ||
		!patch_assets_->menu_font.put_right(
			raster_, 638, 0, patch_assets_->messages().text(
				NewClassicMessageId::credit_project
			), 0U
		) || !patch_assets_->menu_font.put_right(
			raster_, 638, 16, patch_assets_->messages().text(
				NewClassicMessageId::credit_patch
			), 0U
		)) {''', '''			present::graphics_width - (box_left + box_option_width), box_height)) {''')
    # About reads the compiled catalog, not the localization JSON files.
    replace(options, '''constexpr std::array<NewClassicMessageId, 6U> credit_messages{{
	NewClassicMessageId::credits_project,
	NewClassicMessageId::credits_original,
	NewClassicMessageId::credits_patch,
	NewClassicMessageId::credits_patch_author,
	NewClassicMessageId::credits_port,
	NewClassicMessageId::credits_research,
}};
''', '')
    replace(options, '''	for(std::size_t index = 0U; index < credit_messages.size(); ++index) {
		const auto text = messages.text(credit_messages[index]);''',
            '''	const std::array<std::string_view, 6U> credit_messages{{
		messages.text(NewClassicMessageId::credits_project),
		messages.text(NewClassicMessageId::credits_original),
		"th98port © Christian Azinn",
		"All Rights Reserved",
		messages.text(NewClassicMessageId::credits_research),
		"Web: IxinorTyan",
	}};
	for(std::size_t index = 0U; index < credit_messages.size(); ++index) {
		const auto text = credit_messages[index];''')

    for scene, count in (('key_config', 4), ('joy_config', 3), ('device', 3)):
        replace(f'src/app/new_classic/input/new_classic_{scene}_scene.cpp',
                'patch_assets_->messages().text(', 'patch_assets_->messages(language_profile_).text(', count=count)
    practice = 'src/app/new_classic/new_classic_practice.cpp'
    practice_h = 'include/th03/app/new_classic/new_classic_practice.hpp'
    asset_arg = 'std::shared_ptr<const NewClassicReplayPatchAssets> patch_assets'
    language_arg = 'NewClassicLanguageAssetProfile language_profile'
    replace(practice_h, asset_arg + '\n', asset_arg + ',\n\t\t' + language_arg +
            ' = NewClassicLanguageAssetProfile::japanese\n')
    replace(practice_h, '\tpresent::Raster overlay_raster_{};',
            '\tNewClassicLanguageAssetProfile language_profile_;\n\tpresent::Raster overlay_raster_{};')
    replace(practice, asset_arg + '\n', asset_arg + ',\n\t' + language_arg + '\n')
    replace(practice, '\tpatch_assets_(std::move(patch_assets)),',
            '\tpatch_assets_(std::move(patch_assets)),\n\tlanguage_profile_(language_profile),')
    replace(practice, 'patch_assets_->messages();', 'patch_assets_->messages(language_profile_);')
    replace('src/app/classic/op/classic_op_session_backend.cpp',
            'selection_completion->resident(), patch_assets\n',
            'selection_completion->resident(), patch_assets,\n'
            '\t\t\t\tnew_classic_language_profile(config.language)\n')

    # Keep the original character portraits, slots, stats and cursor movement.
    # Only the name sheets and three stat-label regions get Unicode text.
    assets = 'include/th03/app/new_classic/content/new_classic_assets.hpp'
    replace(assets, '\t[[nodiscard]] bool has_unicode_font() const noexcept;',
            '''	[[nodiscard]] bool has_unicode_font() const noexcept;
	[[nodiscard]] auto unicode_glyph(char32_t scalar) const noexcept
	{
		return unicode_font_.glyph(scalar);
	}
	[[nodiscard]] const NewClassicUnicodeFont &unicode_font() const noexcept
	{
		return unicode_font_;
	}''')
    selection_h = 'src/app/classic/op/classic_op_selection_internal.hpp'
    selection = 'src/app/classic/op/classic_op_selection.cpp'
    replace(selection,
            '''	if(!prepared_->use_localized_stats) {
		if(!prepared_->generated_stat_labels) {
			return true;
		}
		// The English Patch's source "Charge SP" art begins four pixels''',
            '''	if(!prepared_->use_localized_stats && !prepared_->generated_stat_labels) {
		return true;
	}
	{
		// The source charge label begins four pixels''')
    replace(selection, '''		return present::cdg_put_8(
			raster_, left + localized_stat_left,''',
            '''	}
	if(!prepared_->use_localized_stats) {
		return present::cdg_put_8(
			raster_, left + localized_stat_left,''')
    replace(selection, '''				if(raster_.pixel(present::Page::zero, point) ==
					localized_stat_foreground && !raster_.clear({''',
            '''				if((prepared_->use_localized_stats || raster_.pixel(present::Page::zero, point) ==
					localized_stat_foreground) && !raster_.clear({''')
    replace(selection_h,
            '// Test-only presentation seam for experiments with non-asset text. Production\n'
            "// Character Select always retains its active locale's authenticated BFNT/CDG\n"
            '// sheets; future localizations must supply locale-specific assets instead.',
            '// Localized name and stat labels rendered over the source character-select art.')
    replace(selection_h, '\tconst NewClassicMenuFont *menu_font = nullptr;',
            '\tconst NewClassicMenuFont *menu_font = nullptr;\n'
            '\tstd::span<const std::u32string_view> unicode_names{};')
    replace(selection_h, 'const NewClassicCharacterSelectAssets *generated_assets = nullptr\n\t);\n'
            '\t~ClassicOpCharacterSelection() = default;',
            'const NewClassicCharacterSelectAssets *generated_assets = nullptr,\n'
            '\t\tconst ClassicOpSelectionLocalizedText *localized_text = nullptr\n\t);\n'
            '\t~ClassicOpCharacterSelection() = default;')
    replace(selection,
            '\tconst NewClassicCharacterSelectAssets *generated_assets\n)\n{\n\tconst auto expected_route',
            '\tconst NewClassicCharacterSelectAssets *generated_assets,\n'
            '\tconst ClassicOpSelectionLocalizedText *localized_text\n)\n{\n\tconst auto expected_route')
    replace(selection, 'retain_for_new_classic_practice, nullptr, generated_assets',
            'retain_for_new_classic_practice, localized_text, generated_assets')
    replace(selection, '\tif(!localized_text->font) {',
            '''	if(!localized_text->unicode_names.empty()) {
		for(std::size_t index = 0; index < destination.size(); ++index) {
			std::array<present::GraphicsTextGlyph8x16, 8> glyphs{};
			const auto name = localized_text->unicode_names[index];
			std::size_t count = 0;
			for(const auto scalar : name) {
				const auto glyph = localized_text->menu_font->unicode_glyph(scalar);
				if(!glyph || count == glyphs.size()) {
					return std::unexpected(selection_error(
						ClassicOpSelectionErrorCode::font_prepare_failed
					));
				}
				glyphs[count++] = {.rows = glyph->rows, .width = glyph->width};
			}
			auto prepared = present::prepare_graphics_glyphs_8x16(std::span(glyphs).first(count));
			if(!prepared) {
				return std::unexpected(selection_error(
					ClassicOpSelectionErrorCode::font_prepare_failed
				));
			}
			destination[index].emplace(std::move(*prepared));
		}
		return {};
	}
	if(!localized_text->font) {''')
    backend = 'src/app/classic/op/classic_op_session_backend.cpp'
    replace(backend, '\t\tauto created = ClassicOpCharacterSelection::create_from_op(',
            '''		static constexpr std::array<std::u32string_view, 9> simplified_names{
			U"博丽灵梦", U"魅魔", U"雾雨魔理沙", U"爱莲", U"小兔姬",
			U"卡娜·安娜贝拉尔", U"朝仓理香子", U"北白河千百合", U"冈崎梦美",
		};
		static constexpr std::array<std::u32string_view, 9> traditional_names{
			U"博麗靈夢", U"魅魔", U"霧雨魔理沙", U"愛蓮", U"小兔姬",
			U"卡娜·安娜貝拉爾", U"朝倉理香子", U"北白河千百合", U"岡崎夢美",
		};
		const auto language = config.language;
		const auto traditional = language == ClassicLanguage::chinese_traditional;
		const auto chinese = patch_assets &&
			(language == ClassicLanguage::chinese_simplified || traditional);
		ClassicOpSelectionLocalizedText localized{};
		if(chinese) {
			localized.menu_font = &patch_assets->menu_font;
			localized.unicode_names = traditional ? traditional_names : simplified_names;
			localized.stat_labels = {"速度", "威力", "蓄力"};
		}
		auto created = ClassicOpCharacterSelection::create_from_op(''')
    replace(backend, 'patch_assets->custom_character_select_assets.get() : nullptr\n\t\t);',
            'patch_assets->custom_character_select_assets.get() : nullptr,\n'
            '\t\t\tchinese ? &localized : nullptr\n\t\t);')
