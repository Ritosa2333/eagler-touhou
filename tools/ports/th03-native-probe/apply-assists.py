"""Apply the Eagler runtime adaptations to a pinned TH03 source copy."""
from pathlib import Path
from shutil import copyfile
import sys
from apply_ui_text import apply_ui_text
from apply_match_text import apply_match_text
from apply_runtime_font import apply_runtime_font
from apply_native_options import apply_native_options
from apply_web_menu import apply_menu
from apply_visual_effects import apply_visual_effects

root = Path(sys.argv[1])

def replace(path, old, new, count=1):
    file = root / path
    text = file.read_text(encoding='utf-8')
    if text.count(old) != count:
        raise SystemExit(f'Unexpected source at {path}')
    file.write_text(text.replace(old, new), encoding='utf-8', newline='\n')

# Native story selection. Chinese uses the original Japanese scene operations.
copyfile(Path(__file__).with_name('story-text.hpp'), root / 'include/th03/eagler_story_text.hpp')
copyfile(Path(__file__).with_name('runtime-font.hpp'), root / 'include/th03/eagler_runtime_font.hpp')
unicode_source = 'src/app/new_classic/content/new_classic_unicode.cpp'
replace(unicode_source, '#include <algorithm>',
        '#include "th03/eagler_runtime_font.hpp"\n\n#include <algorithm>')
replace(unicode_source, '''	const auto found = std::ranges::lower_bound(
		glyphs_, scalar, {}, &NewClassicUnicodeGlyph::scalar
	);
	return found != glyphs_.end() && found->scalar == scalar ?
		std::optional{*found} : std::nullopt;''',
        '	return th03::eagler_font::font.glyph(scalar);')
replace(unicode_source, 'return glyphs_.size();',
        'return th03::eagler_font::font.open() ? 1U : 0U;')
menu_assets = root / 'src/app/new_classic/content/new_classic_assets.cpp'
menu_source = menu_assets.read_text(encoding='utf-8')
old_font_start = menu_source.index('\t\t{\n\t\t\tconst auto unicode_path =')
old_font_end = menu_source.index('\t\t{\n\t\t\tauto character_select', old_font_start)
old_font = menu_source[old_font_start:old_font_end]
replace('src/app/new_classic/content/new_classic_assets.cpp', old_font,
        '''		if(!result.menu_font.has_unicode_font()) {
			return std::unexpected(error(NewClassicAssetsErrorCode::unicode_font_shape));
		}
''')
replace('src/app/new_classic/content/new_classic_assets.cpp',
        'constexpr std::string_view unicode_font_filename = "T3UFN001.BIN";\n', '')
apply_runtime_font(root, replace)
replace('include/th03/app/classic/persistence/classic_config.hpp',
        '\tspanish_test,', '\tspanish_test,\n\tchinese_simplified,\n\tchinese_traditional,')
replace('include/th03/app/classic/persistence/classic_config.hpp',
        'return language != ClassicLanguage::japanese;',
        'return language == ClassicLanguage::english || language == ClassicLanguage::spanish_test;')
replace('include/th03/app/classic/persistence/classic_config.hpp',
        'static_cast<std::uint8_t>(ClassicLanguage::spanish_test);',
        'static_cast<std::uint8_t>(ClassicLanguage::chinese_traditional);')
apply_ui_text(root, replace)
apply_match_text(root, replace)

title_scene = 'src/app/classic/op/classic_op_scene.cpp'
# This page already uses the same stock labels for all four game languages.
# Restore their artwork independently of the language used inside the game.
replace(title_scene, 'shadow, clip\n', 'shadow, clip, true\n')
replace(title_scene, 'text(replay_patch_menu_labels[row]),\n\t\t\t\tcolor',
        'text(replay_patch_menu_labels[row]),\n\t\t\t\tcolor, true')

# Room selection keeps the native curves, CDG portraits, stats and cursors.
# The web driver supplies the two seats on confirmed ticks only.
copyfile(Path(__file__).with_name('room-selection.hpp'), root / 'include/th03/room_selection.hpp')
selection = 'src/app/classic/op/classic_op_selection.cpp'
replace(selection, 'namespace th03::app {', '#include "th03/room_selection.hpp"\nnamespace th03::app {')
replace(selection, 'const auto left = static_cast<std::int32_t>((player == 0U) ? 240 : 368);',
        'const auto left = room_selection::active ? room_selection::seats[player].x : ((player == 0U) ? 240 : 368);')
replace(selection, 'const auto top = static_cast<std::int32_t>(128 + (selection_[player] * 20U));',
        'const auto top = room_selection::active ? room_selection::seats[player].y : static_cast<int>(128 + selection_[player] * 20);')
replace(selection, 'bool ClassicOpCharacterSelection::draw_portrait(std::size_t player) noexcept\n{',
        'bool ClassicOpCharacterSelection::draw_portrait(std::size_t player) noexcept\n{\n'
        '    if(room_selection::active && room_selection::seats[player].hide_portrait) return true;')
replace(selection, 'return draw_names() && draw_extra(0U)', 'return (room_selection::active || (th03_fast_room_selection && mode_ == ClassicOpSelectionMode::vs_1p_2p) || draw_names()) && draw_extra(0U)')
replace(selection, 'sampled_input_ = input;\n\t\tresume_point_ = ResumePoint::after_players;',
        '''if(room_selection::active) {
            if(room_selection::ready) {
                if(!finish_selected()) return std::unexpected(selection_error(ClassicOpSelectionErrorCode::draw_failed));
            } else {
                frame_wait_remaining_ = 1U;
                phase_ = ClassicOpSelectionPhase::frame_wait;
            }
            return tick(ClassicOpSelectionBoundary::input_poll, true, true, false, resident_changed_this_advance_);
        }
        sampled_input_ = input;
        resume_point_ = ResumePoint::after_players;''')
replace(selection, 'if(confirmed_[0U] && confirmed_[1U]) {\n\t\t++fade_counter_;',
        'if(!room_selection::active && confirmed_[0U] && confirmed_[1U]) {\n\t\t++fade_counter_;')
replace(selection, 'if(delay_elapsed_ >= target) {', 'if(room_selection::active || delay_elapsed_ >= target) {')

# PODD.CFG v9 uses the formerly reserved high nibble at byte 19 for Chinese.
# Keep v8 output for the upstream languages and leave YUME.CFG unchanged.
settings_codec = 'src/app/new_classic/persistence/new_classic_settings.cpp'
replace(settings_codec, 'constexpr std::array<std::byte, 8U> magic_v8{',
        '''constexpr auto story_settings_version = std::uint16_t{9};
constexpr std::array<std::byte, 8U> magic_v9{
	std::byte{'T'}, std::byte{'3'}, std::byte{'N'}, std::byte{'S'},
	std::byte{'E'}, std::byte{'T'}, std::byte{'0'}, std::byte{'9'},
};
constexpr std::array<std::byte, 8U> magic_v8{''')
replace(settings_codec, 'static_cast<std::uint8_t>(ClassicLanguage::spanish_test))',
        'static_cast<std::uint8_t>(ClassicLanguage::chinese_traditional))')
replace(settings_codec, '\tconst auto &expected_magic = legacy_v1 ? magic_v1 :',
        '''	const bool story_version = bytes.size() == new_classic_settings_file_bytes &&
		std::equal(magic_v9.begin(), magic_v9.end(), bytes.begin());
	const auto &expected_magic = story_version ? magic_v9 : legacy_v1 ? magic_v1 :''')
replace(settings_codec, '(legacy_v7 ? 7U : new_classic_settings_format_version)',
        '(legacy_v7 ? 7U : (story_version ? story_settings_version : new_classic_settings_format_version))')
replace(settings_codec, '\tif((byte(bytes[19U]) & 0xF0U) != 0U) {',
        '''	const auto story_locale = static_cast<unsigned>(byte(bytes[19U])) >> 4U;
	if(story_version ? (story_locale < 1U || story_locale > 2U) : story_locale != 0U) {''')
replace(settings_codec, '\t\t\t.language = (!legacy_v1',
        '''			.language = story_version ?
				(story_locale == 1U ? ClassicLanguage::chinese_simplified :
					ClassicLanguage::chinese_traditional) : (!legacy_v1''')
replace(settings_codec,
        '\tstd::copy(magic_v8.begin(), magic_v8.end(), bytes.begin());\n'
        '\tput_u16(bytes, 8U, new_classic_settings_format_version);',
        '''	const auto story_locale = settings.options.language == ClassicLanguage::chinese_simplified ? 1U :
		(settings.options.language == ClassicLanguage::chinese_traditional ? 2U : 0U);
	const auto &magic = story_locale ? magic_v9 : magic_v8;
	std::copy(magic.begin(), magic.end(), bytes.begin());
	put_u16(bytes, 8U, story_locale ? story_settings_version : new_classic_settings_format_version);''')
replace(settings_codec, '(static_cast<std::uint8_t>(settings.window.filtering) << 2U)',
        '(static_cast<unsigned>(settings.window.filtering) << 2U) | (story_locale << 4U)')
apply_native_options(root, replace)
apply_visual_effects(root, replace)

replace('src/app/classic/op/classic_op_session_backend.cpp',
        '#include "th03/app/new_classic/new_classic_pause.hpp"',
        '#include "th03/eagler_story_text.hpp"\n#include "th03/app/new_classic/new_classic_pause.hpp"')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '''		return language_content.apply_language_profile(
			*loader, patch_assets, language
		);''',
        '''		auto applied = language_content.apply_language_profile(
			*loader, patch_assets, language
		);
		if(applied) {
			th03::eagler_story::select(language);
			th03::match_ui::language = language;
		}
		return applied;''')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '\t\tenglish_resources = std::move(*overlay).release_members();',
        '''		english_resources = std::move(*overlay).release_members();
		// Keep the original stamped entry plates in PvP. English names and
		// winner dialogue still come from the same profiles as local play.
		if(runner_request && runner_request->th03_direct_versus) {
			std::erase_if(english_resources, [](const auto &asset) {
				return asset.first.starts_with("STNX");
			});
		}''')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '''	if(classic_language_uses_english_assets(config.language) &&
		english_resources.empty()) {''',
        '''	if(runner_request && runner_request->th03_room_language) {
		config.language = *runner_request->th03_room_language;
	}
	if((classic_language_uses_english_assets(config.language) && english_resources.empty()) ||
		(th03::eagler_story::is_chinese(config.language) &&
			!th03::eagler_story::available(config.language))) {''')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '\tauto shared_loader = std::shared_ptr<MainResourceLoader>(std::move(loader));',
        '\tth03::match_ui::language = config.language;\n'
        '\tauto shared_loader = std::shared_ptr<MainResourceLoader>(std::move(loader));')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        'if(classic_language_uses_english_assets(config.language)) {',
        'if(config.language != ClassicLanguage::japanese) {')
