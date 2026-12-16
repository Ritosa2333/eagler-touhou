#include "thprac_th07.cpp"

#include <cassert>
#include <cstring>

int main()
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
