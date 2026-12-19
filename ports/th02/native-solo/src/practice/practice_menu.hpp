#pragma once
#include "contract.hpp"
#include "../contract/language.hpp"
#include "../contract/controls.hpp"
#include <charconv>
#include <optional>
#include <stdexcept>
#include <algorithm>
#include <cctype>
#include <limits>
#include <vector>

namespace soew {
inline int practice_ring(int value,int delta,int count){return (value+delta+count)%count;}
class NumericEditor {
public:
    std::string buffer;
    void begin(std::int64_t value,std::int64_t minimum,std::int64_t maximum){
        minimum_=minimum;maximum_=maximum;buffer=std::to_string(value);cursor_=buffer.size();selected_=true;active_=true;
    }
    bool active() const {return active_;}
    bool digit(unsigned value){return value<=9&&insert(std::string(1,static_cast<char>('0'+value)));}
    bool minus(){return minimum_<0&&insert("-");}
    void select_all(){if(active_)selected_=true;}
    void move_left(){if(active_){if(selected_)cursor_=0;else if(cursor_)--cursor_;selected_=false;}}
    void move_right(){if(active_){if(selected_)cursor_=buffer.size();else if(cursor_<buffer.size())++cursor_;selected_=false;}}
    void home(){if(active_){cursor_=0;selected_=false;}}
    void end(){if(active_){cursor_=buffer.size();selected_=false;}}
    void backspace(){if(!active_)return;if(selected_){buffer.clear();cursor_=0;selected_=false;}else if(cursor_){buffer.erase(--cursor_,1);}}
    void delete_forward(){if(!active_)return;if(selected_){buffer.clear();cursor_=0;selected_=false;}else if(cursor_<buffer.size())buffer.erase(cursor_,1);}
    bool paste(std::string_view text){
        if(!active_||text.size()>256)return false;
        while(!text.empty()&&std::isspace(static_cast<unsigned char>(text.front())))text.remove_prefix(1);
        while(!text.empty()&&std::isspace(static_cast<unsigned char>(text.back())))text.remove_suffix(1);
        std::int64_t value=0;
        if(!parse(text,value)||value<minimum_||value>maximum_)return false;
        buffer=std::to_string(value);cursor_=buffer.size();selected_=false;return true;
    }
    bool paste(std::wstring_view text){
        if(!active_||text.size()>256)return false;
        const auto space=[](wchar_t c){return c==L'\u3000'||(static_cast<std::uint32_t>(c)<=0x7f&&std::isspace(static_cast<unsigned char>(c)));};
        while(!text.empty()&&space(text.front()))text.remove_prefix(1);
        while(!text.empty()&&space(text.back()))text.remove_suffix(1);
        std::string normalized;normalized.reserve(text.size());
        for(const auto c:text){
            if(c>=L'\uff10'&&c<=L'\uff19')normalized.push_back(static_cast<char>('0'+c-L'\uff10'));
            else if(c==L'\uff0d')normalized.push_back('-');
            else if(static_cast<std::uint32_t>(c)<=0x7f)normalized.push_back(static_cast<char>(c));
            else return false;
        }
        return paste(std::string_view(normalized));
    }
    bool accept(std::int64_t &value){
        std::int64_t parsed=0;
        if(!active_||!parse(buffer,parsed)||parsed<minimum_||parsed>maximum_)return false;
        value=parsed;active_=false;selected_=false;return true;
    }
    void cancel(){active_=false;selected_=false;}
private:
    std::int64_t minimum_=0,maximum_=0;
    std::size_t cursor_=0;
    bool active_=false,selected_=false;
    static bool parse(std::string_view text,std::int64_t &value){
        if(text.empty()||text.size()>20)return false;
        const auto parsed=std::from_chars(text.data(),text.data()+text.size(),value);
        return parsed.ec==std::errc{}&&parsed.ptr==text.data()+text.size();
    }
    bool insert(std::string_view text){
        if(!active_)return false;
        auto next=selected_?std::string{}:buffer;
        const auto position=selected_?0:cursor_;
        next.insert(position,text);
        const auto low=std::to_string(minimum_),high=std::to_string(maximum_);
        const auto digits=[](const std::string &s){return s.size()-(s.front()=='-'?1u:0u);};
        const auto count=next.size()-(!next.empty()&&next.front()=='-'?1u:0u);
        if(count>std::max(digits(low),digits(high)))return false;
        std::int64_t value=0;
        if(next!="-"&&!parse(next,value))return false;
        if(next=="-"&&minimum_>=0)return false;
        buffer=std::move(next);cursor_=position+text.size();selected_=false;return true;
    }
};
using GeneralNumericEditor = NumericEditor;
inline int practice_power_step(int power,int delta) {
    const auto n=static_cast<long long>(power)+delta;
    return static_cast<int>(std::clamp(n,1LL,80LL));
}
struct PracticeMenu {
    enum class Action { None, Start, Back, EditNumber, EditSeed=EditNumber, NewSeed };
    enum class Row { Stage, Section, Chapter, Phase, Shot, Rank, DynamicRank, Power, Lives, Bombs, RespawnBombs, Dialogue, SeedMode, Seed, NewSeed, Start, Back };
    enum : unsigned { up=1,down=2,confirm=4,cancel=8,left=16,right=32 };
    PracticeSpec spec;
    PracticeCapabilities capabilities;
    NumericEditor number_editor;
    int selected=0;
    bool allowed=false;
    unsigned held=0;
    std::string warning;
    int regular_rank=1;
    bool number_editing() const {return number_editor.active();}
    bool seed_editing() const {return number_editing()&&editing_row==Row::Seed;}
    int row_count() const {return spec.section==PracticeSection::Chapter?17:16;}
    Row row(int index) const {
        if(index<0||index>=row_count())throw std::out_of_range("Practice row");
        return static_cast<Row>(index+(spec.section!=PracticeSection::Chapter&&index>=2?1:0));
    }
    struct SliderValue {int value,minimum,maximum;};
    std::optional<SliderValue> slider_value(Row which)const{
        switch(which){
        case Row::DynamicRank:return SliderValue{spec.dynamic_rank,-6,spec.rank==0?4:16};
        case Row::Power:return SliderValue{spec.power,1,80};
        case Row::Lives:return SliderValue{spec.lives,0,5};
        case Row::Bombs:return SliderValue{spec.bombs,0,5};
        case Row::RespawnBombs:return SliderValue{spec.respawn_bombs,0,3};
        default:return std::nullopt;
        }
    }
    void set_number(Row which,std::int64_t value){
        switch(which){
        case Row::DynamicRank:spec.dynamic_rank=static_cast<int>(value);break;
        case Row::Power:spec.power=static_cast<int>(value);break;
        case Row::Lives:spec.lives=static_cast<int>(value);break;
        case Row::Bombs:spec.bombs=static_cast<int>(value);break;
        case Row::RespawnBombs:spec.respawn_bombs=static_cast<int>(value);break;
        case Row::Seed:spec.seed=static_cast<std::uint32_t>(value);break;
        default:break;
        }
        warning.clear();
    }
    bool begin_number_edit(Row which){
        if(number_editing())return false;
        if(const auto slider=slider_value(which))number_editor.begin(slider->value,slider->minimum,slider->maximum);
        else if(which==Row::Seed)number_editor.begin(spec.seed,0,std::numeric_limits<std::uint32_t>::max());
        else return false;
        editing_row=which;allowed=false;warning.clear();return true;
    }
    bool number_digit(unsigned digit){return number_editor.digit(digit);}
    bool number_minus(){return number_editor.minus();}
    void number_backspace(){number_editor.backspace();}
    void number_delete(){number_editor.delete_forward();}
    void number_select_all(){number_editor.select_all();}
    bool number_paste(std::string_view text){return number_editor.paste(text);}
    bool number_paste(std::wstring_view text){return number_editor.paste(text);}
    bool number_enter(){
        std::int64_t value=0;
        // Recheck the current difficulty even if the host changed it during editing.
        if(number_editing()&&editing_row==Row::DynamicRank&&spec.rank==0){
            NumericEditor checked;checked.begin(0,-6,4);
            if(!checked.paste(number_editor.buffer)){warning="Number out of range";return false;}
        }
        if(!number_editor.accept(value)){warning="Number out of range";return false;}
        set_number(editing_row,value);allowed=false;return true;
    }
    void number_cancel(){number_editor.cancel();allowed=false;warning.clear();}
    void begin_seed_edit(){begin_number_edit(Row::Seed);}
    bool seed_digit(unsigned digit){return seed_editing()&&number_digit(digit);}
    void seed_backspace(){if(seed_editing())number_backspace();}
    void seed_enter(){if(seed_editing())number_enter();}
    void seed_cancel(){if(seed_editing())number_cancel();}
    void select_stage(int stage){
        if(stage==spec.stage)return;
        if(spec.stage!=practice_extra_stage)regular_rank=std::clamp(spec.rank,0,3);
        spec.stage=stage;
        spec.rank=stage==practice_extra_stage?4:regular_rank;
        if(spec.rank==0&&spec.dynamic_rank>4)spec.dynamic_rank=4;
        normalize_target();
    }
    int index_of(Row wanted)const{
        for(int i=0;i<row_count();++i)if(row(i)==wanted)return i;
        throw std::logic_error("Practice field is not available");
    }
    void change(int delta){
        if(number_editing())return;
        const auto current=row(selected);
        switch(current){
        case Row::Stage:
            select_stage(practice_ring(spec.stage,delta,practice_stage_count));break;
        case Row::Section:{
            std::vector<PracticeSection> available;
            for(const auto x:capabilities.allowed_sections[spec.stage])if(capabilities.allows(spec.stage,x))available.push_back(x);
            if(available.empty())break;
            const auto it=std::find(available.begin(),available.end(),spec.section);
            const int at=it==available.end()?0:static_cast<int>(it-available.begin());
            spec.section=available[practice_ring(at,delta,static_cast<int>(available.size()))];normalize_target();break;
        }
        case Row::Chapter:{
            const auto &entries=capabilities.chapters[spec.stage];if(entries.empty())break;
            const auto it=std::find_if(entries.begin(),entries.end(),[&](const auto &x){return x.id==spec.chapter_id;});
            const int at=it==entries.end()?0:static_cast<int>(it-entries.begin());
            spec.chapter_id=entries[practice_ring(at,delta,static_cast<int>(entries.size()))].id;break;
        }
        case Row::Phase:
            if(spec.section==PracticeSection::Boss){spec.boss_phase=practice_ring(spec.boss_phase,delta,int(capabilities.boss_phases[spec.stage].size())+1);if(spec.boss_phase>0)spec.dialogue=PracticeDialogue::Skip;}break;
        case Row::Shot:spec.shot=practice_ring(spec.shot,delta,3);break;
        case Row::Rank:if(spec.stage!=practice_extra_stage){spec.rank=practice_ring(spec.rank,delta,4);if(spec.rank==0&&spec.dynamic_rank>4){spec.dynamic_rank=4;warning="Easy dynamic rank capped at 4";}}break;
        case Row::DynamicRank:spec.dynamic_rank=static_cast<int>(std::clamp(static_cast<long long>(spec.dynamic_rank)+delta,-6LL,spec.rank==0?4LL:16LL));break;
        case Row::Power:spec.power=practice_power_step(spec.power,delta);break;
        case Row::Lives:spec.lives=practice_ring(spec.lives,delta,6);break;
        case Row::Bombs:spec.bombs=practice_ring(spec.bombs,delta,6);break;
        case Row::RespawnBombs:spec.respawn_bombs=practice_ring(spec.respawn_bombs,delta,4);break;
        case Row::Dialogue:if(spec.boss_phase>0)break;spec.dialogue=spec.dialogue==PracticeDialogue::Show?PracticeDialogue::Skip:PracticeDialogue::Show;break;
        case Row::SeedMode:
            if(delta!=0){spec.seed_mode=spec.seed_mode==PracticeSeedMode::Fixed?PracticeSeedMode::Random:PracticeSeedMode::Fixed;warning.clear();}
            break;
        default:break;
        }
        selected=std::clamp(selected,0,row_count()-1);
    }
    Action update(unsigned input){
        held=input;
        if(!input){allowed=true;return Action::None;}
        if(!allowed)return Action::None;
        allowed=false;
        if(number_editing()){if(input&cancel)number_cancel();else if(input&confirm)number_enter();return Action::None;}
        if(input&cancel)return Action::Back;
        selected=std::clamp(selected,0,row_count()-1);
        if(input&up)selected=practice_ring(selected,-1,row_count());
        if(input&down)selected=practice_ring(selected,1,row_count());
        if(input&left)change(-1);
        if(input&right)change(1);
        if(!(input&confirm))return Action::None;
        if(begin_number_edit(row(selected)))return Action::EditNumber;
        switch(row(selected)){
        case Row::SeedMode:if(!(input&(left|right)))change(1);return Action::None;
        case Row::NewSeed:return Action::NewSeed;
        case Row::Start:warning=validate_practice(spec,capabilities);return warning.empty()?Action::Start:Action::None;
        case Row::Back:return Action::Back;
        default:return Action::None;
        }
    }
    std::string value(Row which) const {
        if(number_editing()&&which==editing_row)return number_editor.buffer;
        switch(which){
        case Row::Stage:return spec.stage==practice_extra_stage?"EXTRA":std::to_string(spec.stage+1);
        case Row::Section:{constexpr std::array<const char*,6> names={"FULL STAGE","CHAPTER","MIDBOSS","BOSS","UNAVAILABLE","MIDBOSS 2"};const int i=static_cast<int>(spec.section);return i>=0&&i<int(names.size())?names[i]:"UNAVAILABLE";}
        case Row::Chapter:if(spec.stage>=0&&spec.stage<practice_stage_count)for(const auto &c:capabilities.chapters[spec.stage])if(c.id==spec.chapter_id)return c.name;return "UNAVAILABLE";
        case Row::Phase:
            if(spec.section!=PracticeSection::Boss)return "NOT APPLICABLE";
            if(!capabilities.allows_phase(spec.stage,spec.boss_phase))return "UNAVAILABLE";
            return spec.boss_phase==0?"WHOLE BOSS":capabilities.boss_phases[spec.stage][spec.boss_phase-1];
        case Row::Shot:return std::to_string(spec.shot+1);
        case Row::Rank:return spec.stage==practice_extra_stage?"EXTRA":spec.rank>=0&&spec.rank<4?std::string(rank_names[spec.rank]):"UNAVAILABLE";
        case Row::DynamicRank:return std::to_string(spec.dynamic_rank);
        case Row::Power:if(spec.power<1||spec.power>80)return "UNAVAILABLE";return std::to_string(spec.power)+" LV "+std::to_string(power_levels.at(unsigned(spec.power)>>2));
        case Row::Lives:return std::to_string(spec.lives);
        case Row::Bombs:return std::to_string(spec.bombs);
        case Row::RespawnBombs:return std::to_string(spec.respawn_bombs);
        case Row::Dialogue:return spec.boss_phase>0?"SKIP AT PHASE":spec.dialogue==PracticeDialogue::Show?"SHOW":"SKIP";
        case Row::SeedMode:return spec.seed_mode==PracticeSeedMode::Random?"RANDOM":"FIXED";
        case Row::Seed:return std::to_string(spec.seed);
        default:return {};
        }
    }
private:
    Row editing_row=Row::Seed;
    void normalize_target(){
        if(!capabilities.allows(spec.stage,spec.section))for(const auto x:capabilities.allowed_sections[spec.stage])if(capabilities.allows(spec.stage,x)){spec.section=x;break;}
        if(spec.section!=PracticeSection::Chapter)spec.chapter_id=-1;
        else if(!capabilities.has_chapter(spec.stage,spec.chapter_id)&&!capabilities.chapters[spec.stage].empty())spec.chapter_id=capabilities.chapters[spec.stage].front().id;
        if(spec.section!=PracticeSection::Boss||!capabilities.allows_phase(spec.stage,spec.boss_phase))spec.boss_phase=0;
        if(spec.boss_phase>0)spec.dialogue=PracticeDialogue::Skip;
    }
};
inline std::wstring practice_value(const PracticeMenu& menu, PracticeMenu::Row row, Language lang) {
    using R=PracticeMenu::Row;
    const auto raw=menu.value(row);
    const auto wide=[](std::string_view s){return std::wstring(s.begin(),s.end());};
    if(menu.number_editing()&&raw==menu.number_editor.buffer)return wide(raw);
    if(raw=="UNAVAILABLE")return text::unavailable(lang);
    if(row==R::Stage&&menu.spec.stage==practice_extra_stage)return text::extra(lang);
    if(row==R::Rank)return menu.spec.stage==practice_extra_stage?text::extra(lang):text::difficulty.at(menu.spec.rank)(lang);
    if(lang==Language::English)return wide(raw);
    if(row==R::Section){
        constexpr std::array<LocalizedText,6> names={{{L"ステージ通し",L"",L"完整关卡",L"完整關卡"},{L"区間",L"",L"区段",L"區段"},{L"中ボス",L"",L"中途首领",L"中途頭目"},{L"ボス",L"",L"首领",L"頭目"},{L"選択不可",L"",L"不可选",L"無法選擇"},{L"中ボス２",L"",L"第二个中途首领",L"第二個中途頭目"}}};
        return names.at(static_cast<unsigned>(menu.spec.section))(lang);
    }
    const auto tr=[&](const wchar_t* ja,const wchar_t* hans,const wchar_t* hant){return localized(lang,ja,L"",hans,hant);};
    if(row==R::Dialogue)return menu.spec.boss_phase>0?tr(L"途中開始のため省略",L"从指定阶段开始时跳过",L"從指定階段開始時略過"):menu.spec.dialogue==PracticeDialogue::Show?tr(L"表示",L"显示",L"顯示"):tr(L"省略",L"跳过",L"略過");
    if(row==R::SeedMode)return menu.spec.seed_mode==PracticeSeedMode::Random?tr(L"ランダム",L"随机",L"隨機"):L"固定";
    if(row==R::Chapter){
        if(raw=="PRE BOSS")return tr(L"ボス直前",L"首领战前",L"頭目戰前");
        if(raw.starts_with("CHAPTER "))return tr(L"区間 ",L"区段 ",L"區段 ")+wide(std::string_view(raw).substr(8));
    }
    if(row==R::Phase){
        if(raw=="NOT APPLICABLE")return tr(L"対象外",L"不适用",L"不適用");
        if(raw=="WHOLE BOSS")return tr(L"ボス最初から",L"完整首领战",L"完整頭目戰");
        const auto phase=menu.spec.boss_phase;
        constexpr std::array<LocalizedText,5> stones={{{L"内側の魔石",L"",L"内侧魔石",L"內側魔石"},{L"外側の魔石",L"",L"外侧魔石",L"外側魔石"},{L"北の魔石：開く",L"",L"北方魔石：开启",L"北方魔石：開啟"},{L"北の魔石：閉じる",L"",L"北方魔石：闭合",L"北方魔石：閉合"},{L"北の魔石：最終",L"",L"北方魔石：最终阶段",L"北方魔石：最終階段"}}};
        constexpr std::array<LocalizedText,5> mima={{{L"第１攻撃",L"",L"第一轮攻击",L"第一輪攻擊"},{L"第２攻撃",L"",L"第二轮攻击",L"第二輪攻擊"},{L"第３攻撃",L"",L"第三轮攻击",L"第三輪攻擊"},{L"複合攻撃",L"",L"复合攻击",L"複合攻擊"},{L"最終形態",L"",L"最终形态",L"最終型態"}}};
        if(menu.spec.stage==2)return stones.at(phase-1)(lang);
        if(menu.spec.stage==3)return tr(L"ラウンド ",L"回合 ",L"回合 ")+std::to_wstring(phase);
        if(menu.spec.stage==4)return mima.at(phase-1)(lang);
        if(raw=="FINAL PHASE")return tr(L"最終段階",L"最终阶段",L"最終階段");
        return tr(L"段階 ",L"阶段 ",L"階段 ")+std::to_wstring(phase);
    }
    if(row==R::Power&&lang!=Language::Japanese&&menu.spec.power>=1&&menu.spec.power<=80)
        return std::to_wstring(menu.spec.power)+tr(L"",L" 等级 ",L" 等級 ")+std::to_wstring(power_levels.at(unsigned(menu.spec.power)>>2));
    return wide(raw);
}
inline std::wstring practice_warning(std::string_view message, Language lang) {
    if(lang==Language::English)return {message.begin(),message.end()};
    const auto tr=[&](const wchar_t* ja,const wchar_t* hans,const wchar_t* hant){return localized(lang,ja,L"",hans,hant);};
    if(message=="Number out of range")return tr(L"数値が範囲外です",L"数值超出范围",L"數值超出範圍");
    if(message=="Easy dynamic rank capped at 4")return tr(L"イージーの変動ランク上限は４です",L"简单难度的动态难度上限为 4",L"簡單難度的動態難度上限為 4");
    if(message=="Previous request is still cancelling")return tr(L"先ほどの処理を取り消しています",L"正在取消上次请求",L"正在取消上次請求");
    if(message=="Practice entry cancelled"||message=="Practice preparation cancelled")return tr(L"練習の準備を取り消しました",L"已取消练习准备",L"已取消練習準備");
    if(message=="Clipboard must contain an integer in range")return tr(L"範囲内の整数を貼り付けてください",L"请粘贴范围内的整数",L"請貼上範圍內的整數");
    if(message.find("config")!=std::string_view::npos)return tr(L"練習設定を読み書きできません。元のファイルは保持されます",L"无法读写练习设置，原文件已保留。",L"無法讀寫練習設定，原檔已保留。");
    return tr(L"選択した条件では練習を開始できません",L"无法按所选条件开始练习",L"無法依所選條件開始練習");
}
}