replace('src/app/classic/op/classic_op_language_content.cpp',
        '#include "classic/op/classic_op_language_content_internal.hpp"',
        '#include "classic/op/classic_op_language_content_internal.hpp"\n#include "th03/eagler_story_text.hpp"')
replace('src/app/classic/op/classic_op_language_content.cpp',
        'if((language == ClassicLanguage::japanese) == japanese)',
        'if(classic_language_uses_english_assets(language) != japanese)')
replace('src/app/classic/op/classic_op_language_content.cpp',
        'if(!patch_assets || !patch_assets->custom_cutscene_text)',
        'if(th03::eagler_story::is_chinese(language) || !patch_assets || !patch_assets->custom_cutscene_text)')

options_scene = 'src/app/classic/op/classic_op_options_scene.cpp'
replace(options_scene, '#include "th03/assets/decode.hpp"',
        '#include "th03/assets/decode.hpp"\n#include "th03/eagler_story_text.hpp"')
replace(options_scene,
        '''		} else {
			value = messages.text(NewClassicMessageId::value_spanish_test);''',
        '''		} else if(config_.language == ClassicLanguage::chinese_simplified) {
			value = "简体中文";
		} else if(config_.language == ClassicLanguage::chinese_traditional) {
			value = "繁體中文";
		} else {
			value = messages.text(NewClassicMessageId::value_spanish_test);''')
replace(options_scene,
        '''		if(patch_assets_ && language_available_) {
			config_.language = static_cast<ClassicLanguage>(ring_step(
				static_cast<std::uint8_t>(config_.language), direction, 2U
			));
			config_changed = true;
		}''',
        '''		if(patch_assets_) {
			std::array choices{ClassicLanguage::japanese, ClassicLanguage::english,
				ClassicLanguage::chinese_simplified, ClassicLanguage::chinese_traditional};
			const auto end = std::remove_if(choices.begin(), choices.end(), [&](auto language) {
				if(language == ClassicLanguage::japanese) return false;
				if(language == ClassicLanguage::english) return !language_available_;
				return !th03::eagler_story::available(language);
			});
			const auto current = std::find(choices.begin(), end, config_.language);
			const auto next = ring_step(
				current == end ? 0U : static_cast<std::uint8_t>(current - choices.begin()),
				direction, static_cast<std::uint8_t>(end - choices.begin() - 1)
			);
			config_changed = config_.language != choices[next];
			config_.language = choices[next];
		}''')
replace('include/th03/present/cutscene_script.hpp',
        '#include <expected>', '#include <expected>\n#include <optional>')
replace('include/th03/present/cutscene_script.hpp',
        '\t[[nodiscard]] friend constexpr bool operator==(\n\t\tconst CutsceneDrawGlyph &',
        '\tstd::optional<std::array<std::uint16_t, 16>> th03_bitmap{};\n\n'
        '\t[[nodiscard]] friend constexpr bool operator==(\n\t\tconst CutsceneDrawGlyph &')
replace('src/app/classic/scenes/classic_cutscene_scene_internal.hpp',
        'struct Prepared final {\n\t\tMainlCutsceneResourceRequest',
        'struct Prepared final {\n'
        '\t\tconst th03::eagler_story::Script *bitmap_script = nullptr;\n'
        '\t\tMainlCutsceneResourceRequest')
replace('src/app/classic/scenes/classic_cutscene_scene_internal.hpp',
        '#include <array>', '#include <array>\n#include "th03/eagler_story_text.hpp"')
replace('src/app/classic/scenes/classic_cutscene_scene.cpp',
        '\tif(localized_text) {\n\t\tconst auto script_value',
        '''	const auto script_index = static_cast<std::size_t>(script_key.cutscene_script) - 1U;
	const auto *bitmap = th03::eagler_story::script(script_index);
	if(bitmap && bitmap->source == main_resource_fnv1a64(script_bytes)) {
		prepared->bitmap_script = bitmap;
	}
	if(localized_text) {
		const auto script_value''')
replace('src/app/classic/scenes/classic_cutscene_scene.cpp',
        '\t\t\t}\n\t\t}\n\t\tif(std::holds_alternative<present::CutsceneFinish>(',
        '''			} else if(const auto *bitmap = prepared_->bitmap_script) {
				if(localized_glyph_index_ >= bitmap->count) {
					return std::unexpected(localized_error());
				}
				std::array<std::uint16_t, 16> rows;
				if(th03::eagler_story::script_glyph(*bitmap, localized_glyph_index_++, rows)) {
					glyph->th03_bitmap = rows;
				}
			}
		}
		if(std::holds_alternative<present::CutsceneFinish>(batch->storage[index]) &&
			prepared_->bitmap_script && prepared_->localized_glyphs.empty() &&
			localized_glyph_index_ != prepared_->bitmap_script->count) {
			return std::unexpected(localized_error());
		}
		if(std::holds_alternative<present::CutsceneFinish>(''')
replace('src/present/cutscene_raster.cpp',
        '''	const auto prepared = prepare_graphics_text_8x16(
		std::span<const std::uint8_t>(operation.shift_jis),''',
        '''	const auto prepared = operation.th03_bitmap ?
		prepare_graphics_glyphs_8x16(std::array{GraphicsTextGlyph8x16{*operation.th03_bitmap, 16}}) :
		prepare_graphics_text_8x16(
		std::span<const std::uint8_t>(operation.shift_jis),''')
replace('src/app/classic/mainl/classic_mainl_win.cpp',
        '#include "th03/assets/decode.hpp"', '#include "th03/assets/decode.hpp"\n#include "th03/eagler_story_text.hpp"')
replace('src/app/classic/mainl/classic_mainl_win.cpp',
        '\t\t\t\tif(localized_text) {',
        '''				if(th03::eagler_story::active) {
					const auto character = static_cast<std::size_t>(winner->character) -
						static_cast<std::size_t>(MainCharacter::reimu);
					auto localized = th03::eagler_story::prepare_quote(character, block, line);
					if(!localized) return std::unexpected(text_error(localized.error()));
					prepared->message[line].emplace(std::move(*localized));
				} else if(localized_text) {''')

replace('src/audio/pmd_opna.cpp', '''		for(std::uint32_t elapsed = 0U; elapsed < clocks_per_sample; ++elapsed) {
			++chip_clocks;''', '''		const auto end_clock = chip_clocks + clocks_per_sample;
		while(chip_clocks < end_clock) {
			// Only timer IRQs can change state between sample boundaries.
			auto next_clock = end_clock;
			for(const auto deadline : timer_deadlines) {
				if(deadline >= 0) {
					next_clock = std::min(next_clock, static_cast<std::uint64_t>(deadline));
				}
			}
			// Re-read each timer in hardware order: its callback can change
			// either deadline, including scheduling work for the next clock.
			chip_clocks = std::max(chip_clocks + 1U, next_clock);''')

# Attribute a dispatched shot to the request that won the native scheduler.
# The web audio bridge consumes the cue byte as host-only metadata for SFX.
replace('src/app/main/main_process.cpp', 'namespace th03::app {', '''extern "C" { int th03_capture_shot_owner = 0, th03_shot_owner = 0; }
namespace th03::app {''')
replace('src/app/main/main_process.cpp', 'void dispatch_effect(std::uint8_t effect_id) noexcept',
        'void dispatch_effect(std::uint8_t effect_id, int shot_owner = 0) noexcept')
replace('src/app/main/main_process.cpp', '.type = ClassicAudioCommandType::dispatch_effect,',
        '.type = ClassicAudioCommandType::dispatch_effect,\n\t\t\t.cue = static_cast<ClassicMusicCue>(shot_owner),')
replace('src/app/main/main_process.cpp', '''		if(!feedback_scheduler.request(policy.effect_id)) {
			audio_feedback_failed = true;
		}''', '''		const auto accepted = feedback_scheduler.request(policy.effect_id);
		if(!accepted) {
			audio_feedback_failed = true;
		} else if(*accepted) {
			th03_shot_owner = th03_capture_shot_owner &&
				request.site == MainFeedbackCueSite::shot_fired && request.player
				? 1 + static_cast<int>(*request.player) : 0;
		}''')
replace('src/app/main/main_process.cpp', 'dispatch_effect(effect->effect_id);',
        'dispatch_effect(effect->effect_id, effect->effect_id == 1U ? th03_shot_owner : 0);')
replace('src/app/main/main_process.cpp', '''		if(const auto effect = feedback_scheduler.update()) {
			dispatch_effect(effect->effect_id, effect->effect_id == 1U ? th03_shot_owner : 0);
		}''', '''		if(const auto effect = feedback_scheduler.update()) {
			dispatch_effect(effect->effect_id, effect->effect_id == 1U ? th03_shot_owner : 0);
		}
		th03_shot_owner = 0;''')

# Navigation belongs in the frame that accepts it, not the following
# three-VBlank selection frame. Preserve confirmation, exit and page timing
# so replay inputs are still sampled at the same points.
selection = 'src/app/classic/op/classic_op_selection.cpp'
replace(selection, 'namespace th03::app {',
        'extern "C" { bool th03_fast_room_selection = false, th03_live_navigation = false; }\n\nnamespace th03::app {')
replace(selection, '''		delay_elapsed_ = 1U;
		phase_ = ClassicOpSelectionPhase::initial_delay;''', '''		if(th03_fast_room_selection && mode_ == ClassicOpSelectionMode::vs_1p_2p) {
			// Publish the opening page before the first input poll.
			if(!draw_frame() || !publish_frame()) {
				fail();
				return std::unexpected(selection_error(
					ClassicOpSelectionErrorCode::draw_failed
				));
			}
			return tick(ClassicOpSelectionBoundary::vsync, true, false, true, true);
		}
		delay_elapsed_ = 1U;
		phase_ = ClassicOpSelectionPhase::initial_delay;''')
