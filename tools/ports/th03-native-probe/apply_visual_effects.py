"""Attach display-only drawing to the original MAIN frame publication."""
from pathlib import Path
from shutil import copyfile
import re


def apply_visual_effects(root, replace):
    copyfile(Path(__file__).with_name('eagler-visual.hpp'), root / 'include/th03/eagler_visual.hpp')
    include = '#include "th03/eagler_visual.hpp"'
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
		}
	}
	return surface;''')
    replace('include/th03/present/source_surface.hpp', '\tbool reduced_flash_applied = false;',
            '\tbool reduced_flash_applied = false;\n\tstd::optional<assets::Palette16Rgb4> eagler_bomb_backdrop{};'
            '\n\tstd::array<std::optional<assets::Rgb4>, 2> eagler_bomb_opening{};'
            '\n\tconst Raster *eagler_raster = nullptr;')

    palette = 'include/th03/present/main_palette.hpp'
    replace(palette, '\t[[nodiscard]] bool baseline_ready() const noexcept;',
            '\t[[nodiscard]] bool baseline_ready() const noexcept;\n'
            '\t[[nodiscard]] auto eagler_baseline_color(std::size_t index) const noexcept { return baseline_.colors[index]; }')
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
	// Keep the opening animation and soften only its bright palette entry.
	// In the looping phase use
	// the midpoint of the authored colors/tones, with each player's color
	// tracked separately. Nothing is written back to the emulated palette.
	std::int16_t tone = 100;
	std::array<std::optional<assets::Rgb4>, main_bomb_player_count> flashing_entries{};
	const int shown_tone = surface.palette_tone;
	for(std::size_t player = 0; player < activations_.size(); ++player) {
		const auto &bomb = activations_[player];
		if(!bomb.active) continue;
		const auto frame = bomb.frame;
		const auto opening_end = bomb.character == Character::mima ? 81U :
			bomb.character == Character::yumemi ? 65U : 64U;
		const auto shown = surface.graphics_palette.colors[player];
		if(frame < opening_end && std::min({shown.r, shown.g, shown.b}) > 11U) {
			const auto base = palette.eagler_baseline_color(player);
			surface.eagler_bomb_opening[player] = assets::Rgb4{
				static_cast<std::uint8_t>(base.r >> 4), static_cast<std::uint8_t>(base.g >> 4),
				static_cast<std::uint8_t>(base.b >> 4)};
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
	if(tone == 100 && !flashing_entries[0] && !flashing_entries[1]) return;
	auto effect = tone == 100 ? surface.graphics_palette : raster_->palette_for_tone(tone);
	auto backdrop = tone == 100 ? surface.graphics_palette : surface.reduced_flash_palette;
	const auto component = [tone](int value){
		return static_cast<std::uint8_t>(tone <= 100 ?
			value * tone / 100 : 15 - (15 - value) * (200 - tone) / 100);
	};
	for(std::size_t player = 0; player < flashing_entries.size(); ++player) {
		if(!flashing_entries[player]) continue;
		const auto color = palette.eagler_baseline_color(player);
		backdrop.colors[player] = {static_cast<std::uint8_t>(color.r >> 4),
			static_cast<std::uint8_t>(color.g >> 4), static_cast<std::uint8_t>(color.b >> 4)};
		const auto stable = *flashing_entries[player];
		effect.colors[player] = {component(stable.r), component(stable.g), component(stable.b)};
	}
	surface.eagler_bomb_backdrop = backdrop;
	surface.graphics_palette = effect;
}
''')
    replace(bombs, '\tconst auto &image = *mrs_.images[player];',
            '\tconst eagler_visual::Sprite scope(*raster_, eagler_visual::Blend::bomb);\n'
            '\tconst auto &image = *mrs_.images[player];')
    marisa = 'src/present/main_bombs_characters.cpp'
    replace(marisa, '#include "th03/present/main_bombs.hpp"',
            '#include "th03/present/main_bombs.hpp"\n' + include)
    replace(marisa, 'const auto cel = ((frame & 3U) < 2U) ? 1U : 0U;',
            'const eagler_visual::Sprite scope(*raster_, eagler_visual::Blend::bomb);\n'
            '\tconst auto cel = (!eagler_options::reduced_flash && (frame & 3U) < 2U) ? 1U : 0U;')
    replace(marisa, 'bool MainBombsPresenter::draw_ellen(std::uint8_t player) noexcept\n{',
            'bool MainBombsPresenter::draw_ellen(std::uint8_t player) noexcept\n{\n'
            '\tconst eagler_visual::Sprite scope(*raster_, eagler_visual::Blend::bomb);')
    replace(marisa, '\t\treturn (frame >= 96U) || draw_reimu(player, shake(frame));',
            '\t\treturn (frame >= 96U) || [&]{\n'
            '\t\t\tconst eagler_visual::Sprite scope(*raster_, eagler_visual::Blend::bomb);\n'
            '\t\t\treturn draw_reimu(player, shake(frame));\n\t\t}();')
    replace(marisa, '\t\treturn (frame >= 128U) || draw_rikako(player, frame);',
            '\t\treturn (frame >= 128U) || [&]{\n'
            '\t\t\tconst eagler_visual::Sprite scope(*raster_, eagler_visual::Blend::bomb);\n'
            '\t\t\treturn draw_rikako(player, frame);\n\t\t}();')

    warning = 'src/present/main_warning_gauge.cpp'
    replace(warning, '#include "th03/present/main_warning_gauge.hpp"',
            '#include "th03/present/main_warning_gauge.hpp"\n' + include)
    replace(warning, '!mrs_put_8(', '!eagler_visual::portrait(', count=2)
    replace('src/present/cels.cpp', '\tconst auto current = raster.pixel(raster.access_page(), destination);',
            '\tif(!clear && color == 0U) return true;\n'
            '\tconst auto current = raster.pixel(raster.access_page(), destination);')

    raster_cpp = 'src/present/raster.cpp'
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
    replace(restore, '#include "th03/app/main/main_process.hpp"',
            '#include "th03/app/main/main_process.hpp"\n' + include)
    replace(restore, '\tconst auto visual = present::restore_rollback_visual(',
            '\teagler_visual::start(impl_->raster, false);\n\tconst auto visual = present::restore_rollback_visual(')

    for name in ('background', 'bullets', 'entities', 'boss'):
        path = f'src/present/main_{name}.cpp'
        text = (root / path).read_text(encoding='utf-8')
        anchor = text.splitlines()[0]
        replace(path, anchor, anchor + '\n' + include)
    add_motion_scopes(replace)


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
    for actor, source, size in (('enemy', 'source', 'logical_size'),
                                ('fireball', 'source', 'logical_size')):
        anchor = f'''		if(!sprite16_put(
			*raster_,
			*staging_,
			{source},
			centered_position(
				context,
				{actor}.center_x,
				{actor}.center_y,
				player,
				{size}
			),'''
        replace(entities, anchor, f'''		const auto position = centered_position(
			context, {actor}.center_x, {actor}.center_y, player, {size}
		);
		const eagler_visual::Sprite scope(*raster_, eagler_visual::Kind::{actor},
			static_cast<std::size_t>({actor}.slot), player * 8 + static_cast<unsigned>(classification),
			{actor}.frame, {{position.x, position.y / 2}});
		if(!sprite16_put(
			*raster_,
			*staging_,
			{source},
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
		target, character_raw * 256U + boss.state, -1, {position.x, position.y / 2});''')
