#include <array>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <span>
#include <utility>
#include <vector>

#include <emscripten/emscripten.h>

#include "th03/app/direct_vs/direct_vs_launch.hpp"
#include "th03/app/main/main_direct_vs_runner.hpp"
#include "th03/app/runtime/host_surface.hpp"
#include "th03/eagler_visual.hpp"
#include "th03/present/main_boss.hpp"
#include "th03/present/main_effects.hpp"
#include "th03/present/main_entities.hpp"
#include "th03/present/main_players_bullets.hpp"
#include "th03/present/main_warning_gauge.hpp"

namespace {
std::unique_ptr<th03::app::MainDirectVsRunner> runner;
std::vector<th03::present::ComposedPixel> pixels(th03::present::graphics_page_pixels);
std::array<std::byte, 640U * 400U * 4U> rgba{};
std::uint64_t tick = 0;

th03::assets::BfntSheet blank_sheet(std::uint16_t height, std::uint16_t count)
{
	using namespace th03::assets;
	BfntSheet sheet{};
	sheet.consumer = BfntConsumerPolicy::superimpose;
	sheet.header.pixel_width = 32;
	sheet.header.pixel_height = height;
	sheet.header.last_code = count - 1;
	PlanarBitmap4 glyph{};
	glyph.row_order = PlanarRowOrder::top_to_bottom;
	glyph.bit_order = PlanarBitOrder::most_significant_bit_left;
	for(auto &plane : glyph.color_planes) plane.resize(4 * height);
	for(std::uint16_t code = 0; code < count; ++code) sheet.glyphs.push_back({code, glyph});
	return sheet;
}

th03::assets::MrsImage warning_portrait(th03::assets::MrsOrientation orientation)
{
	using namespace th03::assets;
	constexpr std::size_t plane_size = 36 * 184;
	MrsImage image{};
	image.orientation = orientation;
	auto &cel = image.cel;
	cel.pixel_width = 288;
	cel.pixel_height = 184;
	cel.bitplane_size = plane_size;
	cel.offset_at_bottom_left = 183 * 80;
	cel.vram_dword_width = 9;
	cel.row_order = PlanarRowOrder::bottom_to_top;
	cel.bit_order = PlanarBitOrder::most_significant_bit_left;
	cel.alpha = std::vector<std::uint8_t>(plane_size, 0xff);
	for(auto &plane : cel.color_planes) plane.resize(plane_size);
	cel.color_planes[0].assign(plane_size, 0xff);
	return image;
}
}

