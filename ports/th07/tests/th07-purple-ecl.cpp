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

static std::uint32_t read32(const std::vector<std::uint8_t>& data,std::size_t at){
 assert(at+4<=data.size());std::uint32_t result;std::memcpy(&result,data.data()+at,4);return result;
}
static std::vector<std::uint8_t> decompress(std::vector<std::uint8_t>& data,std::size_t begin,std::size_t end,std::size_t size){
 assert(begin<=end&&end<=data.size());
 auto* bytes=Lzss::Decompress(data.data()+begin,int(end-begin),nullptr,unsigned(size));
 assert(bytes);std::vector<std::uint8_t> result(bytes,bytes+size);std::free(bytes);return result;
}

static void retailCases(const char* path)
{
    using namespace THPrac;
    using namespace THPrac::TH07;
 std::ifstream stream(path,std::ios::binary);assert(stream);
 std::vector<std::uint8_t> dat{std::istreambuf_iterator<char>(stream),std::istreambuf_iterator<char>()};
 assert(dat.size() >= 16 && std::memcmp(dat.data(),"PBG4",4)==0);
 const auto tableOffset=read32(dat,8);
 auto table=decompress(dat,tableOffset,dat.size(),read32(dat,12));
 struct Entry{std::string name;std::size_t offset,size;};
 std::vector<Entry> entries;
 std::size_t at=0;
 for(unsigned i=0;i<read32(dat,4);++i){
  const auto start=at;while(at<table.size()&&table[at])++at;assert(at<table.size());
  std::string name(reinterpret_cast<const char*>(table.data()+start),at-start);++at;
  entries.push_back({name,read32(table,at),read32(table,at+4)});at+=12;
 }
 std::vector<std::uint8_t> ecls[8];
 for(std::size_t i=0;i<entries.size();++i)for(int stage=0;stage<8;++stage){
  if(entries[i].name=="data/ecldata"+std::to_string(stage+1)+".ecl"||entries[i].name=="ecldata"+std::to_string(stage+1)+".ecl")
   ecls[stage]=decompress(dat,entries[i].offset,i+1<entries.size()?entries[i+1].offset:tableOffset,entries[i].size);
 }
 const unsigned crc[8]={0xb0aec128,0xb5b3ccc6,0x034533b8,0x794f283e,0x49e331a9,0x92758a31,0x22ebe51d,0xbfa7c466};
 for(int i=0;i<8;++i){assert(!ecls[i].empty());assert(SDL_crc32(0,ecls[i].data(),ecls[i].size())==crc[i]);}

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
        if (const char* path = std::getenv("TH07_RETAIL_DAT")) retailCases(path);
        else std::puts("TH07 retail ECL skipped (TH07_RETAIL_DAT unset)");
    } else {
        assert(argc == 2 && std::string_view(argv[1]) == "--menu");
    }
    ImGui::DestroyContext();
    THPrac::g_gameGuiContext = nullptr;
    SDL_Quit();
}