replace('src/app/classic/op/classic_op_selection_internal.hpp',
        '\t[[nodiscard]] std::array<bool, 2U> confirmed() const noexcept;',
        '\t[[nodiscard]] std::array<bool, 2U> confirmed() const noexcept;\n'
        '\t[[nodiscard]] int th03_selection_state() const noexcept;\n'
        '\tbool th03_render_selection(unsigned state) noexcept;\n'
        '\tbool th03_preview_row(unsigned seat, unsigned row, int x, int y) noexcept;\n'
        '\tbool redraw_selection(bool both_pages) noexcept;\n'
        '\tstd::array<std::uint16_t, 2> last_direction_{};')
replace(selection, 'ClassicOpSelectionInput ClassicOpSelectionTestAccess::normalize_input(', '''int ClassicOpCharacterSelection::th03_selection_state() const noexcept
{
	if(th03_fast_room_selection && phase_ == ClassicOpSelectionPhase::initial_blank) return -1;
	return selection_[0] | (selection_[1] << 4) |
		(confirmed_[0] << 8) | (confirmed_[1] << 9) |
		((palette_[0] == MainPaletteVariant::second) << 10) |
		((palette_[1] == MainPaletteVariant::second) << 11);
}

bool ClassicOpCharacterSelection::th03_render_selection(unsigned state) noexcept
{
	if(state > 0x1fffU || (state & 15U) >= available_character_count_ ||
		((state >> 4U) & 15U) >= available_character_count_) return false;
	for(unsigned seat = 0; seat < 2; ++seat) {
		selection_[seat] = (state >> (seat * 4)) & 15U;
		confirmed_[seat] = (state & (256U << seat)) != 0;
		palette_[seat] = (state & (1024U << seat)) ? MainPaletteVariant::second : MainPaletteVariant::first;
		resident_.paletted_character[seat] = static_cast<std::int8_t>(paletted_value(selection_[seat], palette_[seat]));
	}
	if(confirmed_[0] && confirmed_[1]) {
		// Follow the selector's normal fade, or start at the splash if
		// the viewer joined after the host had already left selection.
		fade_counter_ = (state & 0x1000U) ? 33U : 0U;
	}
	// Redraw the hidden page with this snapshot before the next page flip.
	phase_ = ClassicOpSelectionPhase::draw_and_input;
	raster_.set_palette_tone(100);
	raster_.apply_pending_palette();
	const auto access = raster_.access_page();
	const auto drawn = raster_.set_access_page(raster_.shown_page()) && draw_frame();
	return raster_.set_access_page(access) && drawn;
}

ClassicOpSelectionInput ClassicOpSelectionTestAccess::normalize_input(''')
# Refresh the cursor and portrait without ticking curves, RNG or confirmation.
replace(selection, 'bool ClassicOpCharacterSelection::draw_frame() noexcept', '''
bool ClassicOpCharacterSelection::redraw_selection(bool both_pages) noexcept
{
    const auto access = raster_.access_page();
    const auto cycle = carry_.curve_cycle;
    bool ok = raster_.set_access_page(raster_.shown_page()) && draw_frame();
    carry_.curve_cycle = cycle;
    ok = raster_.set_access_page(access) && ok;
    if(ok && both_pages && access != raster_.shown_page()) ok = draw_frame();
    carry_.curve_cycle = cycle;
    return ok;
}

bool ClassicOpCharacterSelection::th03_preview_row(unsigned seat, unsigned row, int x, int y) noexcept
{
    if(!room_selection::active || seat >= 2 || row >= available_character_count_) return false;
    const auto original = selection_[seat];
    const auto saved = room_selection::seats[seat];
    selection_[seat] = static_cast<std::uint8_t>(row);
    room_selection::seats[seat].x = x;
    room_selection::seats[seat].y = y;
    room_selection::seats[seat].hide_portrait = y == 108;
    const bool ok = redraw_selection(false);
    room_selection::seats[seat] = saved;
    selection_[seat] = original;
    return ok;
}

bool ClassicOpCharacterSelection::draw_frame() noexcept''')
# Solo records per-tick navigation only in new recordings. Keep the original
# input cadence for old tapes, page flips, confirmation, and the CPU handoff.
replace(selection, '''	page_flipped_this_advance_ = false;
	switch(phase_) {''','''	page_flipped_this_advance_ = false;
    if(th03_live_navigation && !practice_resume_release_lock_ &&
       (phase_ == ClassicOpSelectionPhase::draw_and_input || phase_ == ClassicOpSelectionPhase::frame_wait)) {
        const auto before = selection_;
        for(std::size_t p = 0; p < 2; ++p) {
            auto &word = mode_ == ClassicOpSelectionMode::vs_1p_2p ?
                (p == 0 ? input.player_one : input.player_two) : input.single_player;
            if(mode_ != ClassicOpSelectionMode::vs_1p_2p && p != active_player_) continue;
            const auto direction = word & (input_up | input_down);
            const auto edge = direction & ~last_direction_[p];
            last_direction_[p] = static_cast<std::uint16_t>(direction);
            if(!confirmed_[p] && !carry_.input_locked[p]) {
                if(edge & input_up) selection_[p] = ring_selection_up(selection_[p], available_character_count_);
                if(edge & input_down) selection_[p] = ring_selection_down(selection_[p], available_character_count_);
            }
            word &= ~(input_up | input_down);
        }
        if(selection_ != before && !redraw_selection(phase_ == ClassicOpSelectionPhase::frame_wait))
            return std::unexpected(selection_error(ClassicOpSelectionErrorCode::draw_failed));
    }
	switch(phase_) {''')
replace(selection, '''	case ClassicOpSelectionPhase::draw_and_input:
		if(!draw_frame()) {''', '''	case ClassicOpSelectionPhase::draw_and_input: {
		if(room_selection::active) {
            for(std::size_t i = 0; i < 2; ++i) {
                const auto &seat = room_selection::seats[i];
                selection_[i] = seat.character;
                confirmed_[i] = seat.locked;
                palette_[i] = seat.alternate ? MainPaletteVariant::second : MainPaletteVariant::first;
                if(room_selection::ready)
                    resident_.paletted_character[i] = static_cast<std::int8_t>(paletted_value(selection_[i], palette_[i]));
            }
        }
		const auto buttons = input.single_player | input.player_one | input.player_two;
		const bool navigation = (buttons & (input_up | input_down)) != 0U &&
			(buttons & (input_shot | input_bomb | input_cancel)) == 0U &&
			fade_counter_ <= 32U;
		if(!navigation && !draw_frame()) {''')
replace(selection, '		if(!process_sample()) {',
        '		if(!process_sample() || (navigation && !draw_frame())) {')
replace(selection, '''	case ClassicOpSelectionPhase::confirm_white_in:
		if(!confirmation_vsync()) {''', '''	}
	case ClassicOpSelectionPhase::confirm_white_in:
		if(!confirmation_vsync()) {''')

# PMD's song-driven SSG percussion writes its envelope straight to the chip,
# outside the music volume path. Mute that output on the timing-only music
# carrier without changing its sequencing or the separate FM game effects.
pmd_driver = 'third_party/98fmplayer/fmdriver/fmdriver_pmd.c'
replace(pmd_driver, '  work->opna_writereg(work, 0x0a, ssgeff->env_level);',
        '  work->opna_writereg(work, 0x0a, pmd->user_music_percent ? ssgeff->env_level : 0);')

# In silent spectator catch-up, keep PMD timers (including scene music
# waits) running, without synthesizing and resampling inaudible waveforms.
replace('src/audio/pmd_opna.cpp', '''	void render_one(PmdOpnaStereoSample &sample) noexcept
	{
		const auto end_clock = chip_clocks + clocks_per_sample;''',
        '''	void advance_clocks(std::uint64_t clocks) noexcept
	{
		const auto end_clock = chip_clocks + clocks;''')
replace('src/audio/pmd_opna.cpp', '\n\t\tymfm::ym2608::output_data generated;', '''
	}

	void render_one(PmdOpnaStereoSample &sample) noexcept
	{
		advance_clocks(clocks_per_sample);
		ymfm::ym2608::output_data generated;''')
replace('include/th03/audio/pmd_opna.hpp', '\tvoid stop_effect() noexcept;',
        '\tvoid stop_effect() noexcept;\n\tvoid advance_silent(std::size_t frames) noexcept;')
replace('src/audio/pmd_opna.cpp', 'void PmdOpnaEngine::stop_effect() noexcept', '''void PmdOpnaEngine::advance_silent(std::size_t frames) noexcept
{
	if(!impl_->active_pmd) return;
	impl_->advance_clocks(static_cast<std::uint64_t>(frames) * impl_->clocks_per_sample);
	impl_->samples_rendered += frames;
}

void PmdOpnaEngine::stop_effect() noexcept''')
replace('include/th03/app/classic/classic_audio_session.hpp', 'advance_tick();',
        'advance_tick(bool audible = true);\n\t[[nodiscard]] bool effect_active() const noexcept;')
classic_audio = 'src/app/classic/classic_audio_session.cpp'
replace(classic_audio, 'ClassicAudioSession::advance_tick()', 'ClassicAudioSession::advance_tick(bool audible)')
replace(classic_audio, '\tstd::size_t remaining = frames;', '''	if(!audible && impl_->bgm_mode != ClassicBgmMode::midi) {
		impl_->engine.advance_silent(frames);
		impl_->resampler.reset();
		impl_->native_fraction = next_fraction;
		return ClassicAudioTick{.tick_index = impl_->tick++, .native_frames = frames,
			.effect_started = started, .status = status()};
	}
	std::size_t remaining = frames;''')
replace(classic_audio, 'ClassicAudioStatus ClassicAudioSession::status() const noexcept',
        '''bool ClassicAudioSession::effect_active() const noexcept
{
	return impl_->engine.status().active_effect.has_value();
}

ClassicAudioStatus ClassicAudioSession::status() const noexcept''')

# fireball_add() uses this counter before the frame footer increments it.
# The result banner reuses it as an animation timer.
replace('src/core/frame.cpp', 'state.round_frame++;',
        '''th03_logic_frame = state.defeat_flag == DefeatFlag::none
        ? static_cast<int>(state.round_or_result_frame) : -1;
    state.round_frame++;''')
