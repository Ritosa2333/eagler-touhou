#include "thprac_th07.cpp"

#include <cassert>
#include <cstring>
#include <cstdlib>
#include <fstream>
#include <iterator>
#include <string_view>
#include "pbg4/Lzss.hpp"

void menuCases();
void inputCases();

static void replayCases()
{
    using namespace THPrac;
    using namespace THPrac::TH07;
    THPracParam restored{};
    auto load = [&](const auto& data) {
        return ReplayLoadParam(data, restored, "T7RP", THGuiPrac::mChapterSetup,
                               th_sections_cba, th_sections_cbt);
    };
    std::vector<uint8_t> header(256);
    std::memcpy(header.data(), "T7RP", 4);
    // An ordinary T7RP has no practice payload and must remain unchanged.
    const auto original = header;
    assert(!load(header) && original == header);
    THPracParam source{};
    source.mode = 1;
    source.stage = 7;
    source.section = 1234;
    source.score = 9876543210LL;
    source.cherry = 345670;
    source.rank = 24;
    source.rankLock = true;
    auto flat = source.GetJson();
    assert(restored.ReadJson(flat));
    assert(restored.mode == 1 && restored.stage == 7 && restored.section == 1234);
    assert(restored.score == source.score && restored.cherry == source.cherry);
    assert(restored.rank == 24 && restored.rankLock);
    // An arbitrary ID can round-trip as JSON, but is unsafe to apply.
    auto extended = header;
    assert(ReplaySaveParam(extended, flat) && !load(extended));
    for (const char* schema : {"thprac/portable-replay/1", "eagler-touhou/thprac-replay/1",
                               "eagler-touhou/thprac-session/1"}) {
        extended = header;
        const auto wrapped = std::string(R"({"game":"th07","schema":")") + schema +
            R"(","params":{"mode":1,"stage":7,"section":10801,"score":9876543210,"cherry":345670,"rank":24,"rankLock":true}})";
        assert(ReplaySaveParam(extended, wrapped) && load(extended));
        assert(restored.mode == 1 && restored.stage == 7 && restored.section == 10801);
        assert(restored.score == source.score && restored.cherry == source.cherry);
        assert(restored.rank == 24 && restored.rankLock);
        extended[extended.size() - 12] ^= 1;
        assert(!load(extended));
    }
    for (const char* bad : {
        R"({"game":"th06","version":"2.3.0.3","mode":1})",
        R"({"game":"th07","schema":"unknown","params":{}})",
        R"({"game":"th07","schema":"thprac/portable-replay/1","params":null})",
        R"({"game":"th07","schema":"thprac/portable-replay/1","params":{"game":"th06"}})",
        R"({"game":"th07","schema":"thprac/portable-replay/1","params":{"life":"5"}})",
        R"({"game":"th07","mode":1,"stage":-1})",
        R"({"game":"th07","mode":1,"stage":8})",
        R"({"game":"th07","mode":1,"stage":1,"section":10299})",
        R"({"game":"th07","mode":1,"stage":0,"section":-1})",
        R"({"game":"th07","mode":1,"score":9223372036854775808})", "{"}) {
        extended = header;
        assert(ReplaySaveParam(extended, bad) && !load(extended));
    }
    extended = header;
    assert(ReplaySaveParam(extended, R"({"game":"th07","mode":0})"));
    assert(load(extended) && !restored.mode);
    std::string upstreamTh07 =
        "{\"version\":\"2.3.0.3\",\"game\":\"th07\",\"mode\":1,\"stage\":5,"
        "\"section\":60,\"phase\":2,\"frame\":23456,\"dlg\":true,\"score\":87654320,"
        "\"life\":4,\"bomb\":2,\"power\":112,\"graze\":2300,\"point_total\":460,"
        "\"point_stage\":47,\"cherry\":12000,\"cherryMax\":321000,\"cherryPlus\":8000,"
        "\"spellBonus\":6,\"rank\":28,\"rankLock\":true}";
    assert(restored.ReadJson(upstreamTh07));
    assert(restored.mode == 1 && restored.stage == 5 && restored.section == 60 && restored.phase == 2);
    assert(restored.frame == 23456 && restored.dlg && restored.score == 87654320);
    assert(restored.life == 4 && restored.bomb == 2 && restored.power == 112 && restored.graze == 2300);
    assert(restored.point_total == 460 && restored.point_stage == 47 && restored.cherry == 12000);
    assert(restored.cherryMax == 321000 && restored.cherryPlus == 8000 && restored.spellBonus == 6);
    assert(restored.rank == 28 && restored.rankLock);
    for (int stage = 0; stage < int(std::size(THGuiPrac::mChapterSetup)); ++stage) {
        auto& counts = THGuiPrac::mChapterSetup[stage];
        for (int i = 0; i <= counts[0] + counts[1]; ++i) {
            THPracParam preset{};
            preset.mode = 1;
            preset.stage = stage;
            preset.section = i ? 10000 + 100 * (stage + 1) + i : 0;
            preset.life = 5;
            auto file = header;
            assert(!ReplaySaveParam(file, preset.GetJson(), header.size()));
            assert(file == header);
            assert(ReplaySaveParam(file, preset.GetJson()));
            assert(load(file));
            assert(restored.stage == stage && restored.section == preset.section && restored.life == 5);
            file.pop_back();
            assert(!load(file));
            if (i) {
                preset.stage = stage ? 0 : 1;
                file = header;
                assert(ReplaySaveParam(file, preset.GetJson()));
                assert(!load(file));
            }
        }
    }
}

