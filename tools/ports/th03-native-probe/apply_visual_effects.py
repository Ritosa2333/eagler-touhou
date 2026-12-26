"""Attach display-only drawing to the original MAIN frame publication."""
from pathlib import Path
from shutil import copyfile
import re


def apply_visual_effects(root, replace):
    copyfile(Path(__file__).with_name('eagler-visual.hpp'), root / 'include/th03/eagler_visual.hpp')
    copyfile(Path(__file__).with_name('peer-poses.hpp'), root / 'include/th03/peer_poses.hpp')
    include = '#include "th03/eagler_visual.hpp"'
    intro = 'src/app/classic/op/classic_op_scene.cpp'
    replace(intro, '#include "classic/op/classic_op_scene_internal.hpp"',
            '#include "classic/op/classic_op_scene_internal.hpp"\n#include "th03/eagler_options.hpp"')
    replace(intro, '\t\traster_.set_palette_tone((phase_frame_ & 1U) == 0U ? 200 : 100);',
            '''		// Keep the two original beats, but replace each strobe with
		// a single pulse. The host compositor caps it at 20%.
		raster_.set_palette_tone(static_cast<std::int16_t>(eagler_options::reduced_flash ?
			100 + 12 * std::min<int>(phase_frame_, flash_frames - 1U - phase_frame_) :
			((phase_frame_ & 1U) == 0U ? 200 : 100)));''', count=2)
    round_cpp = 'src/present/main_round.cpp'
    replace(round_cpp, '#include "th03/present/main_round.hpp"',
            '#include "th03/present/main_round.hpp"\n' + include)
    replace(round_cpp, '\tpalette_->set_tone_and_show_now(*raster_, 100);',
            '\tpalette_->set_tone_and_show_now(*raster_, 100);\n\teagler_visual::start(*raster_);', count=2)
    replace(round_cpp, '\tif(!static_->end_frame_swap_and_clear(*raster_)) {',
            '\teagler_visual::publish(*raster_);\n\tif(!static_->end_frame_swap_and_clear(*raster_)) {')
    replace(round_cpp, '\tphase_ = Phase::boss;\n\twarning_lifecycle_seen_ = false;',
            '\teagler_visual::begin(*raster_);\n\tphase_ = Phase::boss;\n\twarning_lifecycle_seen_ = false;')
    replace(round_cpp, '\treturn compose_source_surface(output, *raster_, *tram_, ank);',
            '''	auto surface = compose_source_surface(output, *raster_, *tram_, ank);
	if(surface) {
		surface->eagler_raster = raster_;
		if(eagler_options::reduced_flash) {
			bombs_->eagler_compose_bomb(*palette_, *surface);
			// Only effect presenters write the two playfield colors after
			// the stage palette is installed: Bomb and Boss.
			auto backdrop = surface->eagler_flash_backdrop.value_or(surface->palette_tone > 100 ?
				surface->reduced_flash_palette : surface->graphics_palette);
			for(std::size_t player = 0; player < 2; ++player) {
				const auto base = palette_->eagler_baseline_rgb4(player);
				if(backdrop.colors[player] == base) continue;
				backdrop.colors[player] = base;
				surface->eagler_flash_backdrop = backdrop;
			}
		}
	}
	return surface;''')
    replace('include/th03/present/source_surface.hpp', '\tbool reduced_flash_applied = false;',
            '\tbool reduced_flash_applied = false;\n\tstd::optional<assets::Palette16Rgb4> eagler_flash_backdrop{};'
            '\n\tstd::array<bool, 2> eagler_bomb_opening{};'
            '\n\tbool eagler_selection = false;'
            '\n\tconst Raster *eagler_raster = nullptr;')
    replace('src/app/classic/op/classic_op_session_backend.cpp',
            '\t\treturn practice_menu ? practice_menu->compose_over(*composed, true) :',
            '\t\tcomposed->eagler_selection = selection && raster == &selection->raster();\n'
            '\t\treturn practice_menu ? practice_menu->compose_over(*composed, true) :')

    palette = 'include/th03/present/main_palette.hpp'
    replace(palette, '\t[[nodiscard]] bool baseline_ready() const noexcept;',
            '\t[[nodiscard]] bool baseline_ready() const noexcept;\n'
            '''	[[nodiscard]] assets::Rgb4 eagler_baseline_rgb4(std::size_t index) const noexcept {
		const auto color = baseline_.colors[index];
		return {static_cast<std::uint8_t>(color.r >> 4), static_cast<std::uint8_t>(color.g >> 4),
			static_cast<std::uint8_t>(color.b >> 4)};
	}''')
    replace('include/th03/present/main_bombs.hpp', 'namespace th03::present {',
            'namespace th03::present {\n\nstruct SourceSurface;')
    replace('include/th03/present/main_bombs.hpp', '\tvoid bomb_finished(const BombFinished &finished) noexcept override;',
            '\tvoid bomb_finished(const BombFinished &finished) noexcept override;\n'
            '\tvoid eagler_compose_bomb(const MainPaletteState &, SourceSurface &) const noexcept;')
    bombs = 'src/present/main_bombs.cpp'
    replace(bombs, '#include "th03/present/main_bombs.hpp"',
            '#include "th03/present/main_bombs.hpp"\n' + include)
    replace(bombs, 'namespace th03::present {', '''namespace th03::present {

void MainBombsPresenter::eagler_compose_bomb(
	const MainPaletteState &palette, SourceSurface &surface
) const noexcept
{
	// Save the unlit palette for every active frame, including colored
	// flashes and the exit fade. Stabilize the original late strobe before
	// compositing, without changing the source palette or timing.
	std::int16_t tone = 100;
	unsigned active = 0U;
	std::array<std::optional<assets::Rgb4>, main_bomb_player_count> flashing_entries{};
	const int shown_tone = surface.palette_tone;
	for(std::size_t player = 0; player < activations_.size(); ++player) {
		const auto &bomb = activations_[player];
		if(!bomb.active) continue;
		active |= 1U << player;
		const auto frame = bomb.frame;
		const auto opening_end = bomb.character == Character::mima ? 81U :
			bomb.character == Character::yumemi ? 65U : 64U;
		const auto shown = surface.graphics_palette.colors[player];
		if(frame < opening_end && std::min({shown.r, shown.g, shown.b}) > 11U) {
			surface.eagler_bomb_opening[player] = true;
		}
		switch(bomb.character) {
		case Character::reimu:
			if(frame >= 64U && frame <= 96U && (shown_tone == 100 || shown_tone == 180)) tone = 140;
			break;
		case Character::mima:
			if(frame > 80U && frame < 144U) flashing_entries[player] = assets::Rgb4{3, 0, 0};
			break;
		case Character::ellen:
			if(frame >= 64U && frame < 128U) flashing_entries[player] = assets::Rgb4{8, 4, 5};
			break;
		case Character::kotohime:
			if(frame >= 64U && frame < 128U && (shown_tone == 100 || shown_tone == 170)) tone = 135;
			break;
		case Character::kana:
			if(frame >= 64U && frame < 128U) flashing_entries[player] = assets::Rgb4{5, 5, 5};
			break;
		case Character::chiyuri:
			if(frame >= 64U && frame < 144U && (shown_tone == 60 || shown_tone == 120)) tone = 90;
			break;
		case Character::yumemi:
			if(frame > 64U && frame < 144U && (shown_tone == 60 || shown_tone == 140)) tone = 70;
			break;
		default: break;
		}
	}
	if(active == 0U) return;
	auto effect = tone == 100 ? surface.graphics_palette : raster_->palette_for_tone(tone);
	auto backdrop = tone != 100 || shown_tone > 100 ?
		surface.reduced_flash_palette : surface.graphics_palette;
	const auto component = [tone](int value){
		return static_cast<std::uint8_t>(tone <= 100 ?
			value * tone / 100 : 15 - (15 - value) * (200 - tone) / 100);
	};
	for(std::size_t player = 0; player < flashing_entries.size(); ++player) {
		if((active & (1U << player)) != 0U)
			backdrop.colors[player] = palette.eagler_baseline_rgb4(player);
		if(!flashing_entries[player]) continue;
		const auto stable = *flashing_entries[player];
		effect.colors[player] = {component(stable.r), component(stable.g), component(stable.b)};
	}
	surface.eagler_flash_backdrop = backdrop;
	surface.graphics_palette = effect;
}
''')
    scope = '\tconst eagler_visual::Sprite flash(*raster_, eagler_visual::Blend::flash);\n'
    replace(bombs, 'bool MainBombsPresenter::fill_playfield(std::uint8_t player) noexcept\n{\n',
            'bool MainBombsPresenter::fill_playfield(std::uint8_t player) noexcept\n{\n' + scope)
    replace(bombs, '\tconst auto &image = *mrs_.images[player];', scope + '\tconst auto &image = *mrs_.images[player];')
    characters = 'src/present/main_bombs_characters.cpp'
    replace(characters, '#include "th03/present/main_bombs.hpp"',
            '#include "th03/present/main_bombs.hpp"\n' + include)
    replace(characters, '\tconst auto cel = ((frame & 3U) < 2U) ? 1U : 0U;',
            scope +
            '\tconst auto cel = (!eagler_options::reduced_flash && (frame & 3U) < 2U) ? 1U : 0U;')
    for name, args in (
        ('reimu', '\n\tstd::uint8_t player,\n\tstd::int16_t shift\n'),
        ('mima', '\n\tstd::uint8_t player,\n\tstd::int16_t shift\n'),
        ('ellen', 'std::uint8_t player'),
        ('yumemi_triangles', '\n\tstd::uint8_t player,\n\tstd::uint8_t frame\n'),
    ):
        entry = f'bool MainBombsPresenter::draw_{name}({args}) noexcept\n{{\n'
        replace(characters, entry, entry + scope)
    replace(characters, '\tconst auto twice_radius = wrap_word(', scope + '\tconst auto twice_radius = wrap_word(')
    add_flash_scopes(replace, include)
    separate_bomb_rings(replace)

    warning = 'src/present/main_warning_gauge.cpp'
    replace(warning, '#include "th03/present/main_warning_gauge.hpp"',
            '#include "th03/present/main_warning_gauge.hpp"\n' + include)
    replace(warning, '!mrs_put_8(', '!eagler_visual::portrait(', count=2)
    disable_warning_flashes(replace, warning)
    replace(warning, '\tnext_interstitial_sample_++;',
            '\teagler_visual::held_warning = eagler_options::reduced_flash;\n\tnext_interstitial_sample_++;')
    replace('src/present/cels.cpp', '\tconst auto current = raster.pixel(raster.access_page(), destination);',
            '\tif(!clear && color == 0U) return true;\n'
            '\tif(clear) return raster.plot(destination, color);\n'
            '\tconst auto current = raster.pixel(raster.access_page(), destination);')
    # MRS applies the color planes to the whole 32-pixel group, even
    # outside individual alpha bits. Skip only completely empty groups.
    replace('src/present/cels.cpp', '\t\t\t\tany_alpha = any_alpha || cel_bit(*image.cel.alpha, image.cel, x, y);\n\t\t\t}',
            '\t\t\t\tany_alpha = any_alpha || cel_bit(*image.cel.alpha, image.cel, x, y);\n\t\t\t}\n'
            '\t\t\tif(!any_alpha) continue;')
    replace('src/present/cels.cpp', 'any_alpha ? cel_color(image.cel, x, y) : 0U',
            'cel_color(image.cel, x, y)')

    raster_cpp = 'src/present/raster.cpp'
    # Both explosion families use the ordinary unstriped SPRITE16 path.
    # Read each alpha byte once and emit its set bits in original X order.
    replace('include/th03/present/raster.hpp', '\t[[nodiscard]] bool plot(Point point, Index4 color) noexcept;',
            '''	[[nodiscard]] bool plot(Point point, Index4 color) noexcept;
	void blit_sprite_rows(BitSource mask, std::size_t source, std::size_t destination,
		std::size_t width, int rows) noexcept;''')
    replace(raster_cpp, '#include "th03/present/raster.hpp"', '#include <bit>\n#include "th03/present/raster.hpp"')
    replace(raster_cpp, 'bool Raster::plot(Point point, Index4 color) noexcept {',
            '''void Raster::blit_sprite_rows(BitSource mask, std::size_t source, std::size_t destination,
	std::size_t width, int rows) noexcept
{
	auto &pixels = pages_[static_cast<std::size_t>(access_page_)];
	const bool record = eagler_visual::active(*this, access_page_);
	for(int y = 0; y < rows; ++y, source += graphics_width, destination += graphics_width) {
		for(std::size_t x = 0; x < width; x += 8) {
			unsigned bits = mask.bits[(source + x) / 8];
			while(bits) {
				const auto bit = 8U - static_cast<unsigned>(std::bit_width(bits));
				bits ^= 0x80U >> bit;
				const auto offset = destination + x + bit;
				const auto color = pixels[eagler_visual::area + source + x + bit];
				pixels[offset] = color;
				if(record) eagler_visual::drawing.writes.push_back(
					static_cast<std::uint32_t>(offset << 4) | color);
			}
		}
	}
}

bool Raster::plot(Point point, Index4 color) noexcept {''')
    replace('src/present/sprite16.cpp', '\tfor(std::int32_t y = 0; y < draw_height; ++y) {',
            '''	if(style.write_mask == 0xFFFFU && !style.monochrome_color &&
		style.overlap == Sprite16Overlap::clear && horizontal.left >= 0 &&
		horizontal.left + horizontal.width <= graphics_width) {
		raster.blit_sprite_rows(*positive, source_top * graphics_width + source_left,
			static_cast<std::size_t>(raw_top * graphics_width + horizontal.left),
			horizontal.width, draw_height);
		return true;
	}

	for(std::int32_t y = 0; y < draw_height; ++y) {''')
    planar = 'src/present/planar.cpp'
    for path in (raster_cpp, planar):
        replace(path, '#include "th03/present/raster.hpp"',
                '#include "th03/present/raster.hpp"\n' + include)
    replace(raster_cpp, '\tpages_[access][page_offset(point.x, point.y)] = color;',
            '\tconst auto offset = page_offset(point.x, point.y);\n'
            '\teagler_visual::write(*this, access_page_, offset, color);\n\tpages_[access][offset] = color;')
    # The MAIN playfield primarily uses plot(), but background fills and some
    # cels use the bulk paths. Retain their write order with the sprite list.
    for path in (raster_cpp, planar):
        source = root / path
        code = source.read_text(encoding='utf-8')
        code = re.sub(
            r'pages_\[(access|destination_page)\]\[page_offset\(destination_x, destination_y\)\]\s*=\s*([^;]+);',
            lambda m: 'eagler_visual::store(*this, ' +
                ('access_page_' if m[1] == 'access' else 'destination') +
                ', pages_[' + m[1] + '], page_offset(destination_x, destination_y), ' + m[2] + ');',
            code)
        source.write_text(code, encoding='utf-8', newline='\n')
    # Opaque MRS images and plane overlays write via a pixel reference, not
    # plot() or the direct assignment paths above.
    replace(planar, '''					destination_color | source_color
				);
			}''', '''					destination_color | source_color
				);
			}
			eagler_visual::write(*this, access_page_, page_offset(destination_x, destination_y), destination_color);''')
    replace(planar, '''				) ? plane_mask : 0U)
			);''', '''				) ? plane_mask : 0U)
			);
			eagler_visual::write(*this, access_page_, page_offset(destination_x, destination_y), destination_color);''')
    replace(raster_cpp, '\t\tstd::fill(\n\t\t\tpages_[access].begin()',
            '''		eagler_visual::fill(*this, access_page_, first, last, color);
		std::fill(
			pages_[access].begin()''')
    replace(raster_cpp, '''	for(auto &pixel_value : pages_[access]) {
		pixel_value = static_cast<Index4>(pixel_value & keep_mask);
	}''',
            '''	for(std::size_t i = 0; i < pages_[access].size(); ++i) {
		eagler_visual::store(*this, access_page_, pages_[access], i,
			static_cast<Index4>(pages_[access][i] & keep_mask));
	}''')
    replace(raster_cpp, '\t\t\t*pixel = static_cast<Index4>(*pixel | plane_mask);',
            '''			eagler_visual::store(*this, access_page_, pages_[access],
				static_cast<std::size_t>(pixel - pages_[access].begin()),
				static_cast<Index4>(*pixel | plane_mask));''')
    replace(raster_cpp, '\tpages_ = std::move(source.pages_);',
            '\teagler_visual::start(*this, false);\n\tpages_ = std::move(source.pages_);')
    restore = 'src/app/main/main_process.cpp'
    restore_header = 'include/th03/app/main/main_process.hpp'
    replace(restore_header, 'namespace th03::app {',
            'namespace th03::eagler_visual { struct Checkpoint; }\n\nnamespace th03::app {')
    replace(restore_header, 'MainProcessRollbackSnapshot &recovery_scratch\n',
            'MainProcessRollbackSnapshot &recovery_scratch,\n'
            '\t\tconst eagler_visual::Checkpoint *compositor = nullptr\n')
    replace(restore, '#include "th03/app/main/main_process.hpp"',
            '#include "th03/app/main/main_process.hpp"\n' + include)
    replace(restore, 'MainProcessRollbackSnapshot &recovery_scratch\n',
            'MainProcessRollbackSnapshot &recovery_scratch,\n\tconst eagler_visual::Checkpoint *compositor\n')
    replace(restore, '\treturn {};\n}\n\nstd::expected<SessionTransition, MainProcessError>',
            '\tif(compositor) eagler_visual::restore(impl_->raster, *compositor);\n'
            '\telse eagler_visual::start(impl_->raster);\n'
            '\treturn {};\n}\n\nstd::expected<SessionTransition, MainProcessError>')

    for name in ('background', 'bullets', 'entities', 'boss'):
        path = f'src/present/main_{name}.cpp'
        text = (root / path).read_text(encoding='utf-8')
        anchor = text.splitlines()[0]
        replace(path, anchor, anchor + '\n' + include)
    add_motion_scopes(replace)
    players = 'src/present/main_players.cpp'
    replace(players, '#include "th03/present/main_players_bullets.hpp"',
            '#include "th03/present/main_players_bullets.hpp"\n#include "th03/peer_poses.hpp"')
    replace(players, '\t// player_render(): P1 base/defeat, then P2 base/defeat.',
            '''	th03::peer_poses::Pose peer_pose{};
	const int opponent = th03::peer_poses::seat;
	if(opponent >= 0) {
		const auto peer = static_cast<std::size_t>(opponent);
		const auto &fact = players[peer];
		peer_pose = th03::peer_poses::record({
			.x = foreground_x(context, fact.center_x, peer) - context.playfield_fg_shift_x[peer] - 16,
			.y = signed_shift_right(fact.center_y, 5U) - 8,
			.frame_in_round = context.round_or_result_frame,
			.round = context.round_id,
			.cel = static_cast<std::uint8_t>(player_poses_[peer]),
			.alive = fact.lose_anim_time == 0U,
		});
		const int x = peer_pose.x + context.playfield_fg_shift_x[peer];
		th03::peer_poses::drawing = peer_pose.alive ?
			((peer_pose.y + 512) << 11) | (x + 512) : -1;
	}
	// player_render(): P1 base/defeat, then P2 base/defeat.''')
    replace(players, '\t\tconst auto pose = static_cast<std::size_t>(player_poses_[player]);\n\t\tconst Point position{',
            '\t\tconst bool peer = static_cast<int>(player) == opponent;\n'
            '\t\tconst auto pose = peer ? peer_pose.cel : static_cast<std::size_t>(player_poses_[player]);\n'
            '\t\tconst Point position = peer ? Point{peer_pose.x + context.playfield_fg_shift_x[player], peer_pose.y * 2} : Point{')
    replace(players, '\t\tconst auto left = wrap_signed_word(\n\t\t\tforeground_x(context, fact.center_x, player) - 16\n\t\t);',
            '\t\tconst bool peer = static_cast<int>(player) == opponent;\n'
            '\t\tconst auto left = wrap_signed_word(peer ? peer_pose.x + context.playfield_fg_shift_x[player] :\n'
            '\t\t\tforeground_x(context, fact.center_x, player) - 16);\n'
            '\t\tconst auto raw_top = peer ? peer_pose.y : signed_shift_right(fact.center_y, 5U) - 8;')
    replace(players, '(static_cast<std::size_t>(player_poses_[player]) * 3U)',
            '((peer ? peer_pose.cel : static_cast<std::size_t>(player_poses_[player])) * 3U)')
    replace(players, '{left, signed_shift_right(fact.center_y, 5U) - 8},', '{left, raw_top},')
    replace(players, '{left, signed_shift_right(fact.center_y, 5U) - 15},', '{left, raw_top - 7},')


