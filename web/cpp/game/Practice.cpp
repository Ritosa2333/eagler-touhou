#include "Practice.hpp"
#include "PracticeCatalog.hpp"
#include "Ecl.hpp"
#include "GameGlobals.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <type_traits>

namespace th16 {
namespace {
using std::pair;

// Purple's VFile writes into the loaded ECL buffers before any enemy context binds.
class ECLHelper {
    std::vector<std::vector<u8>>& files;
    size_t file = 0, offset = 0;
public:
    bool valid = true;
    explicit ECLHelper(std::vector<std::vector<u8>>& buffers) : files(buffers) {}
    void SetFile(size_t index) { file = index; offset = 0; valid &= index < files.size(); }
    void SetPos(size_t pos) { offset = pos; }
    size_t GetPos() const { return offset; }
    ECLHelper& write(const void* value, size_t size) {
        if (!valid) return *this;
        auto& buffer = files[file];
        if (offset > buffer.size() || size > buffer.size() - offset) {
            valid = false;
            return *this;
        }
        std::memcpy(buffer.data() + offset, value, size);
        offset += size;
        return *this;
    }
    template<class T, std::enable_if_t<std::is_arithmetic_v<T>, int> = 0>
    ECLHelper& operator<<(T value) { return write(&value, sizeof(value)); }
    ECLHelper& operator<<(const char* value) { return write(value, std::strlen(value)); }
    template<class K, class V> ECLHelper& operator<<(pair<K,V> value) {
        SetPos(value.first);
        return *this << value.second;
    }
};

class Patcher {
    struct { int phase; bool dlg; } thPracParam;

#include "PracticePatches.inc"
public:
    explicit Patcher(const PracticeSelection& selection) : thPracParam{selection.phase, selection.dialogue} {}
    void apply(ECLHelper& ecl, const PracticeSelection& selection) {
        if (selection.spell >= 0) {
            THPatchSP(ecl, selection.spell);
            if (selection.stage == 5 && selection.spell_bug_fix) {
                ecl.SetFile(3);
                ECLJump(ecl, 0x1068c, 0x40c, 0);
                ecl.SetPos(0x40c);
                ecl.write(stage5_fix, sizeof(stage5_fix));
                ECLJump(ecl, 0x40c + sizeof(stage5_fix), 0x106bc, 0);
            }
        }
        else if (selection.section >= 10000) THStageWarp(ecl, selection.stage, selection.section % 100);
        else THPatch(ecl, selection.section);
    }
};
}

const char* const (*practice_phase_labels(int section, int spell, int& count))[3] {
    count = 0;
    const auto choices = [&count](const auto& table) {
        count = int(std::size(table));
        return table + 0;
    };
    if (spell >= 0) return (spell >= 90 && spell <= 105) || spell == 118 ? choices(practice_TH_SPELL_PHASE2) : nullptr;
    if (section == TH16_ST6_AUTUMN_FINAL) return choices(practice_TH16_AUTUMN_SPELL);
    if (section == 10406) return choices(practice_TH_PHASE_INF_MODE);
    if (section == TH16_ST6_SPRING_FINAL || section == TH16_ST6_SUMMER_FINAL ||
        section == TH16_ST6_WINTER_FINAL || section == TH16_ST7_END_S10) return choices(practice_TH_SPELL_PHASE2);
    return nullptr;
}

bool apply_practice_patch(EclProgram& program, const PracticeSelection& selection, std::string& error) {
    if (!selection.active || !selection.custom || (!selection.section && !selection.phase && !selection.spell_bug_fix)) return true;
    std::vector<std::vector<u8>> files;
    for (const auto& file : program.files) files.push_back(file->bytes);
    ECLHelper writer(files);
    Patcher(selection).apply(writer, selection);
    if (!writer.valid) {
        error = "TH16 practice patch does not match the loaded ECL bank";
        return false;
    }
    for (size_t index = 0; index < files.size(); ++index) {
        auto& file = *program.files[index];
        if (file.bytes == files[index]) continue;
        file.bytes.swap(files[index]);
        file.practice_patched = true;
    }
    return true;
}

std::string encode_practice_replay(const PracticeSelection& p) {
    if (!p.active || !p.custom) return {};
    char text[512];
    if (p.spell >= 0) {
        std::snprintf(text, sizeof(text),
            "{\"game\":\"th16\",\"version\":\"%s\",\"mode\":2,\"season_gauge\":%d,\"phase\":%d,\"bug_fix\":%s}",
            practice_version, p.gauge, p.phase, p.spell_bug_fix ? "true" : "false");
    } else {
        std::snprintf(text, sizeof(text),
            "{\"game\":\"th16\",\"version\":\"%s\",\"mode\":1,\"stage\":%d,\"section\":%d,\"phase\":%d,"
            "\"dlg\":%s,\"score\":%lld,\"life\":%d,\"bomb\":%d,\"bomb_fragment\":%d,\"season_gauge\":%d,"
            "\"season_gauge_percent\":%.6f,\"power\":%d,\"value\":%d,\"graze\":%d}",
            practice_version, p.stage - 1, p.section, p.phase, p.dialogue ? "true" : "false",
            static_cast<long long>(p.score), p.lives, p.bombs, p.bomb_fragments, p.gauge,
            p.gauge_fraction, p.power, p.point_value, p.graze);
    }
    return text;
}

PracticeSelection decode_practice_replay(std::string_view text, int stage, int spell) {
    PracticeSelection out;
    if (text.empty() || text.size() > 2048 || stage < 1 || stage > 7) return out;
    const auto field = [&](std::string_view name) {
        const std::string key = "\"" + std::string(name) + "\"";
        const size_t at = text.find(key);
        if (at == text.npos) return std::string{};
        const size_t colon = text.find(':', at + key.size());
        if (colon == text.npos) return std::string{};
        const auto start = text.find_first_not_of(" \t\r\n", colon + 1);
        if (start == text.npos) return std::string{};
        const auto end = text.find_first_of(",} \t\r\n", start);
        return std::string(text.substr(start, end == text.npos ? end : end - start));
    };
    const auto integer = [&](std::string_view name, i64 fallback, i64 low, i64 high) {
        const auto value = field(name);
        if (value.empty()) return fallback;
        char* end = nullptr;
        const i64 number = std::strtoll(value.c_str(), &end, 10);
        return end != value.c_str() && *end == '\0' ? std::clamp(number, low, high) : fallback;
    };
    const int mode = int(integer("mode", 0, 0, 2));
    if (field("game") != "\"th16\"" || mode == 0 || (mode == 2) != (spell >= 0)) return out;
    out.stage = stage;
    out.spell = spell;
    out.gauge = int(integer("season_gauge", mode == 2 ? 3 : 6, 0, 6));
    out.spell_bug_fix = spell >= 46 && spell <= 69 && field("bug_fix") == "true";
    if (mode == 1) {
        out.section = int(integer("section", 0, 0, 19999));
        if (out.section > 0 && out.section < 10000 &&
            (out.section > int(std::size(practice_sections)) || practice_sections[out.section - 1].stage != stage))
            return {};
        if (out.section >= 10000) {
            const auto& limits = practice_chapters[stage - 1];
            const int chapter = out.section % 100;
            if (out.section / 100 != 100 + stage || chapter < 1 || chapter > limits[0] + limits[1]) return {};
        }
        out.dialogue = out.section > 0 && out.section < 10000 && practice_sections[out.section - 1].dialogue && field("dlg") == "true";
        out.lives = int(integer("life", 8, 0, 8));
        out.bombs = int(integer("bomb", 8, 0, 8));
        out.bomb_fragments = int(integer("bomb_fragment", 0, 0, 4));
        out.score = integer("score", 0, 0, 9999999990ll);
        out.power = int(integer("power", 400, 100, 400));
        out.point_value = int(integer("value", 10000, 0, 999990));
        out.graze = int(integer("graze", 0, 0, 999999));
        const float fraction = std::strtof(field("season_gauge_percent").c_str(), nullptr);
        out.gauge_fraction = std::isfinite(fraction) ? std::clamp(fraction, 0.f, 1.f) : 0.f;
    }
    int phase_count = 0;
    if (practice_phase_labels(out.section, out.spell, phase_count))
        out.phase = int(integer("phase", 0, 0, phase_count - 1));
    out.active = true;
    return out;
}

bool practice_boss_music(const PracticeSelection& selection) {
    const int section = selection.section;
    return section > 0 && section <= int(std::size(practice_sections)) && practice_sections[section - 1].bgm;
}

void apply_practice_resources(GameGlobals& globals, const PracticeSelection& selection) {
    if (!selection.active || !selection.custom) return;
    constexpr int thresholds[] = {0, 100, 230, 390, 590, 840, 1140};
    if (selection.spell < 0 || selection.gauge != 3) {
        const int level = std::clamp(selection.gauge, 0, 6);
        int value = thresholds[level];
        if (selection.spell >= 0 && level == 4) value = 580;
        if (selection.spell < 0 && level < 6) {
            const int span = thresholds[level + 1] - value;
            value += std::clamp(int(std::floor(selection.gauge_fraction * span)), 0, span - 1);
        }
        globals.season_gauge = std::min(value, globals.season_gauge_max);
    }
    if (selection.spell >= 0) return;
    globals.score = i32(selection.score / 10);
    globals.lives = selection.lives;
    globals.bombs = selection.bombs;
    globals.bomb_fragments = selection.bomb_fragments;
    globals.power = std::min(selection.power, globals.power_max);
    globals.point_value = selection.point_value * 100;
    globals.graze = selection.graze;
    globals.extend_index = 0;
    while (u32(globals.score) >= globals.extend_threshold() && globals.extend_index < 11) ++globals.extend_index;
}
}