extern "C" {
EMSCRIPTEN_KEEPALIVE int th03_visual_test_white_tone()
{
	using namespace th03::present;
	namespace visual = th03::eagler_visual;
	SourceSurface surface{
		.pixels = std::span<const ComposedPixel, graphics_page_pixels>(pixels.data(), pixels.size()),
		.palette_tone = 200,
	};
	surface.graphics_palette.colors[0] = {15, 15, 15};
	surface.reduced_flash_palette.colors[0] = {0, 5, 10};
	th03::eagler_options::reduced_flash = true;
	visual::render(surface, rgba, 256);
	const bool white = rgba[0] == std::byte{51} && rgba[1] == std::byte{119} && rgba[2] == std::byte{187};
	rgba[0] = std::byte{0};
	surface.palette_tone = 50;
	visual::render(surface, rgba, 256);
	th03::eagler_options::reduced_flash = false;
	return white && rgba[0] == std::byte{0};
}

EMSCRIPTEN_KEEPALIVE int th03_visual_test_portrait_blend()
{
	using namespace th03::present;
	namespace visual = th03::eagler_visual;
	Raster raster;
	th03::eagler_options::reduced_flash = true;
	visual::start(raster);
	const bool backdrop = raster.plot({1, 0}, 1) && raster.plot({2, 0}, 1);
	bool ink;
	{
		const visual::Sprite portrait(raster);
		ink = raster.plot({1, 0}, 2) && raster.plot({2, 0}, 2);
	}
	const bool overlay = raster.plot({2, 0}, 3);
	visual::publish(raster);
	SourceSurface surface{
		.pixels = std::span<const ComposedPixel, graphics_page_pixels>(pixels.data(), pixels.size()),
		.raster_mode = RasterMode::zoomed_200_upper,
		.eagler_raster = &raster,
	};
	surface.graphics_palette.colors[1] = {0, 0, 15};
	surface.graphics_palette.colors[2] = {15, 0, 0};
	surface.graphics_palette.colors[3] = {0, 15, 0};
	visual::render(surface, rgba, 256);
	visual::reset();
	th03::eagler_options::reduced_flash = false;
	return backdrop && ink && overlay &&
		rgba[4] == std::byte{204} && rgba[5] == std::byte{0} && rgba[6] == std::byte{51} &&
		rgba[8] == std::byte{0} && rgba[9] == std::byte{255} && rgba[10] == std::byte{0};
}

EMSCRIPTEN_KEEPALIVE int th03_visual_test_bomb_blend()
{
	using namespace th03::present;
	namespace visual = th03::eagler_visual;
	Raster raster;
	th03::eagler_options::reduced_flash = true;
	visual::start(raster);
	const bool backdrop = raster.plot({1, 0}, 1) && raster.plot({2, 0}, 1) && raster.plot({3, 0}, 1) &&
		raster.clear({8, 0, 8, 1}, 1);
	bool ink;
	{
		const visual::Sprite bomb(raster, visual::Blend::flash);
		ink = raster.plot({1, 0}, 2) && raster.plot({1, 0}, 2) && raster.plot({2, 0}, 2);
	}
	{
		// The opaque MRS path used by Bomb writes a whole rectangular image.
		const std::array<std::uint8_t, 1> off{0}, on{0xff};
		const PlanarSource image{{off, on, off, off}, 8, 1, 1};
		const visual::Sprite flash(raster, visual::Blend::flash);
		ink = ink && raster.blit_planar(image, {8, 0}, PlanarWriteMode::replace);
	}
	const bool overlay = raster.plot({2, 0}, 3);
	visual::publish(raster);
	SourceSurface surface{
		.pixels = std::span<const ComposedPixel, graphics_page_pixels>(pixels.data(), pixels.size()),
		.raster_mode = RasterMode::zoomed_200_upper,
		.eagler_raster = &raster,
	};
	surface.graphics_palette.colors[1] = {0, 0, 15};
	surface.graphics_palette.colors[2] = {15, 0, 0};
	surface.graphics_palette.colors[3] = {0, 15, 0};
	visual::render(surface, rgba, 256);
	visual::reset();
	th03::eagler_options::reduced_flash = false;
	return backdrop && ink && overlay &&
		rgba[4] == std::byte{51} && rgba[5] == std::byte{0} && rgba[6] == std::byte{204} &&
		rgba[8] == std::byte{0} && rgba[9] == std::byte{255} && rgba[10] == std::byte{0} &&
		rgba[12] == std::byte{0} && rgba[13] == std::byte{0} && rgba[14] == std::byte{255} &&
		rgba[8 * 4] == std::byte{51} && rgba[8 * 4 + 1] == std::byte{0} && rgba[8 * 4 + 2] == std::byte{204};
}

EMSCRIPTEN_KEEPALIVE int th03_visual_test_shot_hit_cel()
{
	using namespace th03;
	using namespace th03::present;
	namespace visual = th03::eagler_visual;
	Raster raster;
	const auto layout = authentic_main_effects_atlas_layout();
	const auto cel = layout.hit_circle_cels[0];
	if(!raster.plot({cel.left, sprite16_source_top + cel.raw_top}, 1)) return 0;
	Sprite16Staging atlas;
	if(!atlas.commit(raster)) return 0;
	const std::array<std::int16_t, 256> trig{};
	MainEffectsPresenter presenter(raster, atlas, layout, {trig, trig});
	presenter.hit_circle_spawned({.kind = HitCircleKind::enemy, .player = PlayerId::p1,
		.center_x = 100 << 4, .center_y = 40 << 4, .fg_shift_x_at_spawn = 10});
	SourceSurface surface{
		.pixels = std::span<const ComposedPixel, graphics_page_pixels>(pixels.data(), pixels.size()),
		.raster_mode = RasterMode::zoomed_200_upper,
		.eagler_raster = &raster,
	};
	surface.graphics_palette.colors[11] = {15, 0, 0};
	surface.graphics_palette.colors[12] = {0, 15, 0};
	surface.graphics_palette.colors[1] = {0, 0, 15};
	th03::eagler_options::reduced_flash = true;
	bool matches = true;
	for(std::uint16_t frame = 0; frame < 2; ++frame) {
		matches &= raster.clear({0, 0, graphics_width, 200}, 0);
		visual::start(raster);
		matches &= presenter.present_hit_circles({.round_or_result_frame = frame});
		{
			const visual::Sprite bomb(raster, visual::Blend::flash);
			matches &= raster.plot({1, 0}, 1);
		}
		visual::publish(raster);
		visual::render(surface, rgba, 256);
		constexpr auto hit = (32U * 640U + 102U) * 4U;
		matches &= rgba[hit + frame] == std::byte{255} &&
			rgba[hit + (1U - frame)] == std::byte{0} && rgba[6] == std::byte{51};
	}
	visual::reset();
	th03::eagler_options::reduced_flash = false;
	return matches;
}

EMSCRIPTEN_KEEPALIVE int th03_visual_test_attack_marker()
{
	using namespace th03;
	using namespace th03::present;
	namespace visual = th03::eagler_visual;
	Raster raster;
	Sprite16Staging atlas;
	if(!atlas.commit(raster)) return 0;
	const std::array<std::int16_t, 256> trig{};
	MainEffectsPresenter presenter(raster, atlas, authentic_main_effects_atlas_layout(), {trig, trig});
	presenter.common_effect_spawned({.kind = CommonEffectKind::expanding_circle,
		.player = PlayerId::p2, .center_x = 64 << 4, .center_y = 184 << 4});
	presenter.common_effect_spawned({.kind = CommonEffectKind::expanding_circle,
		.player = PlayerId::p2, .center_x = 144 << 4, .center_y = 184 << 4, .eagler_bomb = true});
	eagler_options::reduced_flash = true;
	visual::start(raster);
	const bool drawn = presenter.present_common_effects({});
	visual::publish(raster);
	SourceSurface surface{
		.pixels = std::span<const ComposedPixel, graphics_page_pixels>(pixels.data(), pixels.size()),
		.raster_mode = RasterMode::zoomed_200_upper,
		.eagler_raster = &raster,
	};
	surface.graphics_palette.colors[13] = {15, 0, 0};
	visual::render(surface, rgba, 256);
	visual::reset();
	eagler_options::reduced_flash = false;
	return drawn && rgba[(200U * 640U + 408U) * 4U] == std::byte{255} &&
		rgba[(200U * 640U + 488U) * 4U] == std::byte{51};
}

EMSCRIPTEN_KEEPALIVE int th03_visual_test_player_defeat()
{
	using namespace th03;
	using namespace th03::present;
	namespace visual = th03::eagler_visual;
	Raster raster;
	const auto layout = authentic_main_players_bullets_atlas_layout();
	const auto cel = layout.defeat_ring;
	if(!raster.plot({cel.left, sprite16_source_top + cel.raw_top}, 14)) return 0;
	Sprite16Staging atlas;
	if(!atlas.commit(raster)) return 0;
	const auto glow = blank_sheet(32, 9), gauge = blank_sheet(16, 16);
	const std::array<std::uint8_t, pellet_mask_bytes> pellets{};
	const std::array<std::int16_t, 256> trig{};
	MainPlayersBulletsPresenter presenter(raster, atlas, layout,
		{{&glow, &glow}, {MainPalettedCharacter::reimu_primary, MainPalettedCharacter::reimu_primary}, &gauge},
		{pellets, PackedRowOrder::top_to_bottom}, {trig, trig});
	MainPlayerFacts players{};
	players[0].player_id = PlayerId::p1;
	players[0].lose_anim_time = 47;
	players[1].player_id = PlayerId::p2;
	players[1].lose_anim_time = 255;
	for(auto &player : players) player.paletted_character = static_cast<std::int8_t>(MainPalettedCharacter::reimu_primary);
	MainPhaseContext context{};
	context.playfield_fg_shift_x[0] = 6;
	presenter.player_defeat_step({PlayerId::p1, 48, 100 << 4, 100 << 4, 2});

	th03::eagler_options::reduced_flash = true;
	visual::start(raster);
	const bool drawn = presenter.present_players(context, players);
	{
		const visual::Sprite bomb(raster, visual::Blend::flash);
		(void)raster.plot({1, 0}, 14);
	}
	visual::publish(raster);
	SourceSurface surface{
		.pixels = std::span<const ComposedPixel, graphics_page_pixels>(pixels.data(), pixels.size()),
		.raster_mode = RasterMode::zoomed_200_upper,
		.eagler_raster = &raster,
	};
	surface.graphics_palette.colors[14] = {15, 0, 0};
	visual::render(surface, rgba, 256);
	visual::reset();
	th03::eagler_options::reduced_flash = false;
	return drawn && rgba[(92U * 640U + 100U) * 4U] == std::byte{255} && rgba[4] == std::byte{51};
}

EMSCRIPTEN_KEEPALIVE int th03_visual_test_warning_no_flash()
{
	using namespace th03;
	using namespace th03::present;
	const auto p1 = warning_portrait(assets::MrsOrientation::as_stored);
	const auto p2 = warning_portrait(assets::MrsOrientation::horizontally_flipped);
	const auto exercise = [&](std::uint8_t samples, GaugeBossAttackKind attack, TramAttribute attribute) {
		Raster raster;
		Tram tram;
		Sprite16Staging atlas;
		MainPaletteState palette;
		if(!atlas.commit(raster) || !palette.capture_baseline(raster)) return false;
		MainWarningGaugePresenter presenter(raster, tram, atlas, palette, {{{&p1, &p2}}});
		constexpr Rgb8 current{64, 80, 96};
		if(!palette.set_entry_deferred(raster, 1, current)) return false;
		palette.set_tone_and_show_now(raster, 120);
		const auto still = [&] {
			const auto cell = tram.cell({44, 11});
			return presenter.ready() && cell &&
				cell->code == gaiji_cell_code(0x50, GaijiHalf::left) && cell->attribute == attribute &&
				raster.palette_tone() == 120 && raster.pending_palette().colors[1] == current;
		};
		presenter.warning_interstitial_started({
			.flashing_players = {true, false}, .next_attacks = {attack, GaugeBossAttackKind::none},
			.gauge_levels = {3, 7}, .boss_level = 9, .sample_count = samples,
		});
		if(!still()) return false;
		for(std::uint8_t frame = 0; frame < (samples ? samples : 5); ++frame) {
			if(samples) presenter.warning_interstitial_sample({frame});
			else if(!presenter.compose_nonblocking_interstitial_frame()) return false;
			if(!still()) return false;
		}
		if(!samples && raster.pixel(Page::zero, {16, 8}) != 1) return false;
		WarningFrameLifecycle lifecycle{.gauge_levels = {3, 7}, .boss_level = 9};
		for(std::uint8_t step = 3; step < 33; ++step) {
			lifecycle.players[0] = {step, static_cast<std::uint8_t>(step + 1), attack, attack};
			presenter.warning_frame_lifecycle(lifecycle);
			if(!still()) return false;
		}
		lifecycle.players[0] = {33, 0, attack, attack};
		presenter.warning_frame_lifecycle(lifecycle);
		const auto cleared = tram.cell({44, 11});
		return presenter.ready() && cleared && cleared->code == ' ' &&
			raster.palette_tone() == 120 && raster.pending_palette().colors[1] == current;
	};
	th03::eagler_options::reduced_flash = true;
	const bool matches = exercise(27, GaugeBossAttackKind::gauge_pellet, tram_cyan) &&
		exercise(0, GaugeBossAttackKind::boss, tram_red) &&
		exercise(0, GaugeBossAttackKind::gauge_bullet, tram_magenta);
	th03::eagler_options::reduced_flash = false;
	return matches;
}

EMSCRIPTEN_KEEPALIVE int th03_visual_test_hyper_gauge()
{
	using namespace th03;
	using namespace th03::present;
	namespace visual = th03::eagler_visual;
	Raster raster;
	Tram tram;
	Sprite16Staging atlas;
	MainPaletteState palette;
	const auto p1 = warning_portrait(assets::MrsOrientation::as_stored);
	const auto p2 = warning_portrait(assets::MrsOrientation::horizontally_flipped);
	if(!raster.clear({320, 392, 288, 8}, 3) || !atlas.commit(raster) ||
		!palette.capture_baseline(raster)) return 0;
	MainWarningGaugePresenter presenter(raster, tram, atlas, palette, {{{&p1, &p2}}});
	SourceSurface surface{
		.pixels = std::span<const ComposedPixel, graphics_page_pixels>(pixels.data(), pixels.size()),
		.raster_mode = RasterMode::zoomed_200_upper,
		.eagler_raster = &raster,
	};
	for(const auto index : {1, 3, 6, 8, 9, 12, 15}) {
		surface.graphics_palette.colors[index] = {static_cast<std::uint8_t>(index), 0, 0};
	}
	const auto red = [](std::size_t x, std::size_t y) { return rgba[(y * 2 * 640 + x) * 4]; };
	const std::array<Index4, 3> tiers{6, 8, 12};
	bool matches = true;
	eagler_options::reduced_flash = true;
	for(std::size_t seat = 0; seat < 2; ++seat) {
		for(std::uint16_t tier = 0; tier < tiers.size(); ++tier) {
			for(std::uint16_t frame = 0; frame < 4; ++frame) {
				const bool odd = (frame & 1U) != 0;
				matches &= raster.clear({0, 0, 640, 200}, 0);
				visual::start(raster);
				{
					const visual::Sprite bomb(raster, visual::Blend::flash);
					matches &= raster.plot({1, 0}, 15);
				}
				MainGaugeState state{.context = {.round_or_result_frame = frame},
					.players = {{
						{.gauge_charged = 128, .gauge_avail = static_cast<std::uint16_t>(512 + tier * 1024)},
						{.gauge_charged = 128, .gauge_avail = static_cast<std::uint16_t>(512 + tier * 1024)},
					}}};
				state.players[seat].hyper_active = 1;
				presenter.main_gauge_state(state);
				visual::publish(raster);
				visual::render(surface, rgba, 256);
				const auto active = seat * 320, inactive = (1 - seat) * 320;
				matches &= presenter.ready() && red(1, 0) == std::byte{51} &&
					red(active + 16, 192) == static_cast<std::byte>(17 * (odd ? tiers[tier] : 3)) &&
					red(active + 40, 194) == static_cast<std::byte>(17 * (odd ? 9 : 15)) &&
					red(inactive + 16, 192) == std::byte{51} &&
					red(inactive + 40, 194) == std::byte{153};
			}
		}
	}
	visual::reset();
	eagler_options::reduced_flash = false;
	return matches;
}

EMSCRIPTEN_KEEPALIVE int th03_visual_test_boss_arrival()
{
	using namespace th03;
	using namespace th03::present;
	namespace visual = th03::eagler_visual;
	Raster raster;
	Sprite16Staging atlas;
	MainPaletteState palette;
	if(!raster.clear({0, sprite16_source_top, 320, 128}, 7) ||
		!atlas.commit(raster) || !palette.capture_baseline(raster)) return 0;
	const std::array<std::int16_t, 256> trig{};
	const std::array<RawPoint, MainBossView::reimu_orbit_point_count> orbit{};
	MainBossPresenter presenter(raster, atlas, {trig, trig}, palette);
	SourceSurface surface{
		.pixels = std::span<const ComposedPixel, graphics_page_pixels>(pixels.data(), pixels.size()),
		.raster_mode = RasterMode::zoomed_200_upper,
		.eagler_raster = &raster,
	};
	surface.graphics_palette.colors[7] = {15, 0, 0};
	const auto exercise = [&] {
		for(int character = 0; character < 9; ++character) {
			const auto paletted = static_cast<std::int8_t>(character * 2 + 1);
			presenter.boss_activated({PlayerId::p1, paletted});
			bool visible = false;
			for(const auto frame : std::array<std::uint16_t, 6>{8, 9, 32, 33, 64, 65}) {
				if(!raster.clear({0, 0, 640, 200}, 0)) return false;
				visual::start(raster);
				if(!presenter.present_boss({.round_or_result_frame = frame}, (frame & 1U) != 0U, {
					.owner = PlayerId::p1, .paletted_character = paletted, .center_x = 144 << 4,
					.center_y = 80 << 4, .state = 0, .pattern_frame = frame,
				}, orbit)) return false;
				{
					const visual::Sprite bomb(raster, visual::Blend::flash);
					if(!raster.plot({1, 0}, 7)) return false;
				}
				visual::publish(raster);
				visual::render(surface, rgba, 256);
				if(rgba[4] != std::byte{51}) return false;
				bool shown = false;
				for(int y = 0; y < 200; ++y) for(int x = 320; x < 640; ++x) {
					const bool original = raster.pixel(Page::zero, {x, y}) == 7;
					if(rgba[(y * 2 * 640U + x) * 4U] != (original ? std::byte{255} : std::byte{0})) return false;
					shown |= original;
				}
				if(character == 0 && ((frame == 8 && !shown) || (frame == 9 && shown))) return false;
				visible |= shown;
			}
			if(!visible) return false;
		}
		return true;
	};
	th03::eagler_options::reduced_flash = true;
	const bool matches = exercise();
	visual::reset();
	th03::eagler_options::reduced_flash = false;
	return matches;
}

EMSCRIPTEN_KEEPALIVE int th03_visual_test_boss_defeat()
{
	using namespace th03;
	using namespace th03::present;
	namespace visual = th03::eagler_visual;
	Raster raster;
	Sprite16Staging atlas;
	MainPaletteState palette;
	if(!raster.plot({384, sprite16_source_top + 80}, 7) ||
		!atlas.commit(raster) || !palette.capture_baseline(raster)) return 0;
	const std::array<std::int16_t, 256> trig{};
	const std::array<RawPoint, MainBossView::reimu_orbit_point_count> orbit{};
	MainBossPresenter presenter(raster, atlas, {trig, trig}, palette);
	presenter.boss_activated({PlayerId::p1, 1});
	th03::eagler_options::reduced_flash = true;
	visual::start(raster);
	const bool drawn = presenter.present_boss({}, false, {
		.owner = PlayerId::p1, .paletted_character = 1, .center_x = 144 << 4,
		.center_y = 80 << 4, .state = 255,
	}, orbit);
	{
		const visual::Sprite bomb(raster, visual::Blend::flash);
		(void)raster.plot({1, 0}, 7);
	}
	visual::publish(raster);
	SourceSurface surface{
		.pixels = std::span<const ComposedPixel, graphics_page_pixels>(pixels.data(), pixels.size()),
		.raster_mode = RasterMode::zoomed_200_upper,
		.eagler_raster = &raster,
	};
	surface.graphics_palette.colors[7] = {15, 0, 0};
	visual::render(surface, rgba, 256);
	visual::reset();
	th03::eagler_options::reduced_flash = false;
	return drawn && rgba[(72U * 640U + 456U) * 4U] == std::byte{255} && rgba[4] == std::byte{51};
}

EMSCRIPTEN_KEEPALIVE int th03_visual_test_explosion_cels()
{
	using namespace th03;
	using namespace th03::present;
	namespace visual = th03::eagler_visual;
	Raster raster;
	const auto layout = authentic_main_entity_atlas_layout();
	for(const auto cel : {layout.living_enemy_undamaged[0], layout.explosion_cels[0][0],
		layout.explosion_cels[0][1], layout.explosion_cels[2][2]}) {
		if(!raster.plot({cel.left, sprite16_source_top + cel.raw_top}, 2)) return 0;
	}
	Sprite16Staging atlas;
	if(!atlas.commit(raster)) return 0;
	MainEntitiesPresenter presenter(raster, atlas, layout);
	MainShotPairFacts shots{};
	MainEnemyFacts enemies{};
	MainFireballFacts fireballs{};
	for(std::size_t n = 0; n < shots.size(); ++n) shots[n].slot = static_cast<ShotPairSlot>(n);
	for(std::size_t n = 0; n < enemies.size(); ++n) enemies[n].slot = static_cast<EnemySlot>(n);
	for(std::size_t n = 0; n < fireballs.size(); ++n) fireballs[n].slot = static_cast<FireballSlot>(n);
	enemies[0] = {.flag = {1}, .frame = 10, .center_x = 48 << 4, .center_y = 72 << 4,
		.size_pixels = 16, .explosion_max_enemy_hits_half = 1};
	enemies[1] = {.slot = static_cast<EnemySlot>(1), .flag = {9}, .frame = 9,
		.center_x = 112 << 4, .center_y = 72 << 4, .size_pixels = 16, .explosion_max_enemy_hits_half = 1};
	fireballs[0] = {.flag = {9}, .frame = 12, .center_x = 224 << 4, .center_y = 72 << 4};
	th03::eagler_options::smooth_motion = true;
	th03::eagler_options::reduced_flash = true;
	visual::start(raster);
	bool drew = true;
	for(int i = 0; i < 2; ++i) {
		// Move the playfield between consecutive cels to distinguish an
		// unfiltered explosion from a moving sprite with the same raw pixels.
		const MainPhaseContext context{.playfield_fg_shift_x = {static_cast<std::int16_t>(i * 4), 0}};
		drew = drew && presenter.present_shots_enemies(context, shots, enemies) &&
			presenter.present_fireballs(context, fireballs);
		visual::publish(raster);
		if(i == 0) visual::begin(raster);
		++enemies[0].frame; ++enemies[1].frame; ++fireballs[0].frame;
	}
	const bool only_living_enemy_moves = visual::shown && visual::shown->groups.size() == 1 &&
		visual::shown->groups[0].dx == -4 && visual::shown->groups[0].blend == visual::Blend::opaque;
	visual::reset();
	th03::eagler_options::smooth_motion = false;
	th03::eagler_options::reduced_flash = false;
	return drew && only_living_enemy_moves;
}

int th03_visual_create()
{
	runner.reset();
	tick = 0;
	th03::app::DirectVsLaunchRequest request{};
	request.content.data_root = "/content";
	request.content.main_executable = "/content/MAIN.EXE";
	request.content.font_rom = "/content/PODDUI/cp932.bin";
	request.process.seed = 34;
	request.process.player_one = {.character = th03::app::MainCharacter::reimu, .palette = th03::app::MainPaletteVariant::first};
	auto process = th03::app::load_direct_vs_process(std::move(request));
	if(!process) return -100 - static_cast<int>(process.error().code);
	auto created = th03::app::MainDirectVsRunner::create(std::move(*process));
	if(!created) return -200 - static_cast<int>(created.error().code);
	runner = std::move(*created);
	return 1;
}

int th03_visual_step(std::uint16_t p1, std::uint16_t p2)
{
	if(!runner) return -1;
	th03::app::LogicalTickInput sample{};
	sample.tick_index = tick++;
	sample.deadline_ns = tick * 17723000U;
	sample.input.p1 = p1;
	sample.input.p2 = p2;
	auto result = runner->consume(sample);
	return result ? static_cast<int>(result->status) : -100 - static_cast<int>(result.error().code);
}

const std::byte* th03_visual_pixels()
{
	if(!runner) return nullptr;
	auto surface = runner->compose_shown_surface(std::span<th03::present::ComposedPixel, th03::present::graphics_page_pixels>(pixels.data(), pixels.size()));
	if(!surface) return nullptr;
	if(!th03::app::source_surface_to_host_rgba(*surface, {.bytes = rgba, .pitch_bytes = 640U * 4U})) return nullptr;
	return rgba.data();
}

void th03_visual_destroy() { runner.reset(); }
}