// Independent 1.00b instruction bytes from the stage 1 midboss fixture.
static constexpr int midOffset = 0x2580;
static constexpr uint32_t midBefore[]{0x3c, 0x100029, 0xff00, 0x1a, 0xffffffff, 0xcffff, 0xffff00};
static constexpr uint32_t midAfter[]{0x3c, 0x100072, 0xff00, 0, 0x100000, 0xc0000, 0xff00};

static void patchCases()
{
    using namespace THPrac;
    using namespace THPrac::TH07;
    assert(SDL_crc32(0, "123456789", 9) == 0xcbf43926u);
    std::array<uint8_t, 8> bytes{0x10, 0x11, 0x12, 0x13, 0x20, 0x21, 0x22, 0x23};
    const auto original = bytes;
    ECLHelper helper;
    std::span<uint8_t> files[]{bytes};
    helper.SetBaseAddr(files);
    helper.SetPos(1);
    helper << uint16_t{0xa2a1};
    helper.SetPos(6);
    helper << uint16_t{0xb3b2};
    assert(helper.valid);
    assert((bytes == std::array<uint8_t, 8>{0x10, 0xa1, 0xa2, 0x13, 0x20, 0x21, 0xb2, 0xb3}));
    bytes = original;
    helper.SetPos(7);
    helper << uint16_t{0};
    assert(!helper.valid && bytes == original);

    THReset();
    thPracParam.mode = 1;
    thPracParam.section = TH07_ST1_MID2;
    std::vector<uint8_t> sample(midOffset + sizeof(midBefore));
    std::memcpy(sample.data() + midOffset, midBefore, sizeof(midBefore));
    auto expected = sample;
    std::memcpy(expected.data() + midOffset, midAfter, sizeof(midAfter));
    SectionEffects effects;
    // The abbreviated data is valid for testing the instruction writer
    // but the actual dispatcher must reject it before changing any byte.
    const auto pristine = sample;
    assert(!THSectionPatch(sample, effects));
    assert(sample == pristine && effects == SectionEffects{});
    ECLHelper ecl;
    std::span<uint8_t> script[]{sample};
    ecl.SetBaseAddr(script);
    THPatch(ecl, TH07_ST1_MID2, effects);
    assert(ecl.valid && sample == expected);
    assert(effects.warpCount == 2 && effects.warpTime == 0xa60);
    THReset();
}

static uint32_t read32(const std::vector<uint8_t>& data, size_t offset)
{
    assert(offset <= data.size() && data.size() - offset >= 4);
    uint32_t result;
    std::memcpy(&result, data.data() + offset, 4);
    return result;
}

static std::vector<uint8_t> decompress(std::vector<uint8_t>& data, size_t begin, size_t end, uint32_t size)
{
    assert(begin <= end && end <= data.size() && end - begin <= INT32_MAX);
    auto* bytes = Lzss::Decompress(data.data() + begin, int(end - begin), nullptr, size);
    assert(bytes);
    std::vector<uint8_t> result(bytes, bytes + size);
    std::free(bytes);
    return result;
}

