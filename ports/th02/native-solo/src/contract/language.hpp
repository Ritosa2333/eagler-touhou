#pragma once
#include <array>
#include <string_view>

namespace soew {
// Only Japanese and English IDs are part of the Practice v4 wire format.
enum class Language { Japanese=0, English=1, ChineseSimplified=2, ChineseTraditional=3 };

constexpr bool is_chinese(Language language) {
    return language == Language::ChineseSimplified || language == Language::ChineseTraditional;
}
constexpr Language simulation_language(Language display) {
    return is_chinese(display) ? Language::Japanese : display;
}
constexpr Language gameplay_display_language(Language viewer, Language simulation) {
    return is_chinese(viewer) ? viewer : simulation;
}

template<class Char>
constexpr const Char* localized(Language language, const Char* ja, const Char* en,
                                const Char* hans = nullptr, const Char* hant = nullptr) {
    switch(language){
    case Language::English:return en;
    case Language::ChineseSimplified:return hans?hans:ja;
    case Language::ChineseTraditional:return hant?hant:ja;
    default:return ja;
    }
}

struct LocalizedText {
    const wchar_t* ja;
    const wchar_t* en;
    const wchar_t* hans=nullptr;
    const wchar_t* hant=nullptr;
    constexpr const wchar_t* operator()(Language language) const { return localized(language, ja, en, hans, hant); }
};

namespace text {
inline constexpr LocalizedText staff_fast_forward{L"Z長押し：4倍速", L"Hold Z: 4× speed", L"按住 Z：4 倍速", L"按住 Z：4 倍速"};
inline constexpr LocalizedText extra{L"エキストラ", L"Extra",L"额外关卡",L"額外關卡"}, yes{L"はい", L"Yes",L"是",L"是"}, no{L"いいえ", L"No",L"否",L"否"},
    back{L"戻る", L"Back",L"返回",L"返回"}, resume{L"再開", L"Resume",L"继续游戏",L"繼續遊戲"}, restart{L"やり直す", L"Restart",L"重新开始",L"重新開始"},
    name{L"名前：", L"Name: ",L"名字：",L"名字："}, pause{L"一時停止", L"Pause Menu",L"暂停菜单",L"暫停選單"},
    replay_browser{L"リプレイ一覧", L"Replay Browser",L"录像列表",L"錄影列表"}, save_replay{L"リプレイを保存", L"Save Replay",L"保存录像",L"儲存錄影"},
    game_over{L"ゲームオーバー", L"Game Over",L"游戏结束",L"遊戲結束"}, clear{L"クリア", L"Clear",L"通关",L"通關"}, menu_return{L"途中終了", L"Menu Return",L"中途退出",L"中途離開"},
    confirm_back{L"Z / Enter：決定　X / Esc：戻る", L"Z / Enter: confirm   X / Esc: back",L"Z / Enter：确认  X / Esc：返回",L"Z / Enter：確認  X / Esc：返回"},
    unavailable{L"選択不可", L"Unavailable",L"不可选",L"無法選擇"},
    practice_start{L"練習開始", L"Practice Start",L"开始练习",L"開始練習"}, replay{L"リプレイ", L"Replay",L"录像回放",L"錄影重播"};
inline constexpr std::array<LocalizedText, 4> difficulty = {{{L"イージー", L"Easy",L"简单",L"簡單"}, {L"ノーマル", L"Normal",L"普通",L"普通"},
    {L"ハード", L"Hard",L"困难",L"困難"}, {L"ルナティック", L"Lunatic",L"疯狂",L"瘋狂"}}};
}

inline constexpr std::array<std::string_view,4> rank_names={"  EASY "," NORMAL","  HARD ","LUNATIC"};
}