def disable_warning_flashes(replace, warning):
    reduced = 'eagler_options::reduced_flash'
    for ordinal, separator in (('ordinal', ' '), ('sample.ordinal', '\n\t\t')):
        old = (f'\tpalette_->set_tone_and_show_now(\n'
               f'\t\t*raster_,{separator}'
               f'static_cast<std::int16_t>(100 + (50 * ({ordinal} & 1U)))\n\t);')
        replace(warning, old, f'\tif(!{reduced}) {{\n\t' + old.replace('\n', '\n\t') + '\n\t}')
    replace(warning, '\t\t\tstarted.boss_level,\n\t\t\ttram_white',
            '\t\t\tstarted.boss_level,\n'
            f'\t\t\t{reduced} ? attack_attribute(started.next_attacks[player]) : tram_white')
    replace(warning, '!clear_warning_text(player) || !restore_opponent(player)',
            f'!clear_warning_text(player) || (!{reduced} && !restore_opponent(player))')
    replace(warning, '(lifecycle.warning_step_after & 1U) != 0U) {\n\t\t\tif(!restore_opponent(player) || !put_warning_text(',
            f'({reduced} || (lifecycle.warning_step_after & 1U) != 0U)) {{\n'
            f'\t\t\tif((!{reduced} && !restore_opponent(player)) || !put_warning_text(')
    replace(warning, '\tcolor.r = ramp_value_[player];\n\treturn palette_->set_entry_deferred(*raster_, opponent, color);',
            '\tcolor.r = ramp_value_[player];\n'
            f'\treturn {reduced} || palette_->set_entry_deferred(*raster_, opponent, color);')
    replace(warning, '\tif(!palette_->restore_entry_deferred(\n\t\t*raster_, static_cast<std::uint8_t>(finished.target)',
            f'\tif(!{reduced} && !palette_->restore_entry_deferred(\n'
            '\t\t*raster_, static_cast<std::uint8_t>(finished.target)')