static void retailCases(const char* path)
{
    using namespace THPrac;
    using namespace THPrac::TH07;
    std::ifstream stream(path, std::ios::binary);
    assert(stream);
    std::vector<uint8_t> dat{std::istreambuf_iterator<char>(stream), std::istreambuf_iterator<char>()};
    assert(dat.size() >= 16 && std::memcmp(dat.data(), "PBG4", 4) == 0);
    const auto tableOffset = read32(dat, 8);
    auto table = decompress(dat, tableOffset, dat.size(), read32(dat, 12));
    struct Entry { std::string name; uint32_t offset, size; };
    std::vector<Entry> entries;
    size_t at = 0;
    for (uint32_t i = 0; i < read32(dat, 4); ++i) {
        const auto start = at;
        while (at < table.size() && table[at]) ++at;
        assert(at < table.size());
        std::string name(reinterpret_cast<const char*>(table.data() + start), at - start);
        ++at;
        entries.push_back({name, read32(table, at), read32(table, at + 4)});
        at += 12;
    }
    std::vector<uint8_t> ecls[8];
    constexpr unsigned crc[]{0xb0aec128, 0xb5b3ccc6, 0x034533b8, 0x794f283e,
                             0x49e331a9, 0x92758a31, 0x22ebe51d, 0xbfa7c466};
    for (int stage = 0; stage < 8; ++stage) {
        const auto name = "ecldata" + std::to_string(stage + 1) + ".ecl";
        for (size_t i = 0; i < entries.size(); ++i) {
            const auto& entry = entries[i];
            if (entry.name != name && entry.name != "data/" + name) continue;
            const auto end = i + 1 < entries.size() ? entries[i + 1].offset : tableOffset;
            ecls[stage] = decompress(dat, entry.offset, end, entry.size);
        }
        assert(!ecls[stage].empty());
        assert(SDL_crc32(0, ecls[stage].data(), ecls[stage].size()) == crc[stage]);
    }
    assert(ecls[0].size() >= midOffset + sizeof(midBefore));
    assert(!std::memcmp(ecls[0].data() + midOffset, midBefore, sizeof(midBefore)));

    bool seen[104]{};
    unsigned cases = 0;
    for (int stage = 0; stage < 8; ++stage) {
        auto visit = [&](const auto& groups) {
            for (const auto& group : groups) {
                for (auto section : group) {
                    if (!section || seen[section]) continue;
                    seen[section] = true;
                    for (int phase = 0; phase < 3; ++phase)
                    for (int difficulty = 0; difficulty < 6; ++difficulty)
                    for (int shot = 0; shot < 6; ++shot)
                    for (int dialogue = 0; dialogue < 2; ++dialogue) {
                        THReset();
                        thPracParam.mode = 1;
                        thPracParam.stage = stage;
                        thPracParam.section = section;
                        thPracParam.phase = phase;
                        thPracParam.dlg = dialogue;
                        g_GameManager.difficulty = difficulty;
                        g_GameManager.shotTypeAndCharacter = shot;

                        auto expected = ecls[stage];
                        std::span<uint8_t> files[]{expected};
                        ECLHelper ecl;
                        ecl.SetBaseAddr(files);
                        SectionEffects direct, dispatched;
                        THPatch(ecl, section, direct);
                        assert(ecl.valid);
                        auto bytes = ecls[stage];
                        assert(THSectionPatch(bytes, dispatched));
                        assert(bytes == expected && dispatched == direct);
                        if (section == TH07_ST1_MID2)
                            assert(!std::memcmp(bytes.data() + midOffset, midAfter, sizeof(midAfter)));
                        auto bad = ecls[stage];
                        bad[0] ^= 1;
                        const auto before = bad;
                        SectionEffects aborted;
                        assert(!THSectionPatch(bad, aborted));
                        assert(bad == before && aborted == SectionEffects{} && thFakeShot == -1);
                        ++cases;
                    }
                }
            }
        };
        visit(th_sections_cba[stage]);
        visit(th_sections_cbt[stage]);

        auto corrupted = ecls[stage];
        corrupted[0] ^= 1;
        auto bytes = corrupted;
        SectionEffects effects;
        assert(!THSectionPatch(bytes, effects));
        assert(bytes == corrupted && effects == SectionEffects{});
        bytes = ecls[stage];
        thPracParam.section = 10101 + 100 * ((stage + 1) % 8);
        assert(!THSectionPatch(bytes, effects));
        assert(bytes == ecls[stage] && effects == SectionEffects{});
        thPracParam.mode = 0;
        assert(THSectionPatch(bytes, effects));
        assert(bytes == ecls[stage] && effects == SectionEffects{});
        THReset();
        assert(THSectionPatch(bytes, effects));
        assert(bytes == ecls[stage] && thFakeShot == -1);
    }
    for (int id = 1; id <= 103; ++id) assert(seen[id]);
    assert(cases == 103 * 3 * 6 * 6 * 2);
    std::printf("TH07 retail ECL passed %u cases\\n", cases);
}

int main(int argc, char** argv)
{
    assert(SDL_Init(0));
    THPrac::g_gameGuiContext = ImGui::CreateContext();
    menuCases();
    if (argc == 1) {
        inputCases();
        replayCases();
        patchCases();
        if (const char* path = std::getenv("TH07_RETAIL_DAT")) retailCases(path);
        else std::puts("TH07 retail ECL skipped (TH07_RETAIL_DAT unset)");
    } else {
        assert(argc == 2 && std::string_view(argv[1]) == "--menu");
    }
    ImGui::DestroyContext();
    THPrac::g_gameGuiContext = nullptr;
    SDL_Quit();
}
