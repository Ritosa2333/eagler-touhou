#include "thprac_th06.cpp"

#include <cassert>
#include <iostream>
#include <cstring>

namespace {
static void test_random() {
    std::uint32_t hash=2166136261u;
    for(unsigned seed=0;seed<=65535;++seed) {
        const int value=THPrac::TH06::PurpleDollsRandomInsert(std::uint16_t(seed));
        assert(value>=0 && value<=640);
#ifdef _MSC_VER
        std::default_random_engine engine(seed);
        std::uniform_int_distribution<int> distribution(0,640);
        assert(value==distribution(engine));
#endif
        hash=(hash^std::uint32_t(value))*16777619u;
    }
    assert(hash==2316479866u);
    std::cout << "65536 seeds, compatibility digest=" << hash << '\n';
}
}

namespace {
struct TestSprite {float heightPx=16;};
struct TestBullet {
    int state=1;float speed=0;
    struct {float x=0,y=0;} pos;
    struct {struct {TestSprite* sprite;} spriteBullet;} sprites;
};
static void test_wall() {
    TestSprite sprite;std::array<TestBullet,3> bullets{};
    for(auto& b:bullets)b.sprites.spriteBullet.sprite=&sprite;
    bullets[0].pos={100,0};bullets[1].pos={20,0};bullets[2].pos={1,0};bullets[2].state=5;
    for(float decision:{0.1f,0.3f,0.5f,0.95f}) {
        int draws=0;auto rng=[&](){return draws++==0?decision:0.25f;};
        float expected=0;
        if(decision<0.2f)expected=1.57079632679f-20*3.14159f/256-0.5235988f+0.25f*0.5235988f;
        else if(decision<0.4f)expected=1.57079632679f-20*3.14159f/256-1.570796f+0.25f*1.745329f;
        else if(decision<0.9f)expected=3.14159f-100*3.14159f/256-0.2617f+0.25f*0.5235988f;
        else expected=0.25f*6.28318f-3.1415926f;
        const float actual=THPrac::TH06::WallAngle(THPrac::TH06::TH06_ST6_BOSS6,0,0,0,100,0,0,bullets,rng);
        assert(draws==2 && std::abs(expected-actual)<0.00001f);
    }
    int draws=0;
    const float final=THPrac::TH06::WallAngle(THPrac::TH06::TH06_ST6_BOSS9,0,0,0,100,100,0,bullets,[&](){++draws;return 0.5f;});
    assert(draws==2 && std::abs(final-(1.57079632679f-100*3.14159f/256))<0.00001f);
    const float near=THPrac::TH06::WallSnipe(2,0,0,0,100,100,0);
    const float far=THPrac::TH06::WallSnipe(2,0,0,0,800,100,0);
    assert(std::abs(near-(0.5f+1.57079632679f))<0.00001f);
    assert(std::abs(far-(2+1.57079632679f))<0.00001f);
    std::puts("Purple TH06 wall branches, eligibility, two-draw sequence and snipe distance passed");
}
}

int main()
{
    test_wall();
    test_random();
    using namespace THPrac;
    using namespace THPrac::TH06;
    THPracParam restored{};
    auto load = [&](const auto& data) {
        return ReplayLoadParam(data, restored, "T6RP", THGuiPrac::mChapterSetup,
                               th_sections_cba, th_sections_cbt, 3);
    };
    std::vector<uint8_t> header(256);
    std::memcpy(header.data(), "T6RP", 4);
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