replace('src/core/frame.cpp', 'namespace th03::detail {', '''extern "C" {
int th03_assist_focus = 0;
int th03_assist_focus_p2 = 0;
int th03_touch_active[2] = {};
int th03_touch_unlimited[2] = {};
int th03_touch_x[2] = {};
int th03_touch_y[2] = {};
int th03_assist_x = -1;
int th03_assist_y = -1;
int th03_assist_x2 = -1;
int th03_assist_y2 = -1;
unsigned th03_assist_seen = 0;
int th03_logic_frame = -1;
int th03_netplay_paused = 0;
int th03_surrender_request = 0;
int th03_surrender_allowed = 0;
int th03_room_short_knockback = 0;
int th03_semantic_speculative = 0;
int th03_semantic_boundary = 0;
int th03_assist_charge = 0;
int th03_charge_enabled = 0;
int th03_charge_mode[2] = {};
int th03_charge_input[2][4] = {};
int th03_charge_output[2][4] = {};
int th03_charge_reset[2] = {};
int th03_charge_suppress = 0;
int th03_charge_overflow = 0;
}

namespace th03::detail {''')
replace('src/core/frame.cpp', '''	for(std::uint8_t player_id = 0U; player_id < player_count; ++player_id) {
		if(state.players[player_id].is_cpu != 0U) {
			player_update_cpu(state, player_id, observer, ruleset);''', '''	th03_surrender_allowed = state.game_mode == game_mode_vs_1p_2p &&
		state.players[0].is_cpu == 0U && state.players[1].is_cpu == 0U &&
		state.defeat_flag == DefeatFlag::none && state.players[0].lose_anim_time == 0U && state.players[1].lose_anim_time == 0U;
	if(th03_surrender_request && th03_surrender_allowed) {
		const auto loser = static_cast<std::uint8_t>((th03_surrender_request - 1) & 1);
		const auto winner = static_cast<std::uint8_t>(1U - loser);
		auto &player = state.players[loser];
		player.halfhearts = 0U; player.lose_anim_time = 0xffU;
		state.last_fatal_player = loser; state.winner = static_cast<std::int8_t>(winner);
		if(th03_surrender_request > 2) state.players[winner].rounds_won = 2U;
		else ++state.players[winner].rounds_won;
		state.defeat_flag = DefeatFlag::banner; state.round_or_result_frame = 0U;
		if(observer != nullptr) {
			observer->main_hud_player_value_changed(MainHudPlayerValueChanged{.player = static_cast<PlayerId>(loser), .kind = MainHudPlayerValueKind::halfhearts, .value_after = 0U});
			observer->main_hud_player_value_changed(MainHudPlayerValueChanged{.player = static_cast<PlayerId>(winner), .kind = MainHudPlayerValueKind::rounds_won, .value_after = state.players[winner].rounds_won});
		}
		th03_surrender_allowed = 0;
	}
	th03_surrender_request = 0;
	for(std::uint8_t player_id = 0U; player_id < player_count; ++player_id) {
		if(state.players[player_id].is_cpu != 0U) {
			player_update_cpu(state, player_id, observer, ruleset);''')
replace('src/core/frame/player_movement.inl',
        'std::int8_t move_human(PlayerState &player, std::uint16_t live_input) noexcept',
        'std::int8_t move_human(PlayerState &player, std::uint16_t live_input, bool focus) noexcept')
replace('src/core/frame/player_movement.inl',
        '\t\tif(result == MoveResult::valid) {\n\t\t\tapply_velocity(player, velocity);',
        '\t\tif(result == MoveResult::valid) {\n\t\t\tif(focus) { velocity.x = exact::arithmetic_shift_right(velocity.x, 1U); velocity.y = exact::arithmetic_shift_right(velocity.y, 1U); }\n\t\t\tapply_velocity(player, velocity);')
# A predicted lethal collision hides the player immediately and clears the
# field on the following tick. Reject that first frame via the snapshot
# boundary; the original collision runs unchanged once inputs are confirmed.
replace('src/core/frame/player_collision.inl',
        '\t\t\tplayer.lose_anim_time = 0x30U;',
        '\t\t\tif(th03_semantic_speculative) th03_semantic_boundary = 1;\n'
        '\t\t\tplayer.lose_anim_time = 0x30U;')
replace('src/core/frame/player_collision.inl',
        'std::optional<std::int8_t> player_knockback_update(',
        '''// Only legacy recordings and spectator streams marked shortKnockback
// allow steering after four ticks. Live matches use the original timers.
bool th03_can_steer_after_hit(const DeterministicState &state, std::uint8_t seat) noexcept
{
	const auto &player = state.players[seat];
	return th03_room_short_knockback && state.game_mode == game_mode_vs_1p_2p &&
		player.is_cpu == 0U && player.knockback_active &&
		player.knockback_time <= knockback_frames - 4U;
}

std::optional<std::int8_t> player_knockback_update(''')
replace('src/core/frame/player_collision.inl',
        '\tif(player.knockback_time > 0x20U) {',
        '\tif(player.knockback_time > 0x20U && !th03_can_steer_after_hit(state, player_id)) {')
replace('src/core/frame/player_collision.inl',
        '''	if(player.move_lock_time != 0U) {
		player.move_lock_time--;
	} else {
		final_velocity_x_write = move_human(player, live_input);''',
        '''	const bool movement_locked = player.move_lock_time != 0U &&
		!th03_can_steer_after_hit(state, player_id);
	if(player.move_lock_time != 0U) player.move_lock_time--;
	if(!movement_locked) {
		final_velocity_x_write = move_human(player, live_input);''')
replace('src/core/frame/player_collision.inl',
        '\t\tfinal_velocity_x_write = move_human(player, live_input);',
        '''\t\tconst bool assist = state.players[player_id].is_cpu == 0U &&
\t\t\t((player_id == 0U && (state.game_mode == game_mode_story || state.game_mode == game_mode_vs_1p_cpu)) || state.game_mode == game_mode_vs_1p_2p) &&
\t\t\tstate.defeat_flag == DefeatFlag::none && player.lose_anim_time == 0U;
\t\tconst bool focus = assist && (player_id == 0U ? th03_assist_focus : th03_assist_focus_p2) != 0;
\t\tif(assist && th03_touch_active[player_id]) {
\t\t\tint &dx = th03_touch_x[player_id], &dy = th03_touch_y[player_id];
\t\t\tint x = focus && !th03_touch_unlimited[player_id] ? (dx >> 1) : dx;
\t\t\tint y = focus && !th03_touch_unlimited[player_id] ? (dy >> 1) : dy;
\t\t\tconst double length = std::sqrt(static_cast<double>(x)*x + static_cast<double>(y)*y);
\t\t\tconst int limit = (focus ? player.speed_aligned_x / 2 : player.speed_aligned_x);
\t\t\tif(!th03_touch_unlimited[player_id] && length > limit && length > 0) { x = static_cast<int>(x * limit / length); y = static_cast<int>(y * limit / length); }
\t\t\tconst auto oldx=player.center_x.raw(), oldy=player.center_y.raw();
\t\t\tapply_velocity(player, Velocity{static_cast<std::int16_t>(x),static_cast<std::int16_t>(y)});
\t\t\tconst int usedx=player.center_x.raw()-oldx, usedy=player.center_y.raw()-oldy;
\t\t\tdx -= focus && !th03_touch_unlimited[player_id] ? usedx * 2 : usedx;
\t\t\tdy -= focus && !th03_touch_unlimited[player_id] ? usedy * 2 : usedy;
\t\t\tif(player.center_x.raw()==player_x_min || player.center_x.raw()==player_x_max) dx=0;
\t\t\tif(player.center_y.raw()==player_y_min || player.center_y.raw()==player_y_max) dy=0;
\t\t\tfinal_velocity_x_write = static_cast<std::int8_t>(std::clamp(usedx,-128,127));
\t\t} else { final_velocity_x_write = move_human(player, live_input, focus); }
\t\tth03_touch_x[player_id]=std::clamp(th03_touch_x[player_id],-8192,8191);
\t\tth03_touch_y[player_id]=std::clamp(th03_touch_y[player_id],-8192,8191);''')
replace('src/core/frame.cpp', '#include <cstdint>', '#include <cstdint>\n#include <cmath>')
charge_updates = root / 'src/core/frame/characters/charge_update.inl'
charge_text = charge_updates.read_text(encoding='utf-8')
for target in ('state.players[player_id].gauge_charged = 0U;', 'player.gauge_charged = 0U;'):
    if target not in charge_text:
        raise SystemExit('Unexpected charge shot source')
    charge_text = charge_text.replace(target, '(th03_charge_reset[player_id] = 1, ' + target[:-1] + ');')
charge_updates.write_text(charge_text, encoding='utf-8', newline='\n')
replace('src/core/game_internal.hpp',
        '\tstd::uint16_t gauge_charged = 0;\n\tstd::uint16_t gauge_avail = 0;',
        '\tstd::uint16_t gauge_charged = 0;\n\tstd::array<std::uint16_t, 8> th03_pending_charge{};\n\tstd::uint8_t th03_pending_charge_count = 0;\n\tstd::uint16_t gauge_avail = 0;')
replace('src/core/rollback_snapshot.cpp',
        '\tvalue.knockback_active, value.gauge_charged, value.gauge_avail,',
        '\tvalue.knockback_active, value.gauge_charged, value.th03_pending_charge, value.th03_pending_charge_count, value.gauge_avail,')
replace('src/core/state_hash.cpp',
        '\thash = hash_u16(hash, player.gauge_charged);',
        '\thash = hash_u16(hash, player.gauge_charged);\n\thash = hash_u8(hash, player.th03_pending_charge_count);\n\tfor(auto value : player.th03_pending_charge) hash = hash_u16(hash, value);')
