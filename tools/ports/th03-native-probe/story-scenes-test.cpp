#include <array>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <iterator>
#include <span>

#include "classic/mainl/classic_mainl_win_internal.hpp"
#include "classic/scenes/classic_cutscene_scene_internal.hpp"
#include "th03/app/new_classic/content/new_classic_language.hpp"
#include "th03/eagler_story_text.hpp"

using namespace th03;
using namespace th03::app;

namespace {
using Result = std::array<std::uint32_t, 2>; // source-time trace; displayed text

void mix(std::uint32_t &hash, std::uint32_t value) {
	hash = (hash ^ value) * 16777619U;
}

template <typename Scene>
void drain(Scene &scene, std::uint32_t &trace) {
	while(auto command = scene.take_audio_command()) {
		mix(trace, static_cast<std::uint32_t>(command->type));
		mix(trace, static_cast<std::uint32_t>(command->cue));
		mix(trace, command->parameter);
	}
}

std::uint32_t text_pixels(const present::Raster &raster, std::size_t top) {
	std::uint32_t hash = 2166136261U;
	for(const auto pixel : raster.shown_graphics().subspan(640 * top, 640 * 64)) mix(hash, pixel);
	return hash;
}

void preview(const present::Raster &raster, std::size_t index, int language) {
	std::ofstream image("/story-samples/" + std::to_string(language) + "-" +
		std::to_string(index) + ".ppm", std::ios::binary);
	image << "P6\n640 400\n255\n";
	for(const auto pixel : raster.shown_graphics()) {
		const auto color = raster.applied_palette().colors[pixel];
		image.put(static_cast<char>(color.r * 17U));
		image.put(static_cast<char>(color.g * 17U));
		image.put(static_cast<char>(color.b * 17U));
	}
}

bool cutscene(MainResourceLoader &loader, const present::AnkGlyphProvider &font,
	std::size_t index, int language, Result &result) {
	const auto kind = static_cast<MainlCutsceneKind>(index / 9);
	const auto character = static_cast<MainCharacter>(index % 9 + 1);
	const MainlCutsceneResourceRequest request{.kind = kind, .character = character};
	auto assets = loader.load_mainl_cutscene(request);
	if(!assets) return false;
	auto scene = ClassicCutsceneScene::create(request, *assets, font, present::Raster{});
	if(!scene) return false;
	std::optional<present::Raster> sample;
	std::size_t most_ink = 0;
	for(std::size_t step = 0; step < 20'000; ++step) {
		drain(**scene, result[0]);
		const bool held = (step & 1U) != 0;
		const auto tick = (*scene)->advance({
			.script = {.any_key_held = held}, .shot_or_ok_held = held,
		});
		if(!tick) return false;
		mix(result[0], static_cast<std::uint32_t>(tick->boundary));
		mix(result[0], static_cast<std::uint32_t>(tick->phase));
		mix(result[0], tick->input_sampled);
		if(step % 31U == 0U) mix(result[1], text_pixels((*scene)->raster(), 320));
		if((index == 0 || index == 9 || index == 18 || index == 27) && step % 13U == 0U) {
			const auto pixels = (*scene)->raster().shown_graphics().subspan(320 * 640, 64 * 640);
			std::size_t ink = 0;
			for(const auto pixel : pixels) if(pixel == 15U) ++ink;
			if(ink > most_ink) {
				most_ink = ink;
				sample = (*scene)->raster();
			}
		}
		if(tick->ready) {
			drain(**scene, result[0]);
			if(sample) preview(*sample, index, language);
			return language < 3 || (*scene)->localized_glyphs_consumed() == eagler_story::script(index)->count;
		}
	}
	return false;
}

bool quote(MainResourceLoader &loader, const present::AnkGlyphProvider &font,
	std::uint8_t character, std::uint8_t block, int language, Result &result) {
	const auto winner = static_cast<std::int8_t>(character * 2 + 1);
	const auto selection = main_player_selection_from_paletted(winner);
	auto assets = loader.load_mainl_win(*selection);
	if(!assets) return false;
	const ClassicMainlWinContext context{
		.winner_paletted_character = winner, .loser_paletted_character = 18, .message_block = block,
	};
	auto scene = ClassicMainlWinScene::create(context, *assets, font, language == 2 ?
		&new_classic_builtin_english_game_text() : &new_classic_builtin_japanese_game_text());
	if(!scene) return false;
	for(std::size_t step = 0; step < 1000; ++step) {
		drain(**scene, result[0]);
		auto tick = (*scene)->advance({}, false);
		if(!tick) return false;
		mix(result[0], static_cast<std::uint32_t>(tick->boundary));
		mix(result[0], static_cast<std::uint32_t>(tick->phase));
		if(tick->phase == ClassicMainlWinPhase::waiting_for_input) {
			result[1] = text_pixels((*scene)->raster(), 272);
			if(character == 0 && block == 9) preview((*scene)->raster(), 28, language);
			return true;
		}
	}
	return false;
}
}

extern "C" int th03_story_test(int language) {
	eagler_story::prepare(language >= 3);
	MainResourceLoader loader("/content");
	if(language == 2) {
		auto overlay = load_new_classic_language_overlay("/content/TH3EN.DAT");
		if(!overlay || !loader.install_authenticated_overrides(std::move(*overlay).release_members())) return 1;
	}
	if(language >= 3) {
		const auto locale = language == 3 ? ClassicLanguage::chinese_simplified :
			ClassicLanguage::chinese_traditional;
		if(!eagler_story::available(locale)) return 2;
		eagler_story::select(locale);
	}
	std::ifstream input("/content/PODDUI/cp932.bin", std::ios::binary);
	const std::vector<char> bytes((std::istreambuf_iterator<char>(input)), {});
	const auto font = Pc98FontRomProvider::from_exact_font_rom(std::as_bytes(std::span(bytes)));
	if(!font) return 3;
	// The English overlay uses PC-98's alternate ASCII row and a private blank.
	// A screenshot hash alone also passes when every letter is replaced by dots.
	const auto letter = font->glyph('A'), other = font->glyph('B');
	const auto alternate = font->jis_glyph(0x2941), blank = font->jis_glyph(0x2b21);
	if(!letter || !other || letter->rows == other->rows || !alternate || !blank) return 4;
	for(std::size_t row = 0; row < letter->rows.size(); ++row)
		if(alternate->row_halves[row*2] != letter->rows[row] ||
			blank->row_halves[row*2] || blank->row_halves[row*2 + 1]) return 5;
	std::array<Result, 28 + 9 * 11> results{};
	for(std::size_t i = 0; i < 28; ++i)
		if(!cutscene(loader, *font, i, language, results[i])) return static_cast<int>(100 + i);
	for(std::uint8_t player = 0; player < 9; ++player)
		for(std::uint8_t block = 0; block < 11; ++block)
			if(!quote(loader, *font, player, block, language, results[28 + 11 * player + block]))
				return 200 + player * 11 + block;
	std::ofstream output("/story-samples/" + std::to_string(language) + ".bin", std::ios::binary);
	output.write(reinterpret_cast<const char *>(results.data()), sizeof(results));
	return 0;
}
