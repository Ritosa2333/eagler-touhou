#pragma once
#include "../contract/language.hpp"
#include <algorithm>
#include <array>
#include <cstdint>
#include <string>
#include <vector>

namespace soew {
// Section ID 4 was Road Only in saved version-4 recipes.
enum class PracticeSection { StageStart, Chapter, Midboss, Boss, Midboss2=5 };
inline constexpr int practice_stage_count=6;
inline constexpr int practice_extra_stage=5;
inline constexpr int practice_max_boss_phase=10;
enum class PracticeDialogue { Show, Skip };
enum class PracticeSeedMode { Fixed, Random };
struct PracticeSpec {
    using Section = PracticeSection;
    int stage=1;
    PracticeSection section=PracticeSection::Boss;
    int chapter_id=-1;
    int shot=1,rank=1,dynamic_rank=0,power=80,lives=2,bombs=3,respawn_bombs=3,boss_phase=0;
    PracticeDialogue dialogue=PracticeDialogue::Skip;
    std::uint32_t seed=1234; // Retained fixed seed, even when attempts use random seeds.
    PracticeSeedMode seed_mode=PracticeSeedMode::Fixed;
    bool operator==(const PracticeSpec&) const = default;
};
struct PracticeCapabilities {
    struct Chapter { int id; std::string name; };
    std::array<std::vector<PracticeSection>,practice_stage_count> allowed_sections;
    // Populate only from verified source metadata; IDs need not be contiguous.
    std::array<std::vector<Chapter>,practice_stage_count> chapters;
    std::array<std::vector<std::string>,practice_stage_count> boss_phases;
    std::wstring (*phase_label)(std::wstring_view,Language)=nullptr;
    bool allows(int stage,PracticeSection section) const {
        if(stage<0||stage>=practice_stage_count||static_cast<int>(section)==4)return false;
        const auto &sections=allowed_sections[stage];
        return std::find(sections.begin(),sections.end(),section)!=sections.end() &&
            (section!=PracticeSection::Chapter||!chapters[stage].empty());
    }
    bool has_chapter(int stage,int id) const {
        if(stage<0||stage>=practice_stage_count||id<0)return false;
        const auto &entries=chapters[stage];
        return std::any_of(entries.begin(),entries.end(),[&](const Chapter &x){return x.id==id;});
    }
    bool allows_phase(int stage,int phase) const {
        return stage>=0&&stage<practice_stage_count&&phase>=0&&phase<=static_cast<int>(boss_phases[stage].size());
    }
};
inline std::string validate_practice(const PracticeSpec &s) {
    if(s.stage<0||s.stage>=practice_stage_count)return "Stage unavailable";
    if(static_cast<int>(s.section)<0||s.section>PracticeSection::Midboss2||static_cast<int>(s.section)==4)return "Section invalid";
    if(s.section==PracticeSection::Chapter?s.chapter_id<0:s.chapter_id!=-1)return "Chapter ID invalid";
    if(s.boss_phase<0||s.boss_phase>practice_max_boss_phase||(s.section!=PracticeSection::Boss&&s.boss_phase!=0))return "Boss phase invalid";
    if(s.shot<0||s.shot>2)return "Shot invalid";
    if(s.stage==practice_extra_stage?s.rank!=4:(s.rank<0||s.rank>3))return "Difficulty invalid";
    if(s.dynamic_rank<-6||s.dynamic_rank>(s.rank==0?4:16))return "Dynamic rank invalid";
    if(s.power<1||s.power>80)return "Power invalid";
    if(s.lives<0||s.lives>5)return "Spare lives invalid";
    if(s.bombs<0||s.bombs>5)return "Bombs invalid";
    if(s.respawn_bombs<0||s.respawn_bombs>3)return "Respawn bombs invalid";
    if(s.dialogue!=PracticeDialogue::Show&&s.dialogue!=PracticeDialogue::Skip)return "Dialogue invalid";
    if(s.boss_phase>0&&s.dialogue!=PracticeDialogue::Skip)return "Phase entry skips dialogue";
    if(s.seed_mode!=PracticeSeedMode::Fixed&&s.seed_mode!=PracticeSeedMode::Random)return "Seed mode invalid";
    return {};
}
inline std::string validate_practice(const PracticeSpec &s,const PracticeCapabilities &caps) {
    if(auto error=validate_practice(s);!error.empty())return error;
    if(!caps.allows(s.stage,s.section))return "Target not implemented";
    if(s.section==PracticeSection::Chapter&&!caps.has_chapter(s.stage,s.chapter_id))return "Chapter unavailable";
    if(!caps.allows_phase(s.stage,s.boss_phase))return "Boss phase unavailable";
    return {};
}
}
