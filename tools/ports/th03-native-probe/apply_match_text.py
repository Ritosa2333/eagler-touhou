"""Localize match-entry, replay patch pause, and score summary text."""
from pathlib import Path
from shutil import copyfile


def apply_match_text(root, replace):
    copyfile(Path(__file__).with_name('match-ui-text.hpp'), root / 'include/th03/eagler_match_ui.hpp')
    stage = 'src/app/classic/mainl/classic_mainl_stage.cpp'
    stage_h = 'src/app/classic/mainl/classic_mainl_stage_internal.hpp'
    backend = 'src/app/classic/op/classic_op_session_backend.cpp'
    pause = 'src/app/new_classic/new_classic_pause.cpp'
    pause_h = 'include/th03/app/new_classic/new_classic_pause.hpp'
    result = 'src/present/main_result.cpp'
    for path, anchor in (
        (stage, '#include "th03/assets/decode.hpp"'),
        (backend, '#include "th03/app/new_classic/new_classic_pause.hpp"'),
        (pause, '#include "th03/app/new_classic/content/new_classic_assets.hpp"'),
        (result, '#include "th03/present/main_static.hpp"'),
    ):
        replace(path, anchor, '#include "th03/eagler_match_ui.hpp"\n' + anchor)
    replace(backend, '\tbackend->font.emplace(std::move(*prepared_font));',
            '''	backend->font.emplace(std::move(*prepared_font));
	match_ui::font = backend->patch_assets ? &backend->patch_assets->menu_font : nullptr;''')

    replace(stage_h, '\t\tstd::optional<assets::PlanarCel4> stage_number{};',
            '\t\tstd::optional<assets::PlanarCel4> stage_number{};\n'
            '\t\tMainlStageBackground stage_background = MainlStageBackground::none;')
    replace(stage, '\tconst auto background_key = *background_entry;',
            '\tconst auto background_key = *background_entry;\n'
            '\tprepared->stage_background = background_key.stage_background;')
    replace(stage, '\tfor(std::size_t character = 0U; character < text.characters.size(); ++character) {',
            '''	if(match_ui::font && match_ui::chinese() && !prepared->entry.player_text_override) {
		prepared->entry.unicode_font = &match_ui::font->unicode_font();
		const auto &localized = match_ui::stage_characters();
		for(std::size_t index = 0; index < localized.size(); ++index) {
			auto &target = text.characters[index];
			target.title.assign(localized[index].title.begin(), localized[index].title.end());
			target.title_second.clear();
			target.name.assign(localized[index].name.begin(), localized[index].name.end());
			target.utf8 = true;
		}
	}
	for(std::size_t character = 0U; character < text.characters.size(); ++character) {''')
    replace(stage,
            '\t\tconst auto utf8 = prepared->entry.player_text_override &&\n\t\t\t(index < 3U ? first.utf8 : second.utf8);',
            '\t\tconst auto utf8 = index < 3U ? first.utf8 : second.utf8;')
    replace(stage, '''	) || !raster_.set_access_page(present::Page::zero) ||
		!present::cdg_put_8(
			raster_, 96, english ? 80 : 96, prepared_->portraits[0U]''',
            '''	) || !raster_.set_access_page(present::Page::zero)) {
		return false;
	}
	const bool localized_art = match_ui::font && (match_ui::chinese() ||
		match_ui::language == ClassicLanguage::japanese);
	if(localized_art) {
		match_ui::replace_stage_stamp(raster_, {48, 12, 544, 84}, {320, 46},
			match_ui::stage_heading(prepared_->stage_background, prepared_->entry.resident.story_stage + 1U));
	}
	if(!present::cdg_put_8(
			raster_, 96, english ? 80 : 96, prepared_->portraits[0U]''')
    replace(stage, '(prepared_->stage_number && !present::cdg_put_8(',
            '(!localized_art && prepared_->stage_number && !present::cdg_put_8(')
    replace(stage, '\tconst bool text_drawn = english ?',
            '''	const auto centered = [&](std::size_t index, std::int32_t center, std::int32_t top) {
		const auto &text = *prepared_->text[index];
		return present::graphics_text_put_8x16(raster_,
			{center - static_cast<std::int32_t>(text.pixel_width() / 2), top}, text, style);
	};
	const bool centered_chinese = match_ui::font && match_ui::chinese() &&
		!prepared_->entry.player_text_override;
	const bool text_drawn = centered_chinese ?
		(centered(0, 192, 292) && centered(1, 192, 308) &&
		 centered(3, 448, 292) && centered(4, 448, 308)) : english ?''')

    replace(pause_h, '\t) const;\n\n\t[[nodiscard]] NewClassicPauseChoice choice()',
            '\t);\n\n\t[[nodiscard]] NewClassicPauseChoice choice()')
    replace(pause_h, '\tstd::vector<present::ComposedPixel> pixels_{};',
            '''	std::vector<present::ComposedPixel> pixels_{};
	std::optional<std::array<NewClassicPauseNetplayText::Mask, 5U>> localized_rows_{};''')
    replace(pause, '\tpixels_(present::graphics_page_pixels)\n{}',
            '''	pixels_(present::graphics_page_pixels)
{
	if(!patch_assets_ || presentation_ != NewClassicPausePresentation::replay_patch ||
		match_ui::language == ClassicLanguage::japanese) {
		return;
	}
	const auto &labels = match_ui::pause_rows();
	const auto &font = patch_assets_->menu_font;
	present::Raster glyphs;
	localized_rows_.emplace();
	for(std::size_t row = 0; row < labels.size(); ++row) {
		const auto y = static_cast<std::int32_t>(row * present::ank_height);
		const auto x = row == 0 ? (256 - font.width(labels[row])) / 2 : 32;
		static_cast<void>(font.put(glyphs, x, y, labels[row], pause_vram_white));
		const auto pixels = glyphs.graphics(present::Page::zero);
		auto &mask = (*localized_rows_)[row];
		for(std::size_t dy = 0; dy < present::ank_height; ++dy) {
			for(std::size_t dx = 0; dx < NewClassicPauseNetplayText::width; ++dx) {
				mask[dy * NewClassicPauseNetplayText::width + dx] =
					pixels[(static_cast<std::size_t>(y) + dy) * present::graphics_width + dx] != 0;
			}
		}
	}
}''')
    replace(pause, '\tput_gaiji(\n\t\tpause_title_left,',
            '''	if(localized_rows_) {
		put_menu_text_mask(static_cast<std::int32_t>(pause_title_row * present::ank_height),
			(*localized_rows_)[0], pause_vram_cyan);
		for(std::size_t index = 0; index < 4U; ++index) {
			const auto selected = static_cast<NewClassicPauseChoice>(index) == choice_;
			const auto color = index == 2U && !save_enabled_ ? pause_vram_blue :
				(selected ? pause_vram_yellow : pause_vram_white);
			const auto row = pause_choice_first_row + index;
			if(selected) put_gaiji(pause_choice_mark_left, row, pause_gaiji_cursor, 1U, color);
			put_menu_text_mask(static_cast<std::int32_t>(row * present::ank_height),
				(*localized_rows_)[index + 1], color);
		}
		return;
	}
	put_gaiji(
		pause_title_left,''')
    replace(pause, '\tconst present::AnkGlyphProvider &ank\n) const\n{',
            '''	const present::AnkGlyphProvider &ank
)
{
	if(localized_rows_) {
		auto surface = present::compose_source_surface(output, base_raster, base_tram, ank);
		if(surface) *surface = compose_over(*surface);
		return surface;
	}''')

    replace(result, '''		const auto label = [&labels](MainResultLabel id) noexcept {
			return labels[static_cast<std::size_t>(id)];
		};''',
            '''		const auto put_label = [this, &labels](TramPoint at, MainResultLabel id) noexcept {
			const auto source = labels[static_cast<std::size_t>(id)];
			if((match_ui::font && match_ui::chinese()) ||
				match_ui::language == app::ClassicLanguage::english) {
				return match_ui::put_score_row(*tram_, at, id, source);
			}
			return put_cells(*tram_, at, source);
		};''')
    for row, label in ((8, 'max_combo'), (10, 'gauge_attack'), (12, 'boss_attack'),
                       (14, 'boss_attack_reversed'), (16, 'boss_panic'), (20, 'total'),
                       (18, 'player_remaining')):
        anchor = (f'put_cells(*tram_, {{tram_left, {row}}}, label(MainResultLabel::{label}))'
                  if row != 18 else '*tram_, {tram_left, 18}, label(MainResultLabel::player_remaining)')
        replace(result, anchor, f'put_label({{tram_left, {row}}}, MainResultLabel::{label})'
                if row != 18 else '{tram_left, 18}, MainResultLabel::player_remaining')
    replace(result, '''!put_cells(
				*tram_,
				{tram_left, 6},
				label((state.story_stage < 8U) ? MainResultLabel::winner_bonus :
					MainResultLabel::all_clear_bonus)
			) || (state.story_stage >= 8U && !put_cells(''',
            '''!put_label({tram_left, 6}, (state.story_stage < 8U) ?
				MainResultLabel::winner_bonus : MainResultLabel::all_clear_bonus
			) || (state.story_stage >= 8U && !put_label(''')
