// th16 原生参考用例：得分上限与续命推进、成绩文件镜像 / 写出字节、符卡练习表。
//
// 职责与生命周期：进程即用例——先核 0x43e080 的得分上限与续命计数，再按 tests/th16/golden/score-file.json 依次走
// 0x4497e0 建镜像 → 改字节 → 0x449a00 写出（五个用例，后一个用例读前一个的写出字节），最后核 0x4560b0 符卡练习表。
// 原版函数锚点：0x43e080 add_score / 0x449720 公共块 / 0x449880 解析成绩 / 0x449a00 写出 / 0x4560b0 符卡练习表。
// 与相邻用例的关系：黄金与 tests/th16/harness/score-file.test.mjs、tests/th16/harness/spell-practice-table.test.mjs 同一份
// （tools/oracle/score-golden.py 以 Unicorn 直跑原版得到）；宿主 GameSession 开机读写同一组函数。
#include "Sha1.hpp"
#include "Test.hpp"

#include "game/GameGlobals.hpp"
#include "game/Rng.hpp"
#include "game/ScoreFile.hpp"
#include "game/SpellPracticeTable.hpp"

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <memory>

using namespace th16;
using namespace th16test;

namespace {

// 0x43e080：参数为难度 / 得分 / 续命门槛下标 / 残机 / 加分；期望为得分 / 门槛下标 / 残机 / 本次续命次数
void check_score_cap(Report& report) {
    const i32 scenarios[10][9] = {
        {1, 999999998, 10, 6, 10, 999999999, 10, 6, 0},
        {1, 999999999, 10, 6, 10, 999999999, 214, 8, 2},
        {1, 999999999, 10, 8, 13000000, 999999999, 214, 8, 0},
        {1, 999999999, 214, 8, 653532160, 999999999, 214, 8, 0},
        {1, 999999999, 214, 8, 653532170, 999999999, 238, 8, 0},
        {1, 999999999, 10, 8, 2147483647, 999999999, 238, 8, 0},
        {4, 999999999, 6, 6, 10, 999999999, 7, 7, 1},
        {4, 999999999, 12, 8, 1120148480, 999999999, 12, 8, 0},
        {4, 999999999, 12, 8, 1120148490, 999999999, 13, 8, 0},
        {4, 999999999, 6, 8, 2147483647, 999999999, 13, 8, 0},
    };
    for (const auto& row : scenarios) {
        GameGlobals globals;
        globals.difficulty = row[0];
        globals.score = row[1];
        globals.extend_index = row[2];
        globals.lives = row[3];
        const i32 extends = globals.add_score(row[4]);
        report.check(globals.score == row[5] && globals.extend_index == row[6] && globals.lives == row[7] && extends == row[8],
                     "0x43e080 difficulty " + std::to_string(row[0]) + " score " + std::to_string(row[1]) + " extend " +
                         std::to_string(row[2]) + " points " + std::to_string(row[4]));
    }
}

// tools/oracle/score-oracle.py 同口径：RNG 种子 0 填 noise → 0x4497e0（可先读入已有文件）→ 镜像；
// 按 偏移:十六进制（相对成绩对象基址）改镜像 → 0x449a00 写出 → 写盘后镜像
void check_score_file(Report& report, const Json& cases) {
    constexpr std::size_t kImage = sizeof(ScoreBlock) * ScoreFile::kShots + sizeof(ScoreStats);
    std::map<std::string, std::vector<u8>> saved;
    for (const Json& row : cases.array) {
        const std::string name = row.at("name").string;
        const std::string what = "score file " + name;
        auto scores = std::make_unique<ScoreFile>();
        Rng rng;
        for (u16& n : scores->stats.noise) n = rng.next16();
        const Json& load = row.at("load");
        if (!load.is_null()) {
            const std::string spec = load.string;
            const auto variant = spec.find(':');
            std::vector<u8> bytes = saved[spec.substr(0, variant)];
            if (variant != std::string::npos && spec.substr(variant + 1) == "badver") bytes[8] = 3;
            scores->load_image(bytes.data(), u32(bytes.size()));
        }
        auto* image = reinterpret_cast<u8*>(scores->blocks);
        const std::vector<u8> before(image, image + kImage);
        for (const Json& poke : row.at("pokes").array) {
            const std::string& text = poke.string;
            if (text == "unlock-all") {
                scores->unlock_all();
                continue;
            }
            const auto colon = text.find(':');
            const std::size_t offset = std::strtoul(text.c_str(), nullptr, 16);
            report.check(colon != std::string::npos && offset >= 8 && (text.size() - colon - 1) % 2 == 0 &&
                             offset - 8 + (text.size() - colon - 1) / 2 <= kImage,
                         what + " poke range");
            for (std::size_t i = colon + 1; i + 1 < text.size(); i += 2)
                image[offset - 8 + (i - colon - 1) / 2] = u8(std::strtoul(text.substr(i, 2).c_str(), nullptr, 16));
        }
        const std::vector<u8> written = scores->save_image();
        const std::vector<u8> after(image, image + kImage);
        report.check(rng.seed == u16(row.at("rng_seed").integer), what + " 0x449720 RNG steps");
        report.check(sha1_hex(std::string_view(reinterpret_cast<const char*>(before.data()), before.size())) == row.at("image").string,
                     what + " image after 0x4497e0");
        report.check(written.size() == std::size_t(row.at("saved_size").integer), what + " saved size");
        report.check(sha1_hex(std::string_view(reinterpret_cast<const char*>(written.data()), written.size())) == row.at("saved").string,
                     what + " 0x449a00 bytes (LZSS 0x457b20 + 0x402330)");
        report.check(sha1_hex(std::string_view(reinterpret_cast<const char*>(after.data()), after.size())) ==
                         row.at("image_after_save").string,
                     what + " checksums / indices written back");
        saved[name] = written;
    }
}

// 0x4560b0：按难度字节重排；未解锁的槽为 -1；最高分取 /10*10 且只升不降
void check_spell_table(Report& report) {
    ScoreFile unlocked;
    for (int id = 0; id < ScoreFile::kSpellRecords; ++id)
        unlocked.blocks[ScoreFile::kAllShotsBlock].spells[id].attempts[0] = 1;
    i32 out[5];
    SpellPracticeTable::fill_slot_ids(2, 0, out, &unlocked);
    // group2 slot0：表 {20,21} 难度 2/3 → 槽 2/3
    const i32 expected[5] = {-2, -2, 20, 21, -2};
    report.check(std::memcmp(out, expected, sizeof(out)) == 0, "0x4560b0 group2 slot0 remaps by difficulty 2/3");
    ScoreFile locked;
    SpellPracticeTable::fill_slot_ids(2, 0, out, &locked);
    const i32 locked_expected[5] = {-2, -2, -1, -1, -2};
    report.check(std::memcmp(out, locked_expected, sizeof(out)) == 0, "0x4560b0 locked slots are -1");
    unlocked.blocks[0].spells[20].high_score = 123450;
    unlocked.blocks[0].spells[20].captures[1] = 2;
    unlocked.blocks[0].spells[20].attempts[1] = 5;
    unlocked.update_spell_high_score(0, 20, 999999);
    const auto& spell = unlocked.blocks[0].spells[20];
    report.check(spell.high_score == 999990 && spell.captures[1] == 2 && spell.attempts[1] == 5,
                 "0x970 high score floors to /10*10");
}
}

int main() {
    Report report;
    Json root;
    std::string error;
    if (!golden("score-file", root, error)) {
        std::fprintf(stderr, "%s\n", error.c_str());
        return 1;
    }
    check_score_cap(report);
    check_score_file(report, root.at("cases"));
    check_spell_table(report);
    return report.exit("th16-score");
}