replace('src/core/frame/player_collision.inl',
        '''\tauto &player = state.players[player_id];
\tbool acted = false;
\tif(player.knockback_active) {''',
        '''\tauto &player = state.players[player_id];
\tbool acted = false;
\tconst bool th03_was_knocked_back = player.knockback_active;
\tif(th03_charge_enabled && th03_charge_mode[player_id] == 2 && !th03_charge_reset[player_id] && !player.knockback_active) {
\t\tplayer.gauge_charged = std::min<std::uint16_t>(static_cast<std::uint16_t>(th03_charge_input[player_id][0]), player.gauge_avail);
\t\tplayer.spell_ready_frames = static_cast<std::uint8_t>(th03_charge_input[player_id][1]);
\t}
\tif(player.knockback_active) {''')
replace('src/core/frame/player_actions.inl',
        '\tconst auto charged = player.gauge_charged;\n\tif(charged >= gauge_64) {',
        '''\tconst auto charged = player.gauge_charged;
\tif(th03_charge_enabled && !th03_charge_suppress) { th03_charge_output[player_id][2] = charged; th03_charge_output[player_id][3] |= 1; }
\tif(charged >= gauge_64) {''')
replace('src/core/frame/player_collision.inl',
        '''\t} else if(
\t\tstate.autofire_shot_gate[player_id] <= 2U &&
\t\tplayer.hyper_active == 0U''',
        '''\t} else if(th03_charge_enabled && th03_charge_mode[player_id] == 1 && (th03_charge_input[player_id][3] & 4)) {
\t\tconst auto *sample = th03_charge_input[player_id];
\t\tplayer.gauge_charged = std::min<std::uint16_t>(static_cast<std::uint16_t>(sample[0]), player.gauge_avail);
\t\tplayer.spell_ready_frames = static_cast<std::uint8_t>(sample[1]);
\t\tif(sample[3] & 2) observe_main_feedback(observer, MainFeedbackCueSite::gauge_spell_ready, player_id);
\t} else if(
\t\tstate.autofire_shot_gate[player_id] <= 2U &&
\t\tplayer.hyper_active == 0U''')
replace('src/core/frame/player_collision.inl',
        '''\t\t\tif(player.gauge_charged == 0x180U) {
\t\t\t\tobserve_main_feedback(''',
        '''\t\t\tif(player.gauge_charged == 0x180U) {
\t\t\t\tif(th03_charge_enabled) th03_charge_output[player_id][3] |= 2;
\t\t\t\tobserve_main_feedback(''')
replace('src/core/frame/player_collision.inl',
        '''\tif(player.shot_active == 2U) {
\t\tlive_input = 0U;''',
        '''\tif(!th03_was_knocked_back && player.hyper_active == 0U && player.th03_pending_charge_count != 0U && !(th03_charge_enabled && th03_charge_mode[player_id] != 1 && (th03_charge_output[player_id][3] & 1))) {
\t\tconst auto pending = player.th03_pending_charge[0];
\t\tfor(std::size_t i=1; i<player.th03_pending_charge_count; ++i) player.th03_pending_charge[i-1] = player.th03_pending_charge[i];
\t\tplayer.th03_pending_charge[--player.th03_pending_charge_count] = 0U;
\t\tconst auto saved = player.gauge_charged;
\t\tplayer.gauge_charged = std::min<std::uint16_t>(pending, player.gauge_avail);
\t\tacted = acted || player.gauge_charged >= gauge_64;
\t\tth03_charge_suppress = 1; release_gauge(state, player_id, observer); th03_charge_suppress = 0;
\t\tplayer.gauge_charged = std::min<std::uint16_t>(saved, player.gauge_avail);
\t}
\tif(th03_charge_enabled) {
\t\tth03_charge_output[player_id][0] = player.gauge_charged;
\t\tth03_charge_output[player_id][1] = player.spell_ready_frames;
\t\tth03_charge_output[player_id][3] |= 4;
\t}
\tif(player.shot_active == 2U) {
\t\tlive_input = 0U;''')
replace('src/core/frame/player_collision.inl',
        '''\tauto &player = state.players[player_id];
\tstd::optional<std::int8_t> final_velocity_x_write;
\tif(!player_update_begin(state, player_id, observer)) {''',
        '''\tauto &player = state.players[player_id];
\tif(th03_charge_enabled && th03_charge_mode[player_id] == 1 && (th03_charge_input[player_id][3] & 1) && th03_charge_input[player_id][2] >= gauge_64) {
\t\tif(player.th03_pending_charge_count < player.th03_pending_charge.size()) player.th03_pending_charge[player.th03_pending_charge_count++] = static_cast<std::uint16_t>(th03_charge_input[player_id][2]);
\t\telse th03_charge_overflow = 1;
\t}
\tstd::optional<std::int8_t> final_velocity_x_write;
\tif(!player_update_begin(state, player_id, observer)) {''')
replace('src/core/frame/player_collision.inl',
        '\tplayer_update_finish(\n\t\tstate, player_id, live_input, final_velocity_x_write, observer\n\t);',
        '''\tif(player.is_cpu == 0U && (static_cast<unsigned>(th03_assist_charge) & (1U << player_id))) {
\t\tstate.autofire_shot_gate[player_id] = std::min<std::uint8_t>(state.autofire_shot_gate[player_id], 2U);
\t}
\tplayer_update_finish(
\t\tstate, player_id, live_input, final_velocity_x_write, observer
\t);
\tif(player_id == 0U) {
\t\t++th03_assist_seen;
\t\tif(state.players[0].is_cpu == 0U && (state.game_mode == game_mode_story || state.game_mode == game_mode_vs_1p_cpu || state.game_mode == game_mode_vs_1p_2p) && state.defeat_flag == DefeatFlag::none && player.lose_anim_time == 0U) {
\t\t\tth03_assist_x = (player.center_x.raw() >> 4) + state.playfield_fg_shift_x[0] + 14;
\t\t\tth03_assist_y = ((player.center_y.raw() >> 5) + 7) * 2;
\t\t} else { th03_assist_x = -1; th03_assist_y = -1; }
\t}
\tif(player_id == 1U) {
\t\tif(player.is_cpu == 0U && state.game_mode == game_mode_vs_1p_2p && state.defeat_flag == DefeatFlag::none && player.lose_anim_time == 0U) {
\t\t\tth03_assist_x2 = (player.center_x.raw() >> 4) + state.playfield_fg_shift_x[1] + 334;
\t\t\tth03_assist_y2 = ((player.center_y.raw() >> 5) + 7) * 2;
\t\t} else { th03_assist_x2 = -1; th03_assist_y2 = -1; }
\t}''')
replace('include/th03/app/classic/classic_runner.hpp',
        '\tClassicContentPaths content{};',
        '\tClassicContentPaths content{};\n\tbool th03_direct_versus = false;\n'
        '\tstd::optional<ClassicLanguage> th03_room_language{};')
replace('src/app/classic/classic_runner.cpp',
        '\tauto resident = initial_resident(request.seed, request.gameplay_ruleset);',
        '''\tauto resident = initial_resident(request.seed, request.gameplay_ruleset);
\tif(request.th03_direct_versus) {
\t\tresident.game_mode = game_mode::vs_1p_2p;
\t\tresident.demo_number = 0U;
\t\tresident.is_cpu = {0U, 0U};
\t\tresident.paletted_character = {1, 1};
\t}''')
# MAIN defeat tones also use the neutral palette. Bomb's palette and opacity
# are composed separately without replacing its opening or timing.
replace('src/app/classic/classic_runner.cpp',
        '(surface->palette_tone == 150 || surface->palette_tone == 170)) {',
        '''!surface->eagler_selection && !surface->eagler_flash_backdrop &&
\t\t(surface->palette_tone == 150 || surface->palette_tone == 170 ||
\t\t (impl_->operations.pixel_oracle_source_identity &&
\t\t  impl_->operations.pixel_oracle_source_identity(impl_->operations.context).scene ==
\t\t\tPixelOracleScene::gameplay &&
\t\t  (surface->palette_tone == 60 || surface->palette_tone == 120 || surface->palette_tone == 130 ||
\t\t   surface->palette_tone == 140 || surface->palette_tone == 180)))) {''')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '#include "th03/app/new_classic/new_classic_pause.hpp"',
        '#include "th03/app/new_classic/new_classic_pause.hpp"\nextern "C" int th03_netplay_paused;')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '\t\t\tvs_pause_menu.reset();\n\t\t\tif(resume) {',
        '\t\t\tvs_pause_menu.reset();\n\t\t\tth03_netplay_paused = 0;\n\t\t\tif(resume) {')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '\t\t\t\tvs_pause_menu.emplace(\n\t\t\t\t\treplay_recorder && replay_recorder->recording(), patch_assets',
        '\t\t\t\tth03_netplay_paused = 1;\n\t\t\t\tvs_pause_menu.emplace(\n\t\t\t\t\treplay_recorder && replay_recorder->recording(), patch_assets')

# The web audio host supplies FM and Off; upstream MIDI requires a native device.
replace('src/app/classic/op/classic_op_options_scene.cpp',
        '''\tcase ClassicOpOptionsChoice::music_driver:
\t\tvalue = config_.bgm_mode == ClassicBgmMode::midi ?
\t\t\tmessages.text(NewClassicMessageId::value_midi_sc88) :
\t\t\tmessages.text(NewClassicMessageId::value_fm86);''',
        '''\tcase ClassicOpOptionsChoice::music_driver:
\t\tvalue = config_.bgm_mode == ClassicBgmMode::off ?
\t\t\tmessages.text(NewClassicMessageId::value_off) :
\t\t\tmessages.text(NewClassicMessageId::value_fm86);''')
replace('src/app/classic/op/classic_op_options_scene.cpp',
        '''\t\tconst auto current = static_cast<std::uint8_t>(
\t\t\tconfig_.bgm_mode == ClassicBgmMode::midi ? 1U : 0U
\t\t);
\t\tconfig_.bgm_mode = ring_step(current, direction, 1U) == 0U ?
\t\t\tClassicBgmMode::fm : ClassicBgmMode::midi;''',
        '''\t\tconfig_.bgm_mode = config_.bgm_mode == ClassicBgmMode::off ?
\t\t\tClassicBgmMode::fm : ClassicBgmMode::off;''')
replace('src/app/classic/op/classic_op_options_scene.cpp',
        '''\t\t}) || !push_audio_command({
\t\t\t.type = ClassicAudioCommandType::play_song,
\t\t\t.cue = ClassicMusicCue::menu_main,
\t\t}))) {
\t\t\treturn false;
\t\t}
\t\tconfig_changed = true;
\t\tbreak;
\t}
\tcase ClassicOpOptionsChoice::sfx:''',
        '''\t\t}) || (config_.bgm_mode != ClassicBgmMode::off && !push_audio_command({
\t\t\t.type = ClassicAudioCommandType::play_song,
\t\t\t.cue = ClassicMusicCue::menu_main,
\t\t})))) {
\t\t\treturn false;
\t\t}
\t\tconfig_changed = true;
\t\tbreak;
\t}
\tcase ClassicOpOptionsChoice::sfx:''')

# Raising music volume must not turn an explicitly disabled driver back on.
replace('src/app/classic/op/classic_op_options_scene.cpp',
        '''\t\t\t\tif(config_.bgm_mode == ClassicBgmMode::off) {
\t\t\t\t\tconfig_.bgm_mode = ClassicBgmMode::fm;
\t\t\t\t}
\t\t\t\tif(!push_audio_command({''',
        '''\t\t\t\tif(!push_audio_command({''')