def add_flash_scopes(replace, include):
    scope = 'const eagler_visual::Sprite flash(*raster_, eagler_visual::Blend::flash);'
    for name, header in (('effects', 'effects'), ('result', 'hud_result')):
        path = f'src/present/main_{name}.cpp'
        anchor = f'#include "th03/present/main_{header}.hpp"'
        replace(path, anchor, anchor + '\n' + include)
    effects = 'src/present/main_effects.cpp'
    # Attack markers share this presenter with Bomb rings but stay opaque.
    replace(effects, '\t\tconst auto clip = common_effect_clips[',
            '''		const eagler_visual::Sprite flash(*raster_, effect.eagler_bomb ?
			eagler_visual::Blend::flash : eagler_visual::Blend::opaque);
		const auto clip = common_effect_clips[''')
    boss = 'src/present/main_boss.cpp'
    # Materialization is the Boss arrival cue; classify only active hit cels as flashes.
    replace(boss, '\t\tif(boss.hit != 0U) {\n\t\t\treturn put(',
            '\t\tif(boss.hit != 0U) {\n\t\t\t' + scope + '\n\t\t\treturn put(', count=3)
    replace(boss, '\t\t} else if(boss.hit != 0U) {\n\t\t\tif(!put(',
            '\t\t} else if(boss.hit != 0U) {\n\t\t\t' + scope + '\n\t\t\tif(!put(')
    replace(boss, '\t\t\tif(!put(hit, position, clip)) {',
            '''			if(eagler_options::reduced_flash && !put(base, position, clip)) return false;
			''' + scope + '\n\t\t\tif(!put(hit, position, clip)) {')
    replace(boss, '\t\tif(!put(body_source, position, clip)) {',
            '''		if(![&]{
			if(eagler_options::reduced_flash && boss.hit != 0U && !put(base, position, clip)) return false;
			const eagler_visual::Sprite flash(*raster_, boss.hit != 0U ?
				eagler_visual::Blend::flash : eagler_visual::Blend::opaque);
			return put(body_source, position, clip);
		}()) {''', count=4)
    # Hyper's alternating gauge background and fill communicate player state.
    # Leave both in the original, unblended gauge presenter.
    result = 'src/present/main_result.cpp'
    replace(result, '\t\tif(!points_put(\n\t\t\t*raster_,\n\t\t\tscore_font_,\n\t\t\tstatic_cast<std::int32_t>(40U + (player * 320U)),',
            '''		if(eagler_options::reduced_flash && color != 12U && !points_put(
			*raster_, score_font_, static_cast<std::int32_t>(40U + (player * 320U)),
			24, combo.bonus_total, 12U, true
		)) {
			status_ = MainHudResultStatus::draw_failed;
			return;
		}
		const eagler_visual::Sprite flash(*raster_, color == 12U ?
			eagler_visual::Blend::opaque : eagler_visual::Blend::flash);
		if(!points_put(
			*raster_,
			score_font_,
			static_cast<std::int32_t>(40U + (player * 320U)),''')


