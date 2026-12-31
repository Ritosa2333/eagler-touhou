#pragma once

#include <array>
#include <string>
#include <string_view>

#include "th03/app/classic/persistence/classic_config.hpp"
#include "th03/app/content/resources.hpp"
#include "th03/app/new_classic/content/new_classic_assets.hpp"
#include "th03/present/main_hud_result.hpp"
#include "th03/present/text.hpp"

namespace th03::match_ui {

using app::ClassicLanguage;
inline auto language = ClassicLanguage::japanese;
inline const app::NewClassicMenuFont *font = nullptr;

inline bool chinese() noexcept
{
	return language == ClassicLanguage::chinese_simplified ||
		language == ClassicLanguage::chinese_traditional;
}

template<class T>
constexpr const T &zh(const T &simplified, const T &traditional) noexcept
{
	return language == ClassicLanguage::chinese_traditional ? traditional : simplified;
}

struct StageCharacter {
	std::string_view title, name;
};

inline const auto &stage_characters() noexcept
{
	static constexpr std::array<StageCharacter, 9> simplified{{
		{"守护梦与传统的巫女", "博丽灵梦"}, {"寄身于永远之梦的灵魂", "魅魔"},
		{"魔法与红梦的化身", "雾雨魔理沙"}, {"梦想着爱的努力魔女", "爱莲"},
		{"梦想着弹幕之美的姬君", "小兔姬"}, {"失去梦想的骚灵少女", "卡娜·安娜贝拉尔"},
		{"追寻梦想的科学家", "朝仓理香子"}, {"穿越时空的幻想居民", "北白河千百合"},
		{"幻想传说", "冈崎梦美"},
	}};
	static constexpr std::array<StageCharacter, 9> traditional{{
		{"守護夢與傳統的巫女", "博麗靈夢"}, {"寄身於永遠之夢的靈魂", "魅魔"},
		{"魔法與紅夢的化身", "霧雨魔理沙"}, {"夢想著愛的努力魔女", "愛蓮"},
		{"夢想著彈幕之美的姬君", "小兔姬"}, {"失去夢想的騷靈少女", "卡娜·安娜貝拉爾"},
		{"追尋夢想的科學家", "朝倉理香子"}, {"穿越時空的幻想居民", "北白河千百合"},
		{"幻想傳說", "岡崎夢美"},
	}};
	return zh(simplified, traditional);
}

inline std::string stage_heading(app::MainlStageBackground background, unsigned stage)
{
	using app::MainlStageBackground;
	const auto translate = [](std::string_view simplified, std::string_view traditional,
		std::string_view japanese) {
		return std::string(chinese() ? zh(simplified, traditional) : japanese);
	};
	switch(background) {
	case MainlStageBackground::numbered:
		return chinese() ? "第 " + std::to_string(stage) + zh(" 关", " 關") :
			"第 " + std::to_string(stage) + " 面";
	case MainlStageBackground::yumemi:
		return translate("最终决战", "最終決戰", "最終決戦");
	case MainlStageBackground::chiyuri:
		return translate("时空对决", "時空對決", "時空対決");
	case MainlStageBackground::decisive:
		return translate("决战", "決戰", "決戦");
	case MainlStageBackground::non_story:
		return translate("对战", "對戰", "対戦");
	case MainlStageBackground::none:
		return {};
	}
	return {};
}

inline void replace_stage_stamp(present::Raster &raster, present::Rect bounds,
	present::Point center_top, std::string_view label)
{
	using namespace present;
	// The original PI art uses a horizontally repeating dither. Sample the
	// same columns from its left margin before drawing the translated stamp.
	const auto page = raster.access_page();
	const auto pixels = raster.graphics(page);
	for(std::int32_t y = bounds.y; y < bounds.y + bounds.height; ++y) {
		const auto row = static_cast<std::size_t>(y) * graphics_width;
		for(std::int32_t x = bounds.x; x < bounds.x + bounds.width; ++x) {
			static_cast<void>(raster.plot({x, y}, pixels[row + (x & 15)]));
		}
	}
	constexpr auto scale = 2;
	Raster ink;
	const auto width = font->width(label);
	static_cast<void>(font->put(ink, 0, 0, label, 15U));
	const auto glyphs = ink.graphics(Page::zero);
	for(std::int32_t y = 0; y < ank_height; ++y) {
		for(std::int32_t x = 0; x < width; ++x) {
			if(glyphs[static_cast<std::size_t>(y) * graphics_width + static_cast<std::size_t>(x)] == 0U) continue;
			const auto left = center_top.x + x * scale - width;
			const auto top = center_top.y + y * scale;
			static_cast<void>(raster.clear({left, top, scale, scale}, 15U));
		}
	}
}

inline const auto &pause_rows() noexcept
{
	static constexpr std::array<std::string_view, 5> japanese{
		"一時停止", "ゲームに戻る", "最初からやり直す", "リプレイを保存して終了", "保存せずに終了",
	};
	static constexpr std::array<std::string_view, 5> english{
		"Paused", "Resume", "Restart", "Save Replay and Exit", "Exit Without Saving",
	};
	static constexpr std::array<std::string_view, 5> simplified{
		"暂停", "继续游戏", "重新开始", "保存录像并退出", "不保存录像并退出",
	};
	static constexpr std::array<std::string_view, 5> traditional{
		"暫停", "繼續遊戲", "重新開始", "儲存錄影並退出", "不儲存錄影並退出",
	};
	return language == ClassicLanguage::japanese ? japanese : chinese() ? zh(simplified, traditional) : english;
}

struct ScoreRow {
	std::u32string_view simplified, traditional;
	std::string_view english;
};

inline bool put_score_row(present::Tram &tram, present::TramPoint at,
	present::MainResultLabel label, std::span<const present::TramCell> source) noexcept
{
	using namespace present;
	constexpr std::array<ScoreRow, main_result_label_count> rows{{
		{U"胜利奖励", U"勝利獎勵", "Winner Bonus"}, {U"全部通关", U"全部通關", "All Clear!"},
		{U"最大连击", U"最大連擊", "Max Combo"}, {U"蓄力攻击", U"蓄力攻擊", "Gauge Attacks"},
		{U"首领攻击", U"首領攻擊", "Boss Attacks"}, {U"首领反击", U"首領反擊", "Boss Reversals"},
		{U"首领危机", U"首領危機", "Boss Panics"}, {U"剩余残机", U"剩餘殘機", "Lives Left"},
		{U"总分", U"總分", "Total"},
	}};
	const auto index = static_cast<std::size_t>(label);
	const auto text = zh(rows[index].simplified, rows[index].traditional);
	const auto headline = label == MainResultLabel::winner_bonus ||
		label == MainResultLabel::all_clear_bonus;
	const bool standalone = headline || label == MainResultLabel::total;
	// MAIN.EXE pads some labels with full-width JIS spaces. Reuse the
	// original text anchor and keep the score/multiplication column intact.
	const auto blank = [](TramCode code) {
		return code == ' ' || code == 0x2101U || code == 0x2181U;
	};
	const auto limit = standalone ? source.size() : 18U;
	std::size_t first = 0, last = limit;
	while(first < last && blank(source[first].code)) ++first;
	while(last > first && blank(source[last - 1].code)) --last;
	const auto anchor = [&](std::size_t width) {
		return headline ? (first + last - width) / 2 : first;
	};
	for(std::size_t cell = 0; cell < source.size(); ++cell) {
		const auto value = cell < limit ? TramCell{' ', source[cell].attribute} : source[cell];
		if(!tram.put_cell({at.x + static_cast<std::int32_t>(cell), at.y},
			value)) return false;
	}
	if(!chinese()) {
		const auto english = rows[index].english;
		const auto left = anchor(english.size());
		for(std::size_t cell = 0; cell < english.size(); ++cell) {
			if(!tram.put_cell({at.x + static_cast<std::int32_t>(left + cell), at.y},
				{static_cast<TramCode>(english[cell]), source.front().attribute})) return false;
		}
		return true;
	}
	const auto left = anchor(text.size() * 2);
	// The result board reserves five gaiji slots per label; original digits
	// use 0xA0–0xA9. Separate slots keep all visible rows valid together.
	for(std::size_t cell = 0; cell < text.size(); ++cell) {
		const auto id = static_cast<std::uint8_t>(0x40U + index * 5U + cell);
		const auto glyph = font->unicode_glyph(text[cell]);
		if(!glyph) return false;
		std::array<std::uint8_t, gaiji_glyph_bytes> bytes{};
		for(std::size_t y = 0; y < gaiji_height; ++y) {
			bytes[2 * y] = static_cast<std::uint8_t>(glyph->rows[y] >> 8);
			bytes[2 * y + 1] = static_cast<std::uint8_t>(glyph->rows[y]);
		}
		if(!tram.load_gaiji(id, bytes) ||
			!tram.put_gaiji({at.x + static_cast<std::int32_t>(left + 2 * cell), at.y},
				id, source.front().attribute)) return false;
	}
	return true;
}

} // namespace th03::match_ui