replace('src/app/classic/op/classic_op_options_scene.cpp',
        '''\t\t\t\t}) || !push_audio_command({
\t\t\t\t\t.type = ClassicAudioCommandType::play_song,
\t\t\t\t\t.cue = ClassicMusicCue::menu_main,
\t\t\t\t})) {
\t\t\t\t\treturn false;
\t\t\t\t}
\t\t\t} else if(!push_audio_command({''',
        '''\t\t\t\t}) || (config_.bgm_mode != ClassicBgmMode::off && !push_audio_command({
\t\t\t\t\t.type = ClassicAudioCommandType::play_song,
\t\t\t\t\t.cue = ClassicMusicCue::menu_main,
\t\t\t\t}))) {
\t\t\t\t\treturn false;
\t\t\t\t}
\t\t\t} else if(!push_audio_command({''')

# Direct network matches take the shared room rank instead of local settings.
replace('src/app/classic/op/classic_op_session_backend.cpp',
        'struct ClassicOpSessionBackend final {',
        'extern "C" int th03_room_rank;\nstruct ClassicOpSessionBackend final {')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '''\t\t\tresident.rank = static_cast<std::uint8_t>(config.rank);
\t\t\tresident.key_mode = static_cast<std::uint8_t>(config.key_mode);
\t\t\tauto direct = ClassicOpTitleMenuScene::direct_vs_reentry(''',
        '''\t\t\tresident.rank = th03_room_rank >= 0 ? static_cast<std::uint8_t>(th03_room_rank) : static_cast<std::uint8_t>(config.rank);
\t\t\tresident.key_mode = static_cast<std::uint8_t>(config.key_mode);
\t\t\tauto direct = ClassicOpTitleMenuScene::direct_vs_reentry(''')

# OP owns the story route but MAIN owns its gameplay presentation and input.
story_backend = 'src/app/classic/classic_story_session_backend.cpp'
replace(story_backend, 'namespace th03::app {',
        'extern "C" int th03_netplay_paused;\n\nnamespace th03::app {')
replace(story_backend, '\t\t\tpause_menu.reset();',
        '\t\t\tpause_menu.reset();\n\t\t\tth03_netplay_paused = 0;')
replace(story_backend, '\t\t\t\tpause_menu.emplace(',
        '\t\t\t\tth03_netplay_paused = 1;\n\t\t\t\tpause_menu.emplace(')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '''pixel_oracle_source_identity() const noexcept
	{
		return replay_playback''',
        '''pixel_oracle_source_identity() const noexcept
	{
		if(story && story->scene() == ClassicStorySessionScene::main) {
			return PixelOracleSourceIdentity{
				.process = PixelOracleProcess::main,
				.scene = th03_netplay_paused ? PixelOracleScene::pause : PixelOracleScene::gameplay,
			};
		}
		return replay_playback''')

# The host provides multiplayer through the launcher, not the upstream online mode.
replace('src/app/classic/op/classic_op_scene.cpp',
        'constexpr std::array<ClassicOpVsChoice, 4U> new_classic_vs_choices{\n\tClassicOpVsChoice::one_player_cpu,\n\tClassicOpVsChoice::one_player_two_player,\n\tClassicOpVsChoice::cpu_cpu,\n\tClassicOpVsChoice::online_match,',
        'constexpr std::array<ClassicOpVsChoice, 3U> new_classic_vs_choices{\n\tClassicOpVsChoice::one_player_cpu,\n\tClassicOpVsChoice::one_player_two_player,\n\tClassicOpVsChoice::cpu_cpu,')

# Preserve the nonblocking charge cut-in across prediction and rollback. The
# presenter state already captures pixels and palette; retain its two counters
# instead of treating the whole visual effect as a network synchronization barrier.
replace('include/th03/present/main_rollback.hpp',
        '\tstd::uint8_t warning_next_interstitial_sample = 0U;',
        '\tstd::uint8_t warning_next_interstitial_sample = 0U;\n\tstd::uint8_t warning_nonblocking_frames = 0U;\n\tstd::uint8_t warning_nonblocking_mask = 0U;')
replace('src/present/main_rollback.cpp',
        '\t\twarning_gauge.nonblocking_interstitial_frames_ == 0U &&\n', '')
replace('src/present/main_rollback.cpp',
        '\tstate.warning_interstitial_active = warning_gauge.interstitial_active_;',
        '\tstate.warning_nonblocking_frames = warning_gauge.nonblocking_interstitial_frames_;\n\tstate.warning_nonblocking_mask = warning_gauge.nonblocking_interstitial_player_mask_;\n\tstate.warning_interstitial_active = warning_gauge.interstitial_active_;')
replace('src/present/main_rollback.cpp',
        '\twarning_gauge.nonblocking_interstitial_frames_ = 0U;\n\twarning_gauge.nonblocking_interstitial_player_mask_ = 0U;',
        '\twarning_gauge.nonblocking_interstitial_frames_ = state.warning_nonblocking_frames;\n\twarning_gauge.nonblocking_interstitial_player_mask_ = state.warning_nonblocking_mask;')

# Warning cut-ins can be predicted because presenter and round state are saved.
# A deferred palette write can stay pending for all 27 Warning samples.
# The raster saves both palettes and the presenter saves the dirty latch.
replace('src/present/main_rollback.cpp', 'palette.baseline_ready_ && !palette.dirty_ &&',
        'palette.baseline_ready_ && (!palette.dirty_ || warning_gauge.interstitial_active_) &&')
replace('src/present/main_rollback.cpp', '!state.palette_baseline_ready || state.palette_dirty ||',
        '!state.palette_baseline_ready || (state.palette_dirty && !state.warning_interstitial_active) ||')
replace('src/present/main_rollback.cpp', '\t\tstate.warning_interstitial_active ||\n', '')
replace('src/present/main_rollback.cpp', '\t\tstate.hud_late_state_pending ||\n', '')
for condition in ('!warning_gauge.interstitial_active_', '!hud_result.hud_late_state_pending_',
                  '!round.warning_interstitial_active_', '!round.hud_start_step_seen_'):
    replace('src/present/main_rollback.cpp', '\t\t' + condition + ' &&\n', '')

# Resolve the 16 graphics and 8 text colors once per surface, rather than
# expanding and ordering channels for every pixel. Keep the source validation.
replace('src/app/runtime/host_surface.cpp', '#include <cstdint>\n', '#include <cstdint>\n#include <cstring>\n')
replace('src/app/runtime/host_surface.cpp', '''	for(std::size_t y = 0U; y < source_height; ++y) {
		const auto row_offset = y * target.pitch_bytes;
		const auto source_offset = y * source_width;
		for(std::size_t x = 0U; x < source_width; ++x) {
			const auto pixel = source.pixels[source_offset + x];
			const auto color = (pixel.layer ==
				present::ComposedPixelLayer::graphics) ?
				graphics_color(source.graphics_palette.colors[pixel.value]) :
				text_color(pixel.value);
			const auto bytes = ordered_bytes(color, target.byte_order);
			const auto destination = row_offset + (x * channel_count);
			for(std::size_t channel = 0U; channel < channel_count; ++channel) {
				target.bytes[destination + channel] =
					static_cast<std::byte>(bytes[channel]);
			}
		}
	}''', '''	std::array<std::array<std::uint8_t, channel_count>, 16> graphics_lut;
	std::array<std::array<std::uint8_t, channel_count>, 8> text_lut;
	for(std::size_t i = 0; i < graphics_lut.size(); ++i) {
		graphics_lut[i] = ordered_bytes(graphics_color(source.graphics_palette.colors[i]), target.byte_order);
	}
	for(std::size_t i = 0; i < text_lut.size(); ++i) {
		text_lut[i] = ordered_bytes(text_color(static_cast<std::uint8_t>(i)), target.byte_order);
	}
	for(std::size_t y = 0; y < source_height; ++y) {
		auto *row = target.bytes.data() + y * target.pitch_bytes;
		const auto *pixels = source.pixels.data() + y * source_width;
		for(std::size_t x = 0; x < source_width; ++x) {
			const auto pixel = pixels[x];
			const auto &bytes = pixel.layer == present::ComposedPixelLayer::graphics ? graphics_lut[pixel.value] : text_lut[pixel.value];
			std::memcpy(row + x * channel_count, bytes.data(), channel_count);
		}
	}''')

# The collision map is 52,992 adjacent 0/1 bytes on Wasm. Keep the exact
# snapshot layout, but check capacity once instead of once per cell.
replace('src/core/rollback_snapshot.cpp', '#include <concepts>', '#include <bit>\n#include <concepts>')
replace('src/core/rollback_snapshot.cpp', '\t\t\treturn one(value.raw());',
        '''			return one(value.raw());
		} else if constexpr(std::same_as<Type, decltype(detail::DeterministicState::collision_map)>) {
			static_assert(sizeof(Type) == detail::player_count * detail::collmap_width * detail::collmap_height);
			static_assert(std::bit_cast<std::uint8_t>(false) == 0 && std::bit_cast<std::uint8_t>(true) == 1);
			return derived().raw(std::as_bytes(std::span{value}));''')
replace('src/core/rollback_snapshot.cpp', '\tByteWriter(std::span<std::byte> bytes, std::size_t offset) noexcept :',
        '''	bool raw(std::span<const std::byte> bytes) noexcept
	{
		if(offset_ + bytes.size() > bytes_.size()) return false;
		std::ranges::copy(bytes, bytes_.data() + offset_);
		offset_ += bytes.size();
		return true;
	}

	ByteWriter(std::span<std::byte> bytes, std::size_t offset) noexcept :''')

# Prototype a local-only semantic snapshot boundary for an active VS process.
# Network and audio-device state are deliberately outside this snapshot.
# The visual snapshots belong to this runtime and never cross the network. Use
# a distinct marker and checksum that processes four bytes at a time.
replace('src/present/rollback_snapshot.cpp',
        "std::byte{'V'}, std::byte{'0'}, std::byte{'0'}, std::byte{'1'},",
        "std::byte{'L'}, std::byte{'0'}, std::byte{'0'}, std::byte{'1'},")