def separate_bomb_rings(replace):
    # Capture the effect's origin when it spawns rather than reading the
    # player's current Bomb state: both kinds can coexist in the same field.
    replace('include/th03/core/observer.hpp',
            '\tstd::uint8_t initial_angle = 0;\n\n\tfriend bool operator==(\n\t\tconst CommonEffectSpawned &',
            '\tstd::uint8_t initial_angle = 0;\n\tbool eagler_bomb = false;\n\n'
            '\tfriend bool operator==(\n\t\tconst CommonEffectSpawned &')
    frame = 'src/core/frame.cpp'
    replace(frame, '\tstd::uint8_t initial_angle = 0U\n) noexcept',
            '\tstd::uint8_t initial_angle = 0U,\n\tbool eagler_bomb = false\n) noexcept')
    replace(frame, '\t\t.initial_angle = initial_angle,', '\t\t.initial_angle = initial_angle,\n\t\t.eagler_bomb = eagler_bomb,')
    bombs = 'src/core/frame/characters/bombs.inl'
    for tail, count in (('\t\t\t\t\t\t144 << 4, 184 << 4, player_id', 3),
                        ('static_cast<std::int16_t>(random_y % (368U << 4U)),\n\t\t\t\t\t\t\tplayer_id', 1),
                        ('center_x, 368 << 4, player_id', 1)):
        replace(bombs, tail, tail + ', 0U, true', count=count)
    replace(frame, '\tstd::uint8_t player_id\n) noexcept\n{\n\tconst auto random_word = randring_next16(state);',
            '\tstd::uint8_t player_id,\n\tbool eagler_bomb = false\n) noexcept\n'
            '{\n\tconst auto random_word = randring_next16(state);')
    replace(frame, '\t\tstatic_cast<std::uint8_t>(random_word)\n',
            '\t\tstatic_cast<std::uint8_t>(random_word), eagler_bomb\n')
    for tail, count in (
        ('radius),\n\t\t\t\t\t\t184 << 4, player_id', 2),
        ('std::int16_t{184 << 4}, radius),\n\t\t\t\t\t\tplayer_id', 2),
        ('state, observer, 144 << 4, 184 << 4, player_id', 1),
    ):
        replace(bombs, tail, tail + ', true', count=count)
    effects_hpp = 'include/th03/present/main_effects.hpp'
    replace(effects_hpp, '\t\tstd::uint8_t angle = 0U;', '\t\tstd::uint8_t angle = 0U;\n\t\tbool eagler_bomb = false;')
    effects = 'src/present/main_effects.cpp'
    for path in (effects_hpp, effects):
        replace(path, 'std::uint8_t initial_angle\n', 'std::uint8_t initial_angle,\n' +
                ('\t\t' if path == effects_hpp else '\t') + 'bool eagler_bomb\n')
    replace(effects, 'auto &effect = common_effects_[common_effect_cursor_];',
            'auto &effect = common_effects_[common_effect_cursor_];\n\teffect.eagler_bomb = eagler_bomb;')
    replace(effects, '\t\tspawn.initial_angle\n', '\t\tspawn.initial_angle,\n\t\tspawn.eagler_bomb\n')
    replace(effects, '\t\t\tstep.fg_shift_x_at_effects,\n\t\t\t0U',
            '\t\t\tstep.fg_shift_x_at_effects,\n\t\t\t0U,\n\t\t\ttrue')
    replace('include/th03/present/main_rollback.hpp',
            '\tstd::uint8_t angle = 0U;\n\tfriend bool operator==(\n\t\tconst MainRollbackCommonEffect &',
            '\tstd::uint8_t angle = 0U;\n\tbool eagler_bomb = false;\n'
            '\tfriend bool operator==(\n\t\tconst MainRollbackCommonEffect &')
    replace('src/present/main_rollback.cpp', '\t\t\tsource.radius_delta,\n\t\t\tsource.angle,',
            '\t\t\tsource.radius_delta,\n\t\t\tsource.angle,\n\t\t\tsource.eagler_bomb,', count=2)