replace('src/present/rollback_snapshot.cpp',
        '''\tauto hash = fnv_offset_basis;
\tfor(const auto value : bytes) {
\t\thash ^= std::to_integer<std::uint8_t>(value);
\t\thash *= fnv_prime;
\t}
\treturn hash;''',
        '''\tauto hash = fnv_offset_basis;
\tstd::size_t at = 0;
\tfor(; at + sizeof(std::uint32_t) <= bytes.size(); at += sizeof(std::uint32_t)) {
\t\tstd::uint32_t word;
\t\tstd::memcpy(&word, bytes.data() + at, sizeof(word));
\t\thash = (hash ^ word) * fnv_prime;
\t}
\tfor(; at < bytes.size(); ++at) hash = (hash ^ std::to_integer<std::uint8_t>(bytes[at])) * fnv_prime;
\treturn hash;''')
replace('tests/test_present.cpp',
        '''\tstd::uint32_t hash = 2166136261U;
\tfor(const auto value : bytes) {
\t\thash ^= std::to_integer<std::uint8_t>(value);
\t\thash *= 16777619U;
\t}
\treturn hash;''',
        '''\tstd::uint32_t hash = 2166136261U;
\tstd::size_t at = 0;
\tfor(; at + 4 <= bytes.size(); at += 4) {
\t\tstd::uint32_t word = 0;
\t\tfor(unsigned i = 0; i < 4; ++i) word |= std::uint32_t(std::to_integer<std::uint8_t>(bytes[at + i])) << (8 * i);
\t\thash = (hash ^ word) * 16777619U;
\t}
\tfor(; at < bytes.size(); ++at) hash = (hash ^ std::to_integer<std::uint8_t>(bytes[at])) * 16777619U;
\treturn hash;''')
replace('tests/test_present.cpp', ')) == 1721220782U,', ')) == 1006282275U,')
replace('include/th03/present/main_round.hpp',
        'MainRoundPresenter(const MainRoundPresenter &) = delete;\n\tMainRoundPresenter &operator=(const MainRoundPresenter &) = delete;',
        'MainRoundPresenter(const MainRoundPresenter &) = default;\n\tMainRoundPresenter &operator=(const MainRoundPresenter &) = default;')
replace('include/th03/app/main/main_process.hpp',
        'class MainProcess final {\npublic:',
        'class MainProcess final {\npublic:\n\t[[nodiscard]] std::unique_ptr<present::MainRoundPresenter> th03_capture_round() const;\n\tvoid th03_restore_round(const present::MainRoundPresenter &round);')
replace('src/app/main/main_process.cpp',
        'bool MainProcess::rollback_boundary_available() const noexcept',
        'std::unique_ptr<present::MainRoundPresenter> MainProcess::th03_capture_round() const { return std::make_unique<present::MainRoundPresenter>(*impl_->round); }\nvoid MainProcess::th03_restore_round(const present::MainRoundPresenter &round) { *impl_->round = round; }\nbool MainProcess::rollback_boundary_available() const noexcept')
# The web snapshot copies the entire round presenter, including the result
# summary. The driver still stops speculation before committing a terminal.
replace('src/present/main_rollback.cpp',
        '\t\t!round.last_result_state_.has_value() &&\n',
        '')
replace('include/th03/app/new_classic/replay/new_classic_replay.hpp',
        '\t[[nodiscard]] bool recording() const noexcept;',
        '''	struct Th03ReplayRollbackCheckpoint {
		bool active = false;
		std::size_t records = 0;
		std::uint32_t samples = 0, source_vsync_clock = 0, round_vsync_last = 0, round_real_frames = 0, round_timed_frames = 0;
		std::size_t checkpoints = 0, splits = 0;
		std::optional<formats::ReplayMetadata> metadata;
		std::optional<formats::ReplaySlowdown> slowdown;
		std::optional<CanonicalState> last_terminal;
		bool round_timer_active = false, slow_sample_pending = false;
	};
	[[nodiscard]] Th03ReplayRollbackCheckpoint th03_capture() const noexcept {
		Th03ReplayRollbackCheckpoint result{};
		if(!document_ || completed_ || !document_->metadata) return result;
		result.active = true; result.records = document_->session.records.size(); result.samples = document_->session.sample_count;
		result.checkpoints = document_->checkpoints.size(); result.splits = document_->expected_round_splits.size();
		result.metadata = document_->metadata; result.slowdown = document_->slowdown; result.last_terminal = last_terminal_;
		result.source_vsync_clock = source_vsync_clock_; result.round_vsync_last = round_vsync_last_;
		result.round_real_frames = round_real_frames_; result.round_timed_frames = round_timed_frames_;
		result.round_timer_active = round_timer_active_; result.slow_sample_pending = slow_sample_pending_;
		return result;
	}
	[[nodiscard]] bool th03_can_restore(const Th03ReplayRollbackCheckpoint &saved) const noexcept {
		if(!saved.active) return !document_ && !completed_;
		return document_ && !completed_ && saved.metadata && saved.records <= document_->session.records.size() &&
			saved.checkpoints <= document_->checkpoints.size() && saved.splits <= document_->expected_round_splits.size();
	}
	[[nodiscard]] bool th03_restore(const Th03ReplayRollbackCheckpoint &saved) noexcept {
		if(!th03_can_restore(saved)) return false;
		if(!saved.active) return true;
		document_->session.records.resize(saved.records); document_->session.sample_count = saved.samples;
		document_->checkpoints.resize(saved.checkpoints); document_->expected_round_splits.resize(saved.splits);
		document_->metadata = saved.metadata; document_->slowdown = saved.slowdown; last_terminal_ = saved.last_terminal;
		source_vsync_clock_ = saved.source_vsync_clock; round_vsync_last_ = saved.round_vsync_last;
		round_real_frames_ = saved.round_real_frames; round_timed_frames_ = saved.round_timed_frames;
		round_timer_active_ = saved.round_timer_active; slow_sample_pending_ = saved.slow_sample_pending; return true;
	}
	[[nodiscard]] bool recording() const noexcept;''')
replace('src/app/main/main_process_driver_internal.hpp',
        'MainProcessDriver(const MainProcessDriver &) = delete;\n\tMainProcessDriver &operator=(const MainProcessDriver &) = delete;',
        'MainProcessDriver(const MainProcessDriver &) = default;\n\tMainProcessDriver &operator=(const MainProcessDriver &) = default;')
replace('src/app/main/main_process_driver_internal.hpp',
        'class MainProcessDriver final {\npublic:',
        '''class MainProcessDriver final {
public:
	[[nodiscard]] bool th03_reads_player_controls() const noexcept {
		return input_context_ == InputContext::gameplay && hold_samples_remaining_ == 0U;
	}''')
replace('src/app/main/main_process_driver.cpp',
        '#include "main/main_process_driver_internal.hpp"',
        '#include "main/main_process_driver_internal.hpp"\nextern "C" { extern int th03_semantic_speculative, th03_semantic_boundary; }')
replace('src/app/main/main_process.cpp',
        '#include "th03/app/main/main_process.hpp"',
        '#include "th03/app/main/main_process.hpp"\nextern "C" int th03_semantic_boundary;')
replace('src/app/main/main_process.cpp',
        '\tif(!rollback_boundary_available()) {\n\t\treturn std::unexpected(MainProcessRollbackError{',
        '\tif(!rollback_boundary_available() && !th03_semantic_boundary) {\n\t\treturn std::unexpected(MainProcessRollbackError{')
replace('src/app/main/main_process.cpp',
        '\tconst auto recovery = capture_rollback(recovery_scratch);',
        '''\t// The target is already validated. A transactional recovery copy may
\t// contain the unfinished presenter state that caused this rewind.
\tconst auto boundary = th03_semantic_boundary;
\tth03_semantic_boundary = 1;
\tconst auto recovery = capture_rollback(recovery_scratch);
\tth03_semantic_boundary = boundary;''')
replace('src/app/main/main_process_driver.cpp',
        "\tconst bool deferred = operations_.deferred_frame_pending &&\n\t\toperations_.deferred_frame_pending(operations_.context);",
        '''\tconst bool deferred = operations_.deferred_frame_pending &&
\t\toperations_.deferred_frame_pending(operations_.context);
\t// A repeat round stays in the same MAIN process. Its simulation, round
\t// presenter, driver and replay split are all part of the rollback image.
\tconst bool reversible_transition = !deferred && context_before != InputContext::pause &&
\t\t(stepped->status == StepStatus::phase_transition || stepped->status == StepStatus::round_transition);
\tif(th03_semantic_speculative && stepped->status != StepStatus::running && !reversible_transition) {
\t\tth03_semantic_boundary = 1;
\t\treturn MainProcessDriverTick{};
\t}''')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        'struct ClassicOpSessionBackend final {',
        'extern "C" { int th03_match_winner = -1, th03_room_replay = 0; unsigned th03_match_serial = 0; }\nstruct ClassicOpSessionBackend final {')
replace('include/th03/app/new_classic/replay/new_classic_replay.hpp',
        '\t\tformats::ReplayEndReason reason,\n\t\tconst GameInit &resident\n\t);',
        '\t\tformats::ReplayEndReason reason,\n\t\tconst GameInit &resident,\n\t\tbool encode_in_host = false\n\t);')
replace('src/app/new_classic/replay/new_classic_replay.cpp',
        '\tformats::ReplayEndReason reason,\n\tconst GameInit &resident\n)',
        '\tformats::ReplayEndReason reason,\n\tconst GameInit &resident,\n\tbool encode_in_host\n)')
replace('src/app/new_classic/replay/new_classic_replay.cpp',
        '\tauto candidate = *document_;',
        '\tconst bool handoff = encode_in_host && !extension_provider_.finish;\n\tauto candidate = handoff ? std::move(*document_) : *document_;')
replace('src/app/new_classic/replay/new_classic_replay.cpp',
        '\t\t\t*last_terminal_, document_->practice',
        '\t\t\t*last_terminal_, candidate.practice')
replace('src/app/new_classic/replay/new_classic_replay.cpp',
        '\tauto encoded = formats::write_v14_replay(candidate);',
        '''\t// The web room bridge serializes the completed document once when it
\t// exports it. There is no native Replay extension to finalize here.
\tif(handoff) {
\t\tcompleted_ = std::move(candidate);
\t\tclear_memory();
\t\treturn {};
\t}
\tauto encoded = formats::write_v14_replay(candidate);''')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '''\t\t\t\t\tformats::ReplayEndReason::menu_return,
\t\t\t\t\tvs_terminal->transition.resident
\t\t\t\t); !finished) {
\t\t\t\t\treturn std::unexpected(detail::replay_capture_error());''',
        '''\t\t\t\t\tformats::ReplayEndReason::menu_return,
\t\t\t\t\tvs_terminal->transition.resident, th03_room_replay
\t\t\t\t); !finished) {
\t\t\t\t\tif(!th03_room_replay) return std::unexpected(detail::replay_capture_error());
\t\t\t\t\treplay_recorder->discard();''')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '''\t\t\tif(!vs_terminal || !replay_recorder->finish(
\t\t\t\tformats::ReplayEndReason::game_over,
\t\t\t\tvs_terminal->transition.resident
\t\t\t)) {
\t\t\t\treturn std::unexpected(detail::replay_capture_error());
\t\t\t}''',
        '''\t\t\tif(!vs_terminal) return std::unexpected(detail::replay_capture_error());
\t\t\tif(!replay_recorder->finish(
\t\t\t\tformats::ReplayEndReason::game_over,
\t\t\t\tvs_terminal->transition.resident, th03_room_replay
\t\t\t)) {
\t\t\t\tif(!th03_room_replay) return std::unexpected(detail::replay_capture_error());
\t\t\t\treplay_recorder->discard();
\t\t\t}''')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        'struct ClassicOpSessionBackend final {',
        '''struct ClassicOpSessionBackend;
static ClassicOpSessionBackend *th03_active_vs_backend = nullptr;
struct ClassicOpSessionBackend final {''')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        'start_selection(\n\t\tClassicOpSelectionMode mode\n\t)\n\t{',
        'start_selection(\n\t\tClassicOpSelectionMode mode\n\t)\n\t{\n\t\tth03_active_vs_backend = this;')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '''\t[[nodiscard]] std::expected<std::uint8_t, ClassicOpSessionError>
\tavailable_character_count()
\t{
\t\tif(replay_recorder) {
\t\t\tauto loaded = load_new_classic_score_store(
\t\t\t\tnew_classic_score_path, score_path
\t\t\t);
\t\t\tif(!loaded) {
\t\t\t\treturn std::unexpected(new_score_error(std::move(loaded.error())));
\t\t\t}
\t\t\treturn static_cast<std::uint8_t>(
\t\t\t\tloaded->document.extra_unlocked ? 9U : 7U
\t\t\t);
\t\t}
\t\tauto loaded = load_classic_score_store(score_path);
\t\tif(!loaded) {
\t\t\treturn std::unexpected(score_error(std::move(loaded.error())));
\t\t}
\t\tfor(const auto &board : loaded->document.boards) {
\t\t\tif(board.cleared == ClassicScoreCleared::cleared) {
\t\t\t\treturn std::uint8_t{9U};
\t\t\t}
\t\t}
\t\treturn std::uint8_t{7U};
\t}''',
        '''\t[[nodiscard]] std::expected<std::uint8_t, ClassicOpSessionError>
\tavailable_character_count()
\t{
\t\tauto score_file = new_classic_score_path;
\t\tif(score_file.empty()) {
\t\t\tscore_file = score_path.parent_path() / "YUME.NEW.NEM";
\t\t}
\t\tauto loaded = load_new_classic_score_store(score_file, score_path);
\t\tif(!loaded) {
\t\t\treturn std::unexpected(new_score_error(std::move(loaded.error())));
\t\t}
\t\treturn static_cast<std::uint8_t>(
\t\t\tloaded->document.extra_unlocked ? 9U : 7U
\t\t);
\t}''')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '\t\tconst auto input_context = vs_driver->input_context();\n\t\tconst auto normalized = detail::normalize_vs_cpu_main_input(',
        '\t\tth03_active_vs_backend = this;\n\t\tconst auto input_context = vs_driver->input_context();\n\t\tconst auto normalized = detail::normalize_vs_cpu_main_input(')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        '\t\treturn *vs_terminal;\n\t}\n\n\t[[nodiscard]] std::expected<void, ClassicOpSessionError> restart_vs_stage(',
        '\t\tif(vs_terminal->terminal.route == 2U && (vs_terminal->terminal.winner == 0 || vs_terminal->terminal.winner == 1)) { th03_match_winner = vs_terminal->terminal.winner; ++th03_match_serial; }\n\t\treturn *vs_terminal;\n\t}\n\n\t[[nodiscard]] std::expected<void, ClassicOpSessionError> restart_vs_stage(')
replace('src/app/classic/op/classic_op_session_backend.cpp',
        'std::expected<detail::ClassicOpSessionProductionBackend, ClassicOpSessionError>\ndetail::create_classic_op_session_production_backend(',
        '''struct Th03SemanticSnapshot {
	std::unique_ptr<MainProcessRollbackSnapshot> process;
	std::unique_ptr<MainProcessDriver> driver;
	std::unique_ptr<present::MainRoundPresenter> round;
	NewClassicReplayRecorder::Th03ReplayRollbackCheckpoint replay;
	bool has_replay = false;
	MainProcess *owner = nullptr;
};
static std::array<Th03SemanticSnapshot, 16> th03_semantic_slots;
static std::unique_ptr<MainProcessRollbackSnapshot> th03_semantic_scratch;
extern "C" int th03_semantic_capture(int slot) {
	auto *backend = th03_active_vs_backend;
	if(slot < 0 || slot >= 16 || !backend || !backend->vs_process || !backend->vs_driver ||
		backend->vs_pause_menu || backend->vs_terminal ||
		(backend->vs_driver->input_context() != InputContext::gameplay &&
		 backend->vs_driver->input_context() != InputContext::interstitial) ||
		backend->vs_driver->status() != MainProcessDriverStatus::running ||
		!backend->vs_process->rollback_boundary_available()) return 0;
	auto &saved = th03_semantic_slots[static_cast<std::size_t>(slot)];
	if(!saved.process) saved.process = std::make_unique<MainProcessRollbackSnapshot>();
	if(!backend->vs_process->capture_rollback(*saved.process)) return 0;
	saved.driver = std::make_unique<MainProcessDriver>(*backend->vs_driver);
	saved.round = backend->vs_process->th03_capture_round();
	saved.has_replay = backend->replay_recorder != nullptr;
	if(saved.has_replay) saved.replay = backend->replay_recorder->th03_capture();
	saved.owner = backend->vs_process.get();
	return 1;
}
extern "C" int th03_semantic_restore(int slot, const eagler_visual::Checkpoint *compositor) {
	auto *backend = th03_active_vs_backend;
	if(slot < 0 || slot >= 16 || !backend || !backend->vs_process || !backend->vs_driver) return 0;
	auto &saved = th03_semantic_slots[static_cast<std::size_t>(slot)];
	if(!saved.process || !saved.driver || saved.owner != backend->vs_process.get()) return 0;
	if(saved.has_replay && (!backend->replay_recorder || !backend->replay_recorder->th03_can_restore(saved.replay))) return 0;
	if(!th03_semantic_scratch) th03_semantic_scratch = std::make_unique<MainProcessRollbackSnapshot>();
	if(!backend->vs_process->restore_rollback(*saved.process, *th03_semantic_scratch, compositor)) return 0;
	backend->vs_process->th03_restore_round(*saved.round);
	if(saved.has_replay && (!backend->replay_recorder || !backend->replay_recorder->th03_restore(saved.replay))) return 0;
	*backend->vs_driver = *saved.driver;
	return 1;
}
extern "C" int th03_read_selection() {
 auto *backend=th03_active_vs_backend;
 return backend && backend->selection ? backend->selection->th03_selection_state() : -1;
}
extern "C" bool th03_preview_row(unsigned seat, unsigned row, int x, int y) {
 auto *backend=th03_active_vs_backend;
 return backend && backend->selection && backend->selection->th03_preview_row(seat, row, x, y);
}
extern "C" bool th03_render_selection(unsigned state) {
 auto *backend=th03_active_vs_backend;
 return backend && backend->selection && backend->selection->th03_render_selection(state);
}
extern "C" int th03_selection_index(int seat) {
 auto *backend=th03_active_vs_backend;
 if(!backend || seat<0 || seat>=2)return -1;
 if(backend->selection)return backend->selection->local_selection()[static_cast<std::size_t>(seat)];
 const auto *document=backend->replay_recorder?backend->replay_recorder->document():nullptr;
 if(!document || !document->metadata)return -1;
 const auto paletted=document->metadata->paletted_character[static_cast<std::size_t>(seat)];
 return paletted>=1 && paletted<=18 ? (paletted-1)/2 : -1;
}
extern "C" int th03_semantic_reads_controls() {
 auto *backend=th03_active_vs_backend;
 return backend && backend->vs_driver && backend->vs_driver->th03_reads_player_controls();
}
extern "C" int th03_semantic_interstitial() {
 auto *backend=th03_active_vs_backend;
 return backend && backend->vs_driver && backend->vs_driver->input_context() == InputContext::interstitial;
}
extern "C" int th03_match_speed() {
 auto *backend=th03_active_vs_backend;
 return backend && backend->vs_process ? backend->vs_process->canonical_state().round_speed : -1;
}
extern "C" int th03_semantic_round() {
 auto *backend=th03_active_vs_backend;
 return backend && backend->vs_process ? static_cast<int>(backend->vs_process->canonical_state().round_id) : -1;
}
extern "C" unsigned th03_semantic_state_hash() {
	auto *backend = th03_active_vs_backend;
	return backend && backend->vs_process ? backend->vs_process->canonical_state().state_hash : 0U;
}
extern "C" unsigned th03_semantic_replay_samples() {
	auto *backend = th03_active_vs_backend;
	auto *document = backend && backend->replay_recorder ? backend->replay_recorder->document() : nullptr;
	return document ? document->session.sample_count : 0U;
}
std::expected<detail::ClassicOpSessionProductionBackend, ClassicOpSessionError>
detail::create_classic_op_session_production_backend(''')

backend_path = root / 'src/app/classic/op/classic_op_session_backend.cpp'
backend_text = backend_path.read_text(encoding='utf-8')
if backend_text.count('\t\tvs_process.reset();') != 3:
    raise SystemExit('Unexpected VS process retirement sites')
backend_path.write_text(backend_text.replace('\t\tvs_process.reset();',
    '\t\tth03_active_vs_backend = selection ? this : nullptr;\n\t\tvs_process.reset();'), encoding='utf-8', newline='\n')

apply_menu(replace)