def add_motion_scopes(replace):
    # Players and their charge rings use the current simulation pose.
    # World sprites interpolate, but the controls and hit markers stay aligned.
    background = 'src/present/main_background.cpp'
    replace(background, '\t\tif(!draw_dot(records_[slot])) {',
            '''		const auto &record = records_[slot];
		const eagler_visual::Sprite scope(*raster_, eagler_visual::Kind::background,
			slot, static_cast<unsigned>(kind_), -1,
			{record.x_q12_4 >> 4, record.y_q12_4 >> 5});
		if(!draw_dot(record)) {''')
    replace(background, '\t\tif(!draw_sprite(records_[slot], slot, frame_mod_4096, false)) {',
            '''		const auto &record = records_[slot];
		const eagler_visual::Sprite scope(*raster_, eagler_visual::Kind::background,
			slot, static_cast<unsigned>(kind_), -1,
			{record.x_q12_4 >> 4, record.y_q12_4 >> 5});
		if(!draw_sprite(record, slot, frame_mod_4096, false)) {''')
    entities = 'src/present/main_entities.cpp'
    replace(entities, '\tshot_cels_[slot] = 0U;',
            '\teagler_visual::respawn(*raster_, eagler_visual::Kind::shot, slot);\n\tshot_cels_[slot] = 0U;')
    replace(entities, '\t\tconst auto top = foreground_y(shot.topleft_y);',
            '''		const auto top = foreground_y(shot.topleft_y);
		const eagler_visual::Sprite scope(*raster_, eagler_visual::Kind::shot,
			slot, player, -1, {left, top / 2});''')
    # Explosion cels already animate at the right cadence and use sharp
    # pixel edges. Only interpolate the moving actors, never their breakup.
    for actor, classification_type in (('enemy', 'EnemyClassification'),
                                       ('fireball', 'FireballClassification')):
        anchor = f'''		if(!sprite16_put(
			*raster_,
			*staging_,
			source,
			centered_position(
				context,
				{actor}.center_x,
				{actor}.center_y,
				player,
				logical_size
			),'''
        replace(entities, anchor, f'''		const auto position = centered_position(
			context, {actor}.center_x, {actor}.center_y, player, logical_size
		);
		const eagler_visual::Sprite scope(*raster_, eagler_visual::Kind::{actor},
			static_cast<std::size_t>({actor}.slot), player * 8 + static_cast<unsigned>(classification),
			{actor}.frame, {{position.x, position.y / 2}},
			classification != {classification_type}::explosion);
		if(!sprite16_put(
			*raster_,
			*staging_,
			source,
			position,''')
    bullets = 'src/present/main_bullets.cpp'
    replace(bullets, '\t\tif(!pellet_put(',
            '''		const eagler_visual::Sprite scope(*raster_, eagler_visual::Kind::bullet,
			static_cast<std::size_t>(bullet.slot), player * 256 + bullet.flag.raw,
			bullet.age, {left, top});
		if(!pellet_put(''')
    for cel, x, y, size, trail in (
        ('cels[trail_cel_order[trail]]', 'point.x', 'point.y', 'bullet16_size', 'trail + 1'),
        ('cels[main_cel]', 'bullet.center_x', 'bullet.center_y', 'bullet16_size', '0'),
    ):
        tabs = '\t' * (4 if trail != '0' else 2)
        inner = tabs + '\t'
        old = f'''{tabs}if(!sprite16_put_noclip(
{inner}*raster_,
{inner}*staging_,
{inner}{cel},
{inner}centered_position(
{inner}	context,
{inner}	{x},
{inner}	{y},
{inner}	player,
{inner}	{size}
{inner})'''
        replace(bullets, old, f'''{tabs}const auto position = centered_position(context, {x}, {y}, player, {size});
{tabs}const eagler_visual::Sprite scope(*raster_, eagler_visual::Kind::bullet16,
{inner}slot * 5 + {trail}, player * 256 + bullet.flag.raw, bullet.age,
{inner}{{position.x, position.y / 2}});
{tabs}if(!sprite16_put_noclip(
{inner}*raster_,
{inner}*staging_,
{inner}{cel},
{inner}position''')
    replace('src/present/main_boss.cpp', '\tauto position = body_position(context, boss, character_raw, target);',
            '''	auto position = body_position(context, boss, character_raw, target);
	const eagler_visual::Sprite scope(*raster_, eagler_visual::Kind::boss,
		target, character_raw * 256U + boss.state, -1, {position.x, position.y / 2},
		!eagler_options::reduced_flash || boss.hit == 0U);''')
