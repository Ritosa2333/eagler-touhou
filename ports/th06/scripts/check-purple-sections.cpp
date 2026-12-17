#include "thprac_th06.cpp"

#include <cassert>
#include <iostream>
#include <cstring>
#include <cstdlib>
#include <SDL3/SDL.h>
#include <filesystem>

namespace {
static void test_auto_name()
{
    using namespace THPrac;
    using namespace THPrac::TH06;
    auto& options = g_adv_igi_options;
    const auto saved = options;
    ResultScreen screen;
    std::memcpy(screen.hscr.name, "        ", 9);
    std::strcpy(options.th06_autoname_name, "a~bcdefgh");
    options.th06_autoname = false;
    th06_autoName_score(screen);
    assert(screen.cursor == 1 && screen.hscr.name[0] == ' ');
    options.th06_autoname = true;
    th06_autoName_score(screen);
    assert(screen.cursor == 7 && !std::memcmp(screen.hscr.name, "a\xA5" "bcdefg", 9));
    screen.cursor = 0;
    screen.resultScreenState = RESULT_SCREEN_STATE_OVERWRITE_REPLAY_FILE;
    screen.frameTimer = 0;
    th06_autoName_rep(screen);
    assert(screen.replayName[0] == 0 && screen.cursor == 0);
    screen.resultScreenState = RESULT_SCREEN_STATE_WRITING_REPLAY_NAME;
    std::strcpy(options.th06_autoname_name, "A~");
    th06_autoName_rep(screen);
    assert(screen.cursor == 1 && !std::memcmp(screen.replayName, "A\xA5      ", 8));
    std::memcpy(screen.replayName, "manual  ", 8);
    screen.frameTimer = 32;
    th06_autoName_rep(screen);
    assert(screen.cursor == 1);
    screen.frameTimer = 0;
    th06_autoName_rep(screen);
    assert(screen.cursor == 5 && !std::memcmp(screen.replayName, "manual  ", 8));
    options.th06_autoname_name[0] = 0;
    std::memset(screen.replayName, ' ', 8);
    th06_autoName_rep(screen);
    assert(screen.cursor == 5 && !std::memcmp(screen.replayName, "        ", 8));
    options = saved;
}

static void test_replay_padding()
{
    using namespace THPrac;
    // A plain USER block may have an odd length. Only PRAC pads its string.
    std::vector<uint8_t> chain(0x24 + 13);
    std::memcpy(chain.data(), "t15r", 4);
    chain[12] = 0x24;
    std::memcpy(chain.data() + 0x24, "USER", 4);
    chain[0x28] = 13;
    for (size_t length = 1; length <= 4; ++length) {
        auto bytes = chain;
        const std::string text(length, 'x');
        std::string result;
        assert(ReplaySaveParam(bytes, text));
        assert(ReplayLoadParam(bytes, result) && result == text);
        bytes.back() = '!';
        assert(!ReplayLoadParam(bytes, result) && result == text);
    }
    // The legacy checksum must be valid so this rejection tests the padding.
    std::vector<uint8_t> legacy(256);
    std::memcpy(legacy.data(), "T6RP", 4);
    assert(ReplaySaveParam(legacy, "{}"));
    legacy[259] = '!';
    uint32_t checksum = 0x3f000318 + legacy[14];
    uint8_t key = legacy[14];
    for (size_t i = 15; i < legacy.size(); ++i) {
        checksum += uint8_t(legacy[i] - key);
        key += 7;
    }
    std::memcpy(legacy.data() + 8, &checksum, 4);
    std::string result = "previous";
    assert(!ReplayLoadParam(legacy, result) && result == "previous");
}

static void test_random() {
    using namespace THPrac::TH06;
    thPracParam.Reset();
    thPracParam.phase = 3;
    std::vector<uint8_t> script(0x8000);
    std::span<uint8_t> files[]{script};
    THPrac::ECLHelper ecl;
    ecl.SetBaseAddr(files);
    std::uint32_t hash=2166136261u;
    for(unsigned seed=0;seed<=65535;++seed) {
        g_Rng.Initialize(uint16_t(seed));
        THPatch(ecl, TH06_ST5_BOSS6);
        assert(ecl.valid && g_Rng.seed == seed && !g_Rng.generationCount);
        const int value = g_BulletManager.nextBulletIndex;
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
static void test_wall()
{
    using namespace THPrac::TH06;
    thPracParam.Reset();
    thPracParam.mode = 1;
    thPracParam.stage = 5;
    thPracParam.wall_prac_st6 = true;
    auto& boss = g_EnemyManager.enemies[0];
    boss.position.x = boss.position.y = g_Player.positionCenter.x = 0;
    g_Player.positionCenter.y = 100;
    AnmLoadedSprite sprite{};
    sprite.heightPx = 16;
    auto& bullets = g_BulletManager.bullets;
    for (int i = 0; i < 3; ++i) {
        auto& b = bullets[i];
        b.sprites.spriteBullet.sprite = &sprite;
        b.state = i == 2 ? BULLET_STATE_DESPAWNING : BULLET_STATE_FIRED;
        b.speed = b.pos.y = 0;
        b.pos.x = i == 0 ? 100 : i == 1 ? 20 : 1;
    }
    // Exercise all four decisions, using a second copy of the real game
    // generator to check the angle and the exact number of draws.
    bool visited[4]{};
    bool finalAimed = false, finalFree = false;
    for (unsigned seed = 0; seed <= 65535; ++seed) {
        Rng expectedRng{};
        expectedRng.Initialize(uint16_t(seed));
        auto draw = [&] { return float(double(expectedRng.GetRandomU32()) / 4294967296.0); };
        const float decision = draw(), random = draw();
        const int branch = decision < .2f ? 0 : decision < .4f ? 1 : decision < .9f ? 2 : 3;
        auto compare = [&](float expected) {
            g_Rng.Initialize(uint16_t(seed));
            const float actual = th06_wall_prac(2, &boss);
            assert(std::abs(expected - actual) < 0.00001f);
            assert(g_Rng.generationCount == 4 && g_Rng.seed == expectedRng.seed);
        };
        if (!visited[branch]) {
            thPracParam.section = TH06_ST6_BOSS6;
            const float expected[]{
                1.57079632679f - 20 * 3.14159f / 256 - 0.5235988f + random * 0.5235988f,
                1.57079632679f - 20 * 3.14159f / 256 - 1.570796f + random * 1.745329f,
                3.14159f - 100 * 3.14159f / 256 - 0.2617f + random * 0.5235988f,
                random * 6.28318f - 3.1415926f
            };
            compare(expected[branch]);
            visited[branch] = true;
        }
        thPracParam.section = TH06_ST6_BOSS9;
        boss.position.x = 100;
        th06_wall_prac_boss_pos(&boss);
        boss.position.x = 0;
        if (decision < 0.8 && !finalAimed) {
            compare(1.57079632679f - 100 * 3.14159f / 256 + (random - .5f) * 2 * .34f);
            finalAimed = true;
        } else if (decision >= 0.8 && !finalFree) {
            compare(random * 6.28318f - 3.1415926f);
            finalFree = true;
        }
    }
    for (bool hit : visited) assert(hit);
    assert(finalAimed && finalFree);
    thPracParam.snipeN = 100;
    thPracParam.snipeF = 0;
    assert(std::abs(th06_wall_prac2(2, 0, 0) - (.5f + 1.57079632679f)) < .00001f);
    g_Player.positionCenter.y = 800;
    assert(std::abs(th06_wall_prac2(2, 0, 0) - (2 + 1.57079632679f)) < .00001f);
    thPracParam.mode = 0;
    auto before = g_Rng.generationCount;
    assert(th06_wall_prac(2, &boss) == 2 && g_Rng.generationCount == before);
    assert(th06_wall_prac2(2, 0, 0) == 2);
    for (int i = 0; i < 3; ++i) bullets[i].sprites.spriteBullet.sprite = nullptr;
}

static void test_save()
{
    using namespace THPrac::TH06;
    namespace fs = std::filesystem;
    auto directory = (fs::temp_directory_path() / "th06-save-XXXXXX").string();
    assert(mkdtemp(directory.data()));
    auto previous = fs::current_path();
    fs::current_path(directory);
    g_Supervisor.curState = SUPERVISOR_STATE_GAMEMANAGER;
    g_GameManager.demoMode = g_GameManager.isInReplay = 0;
    auto& stats = TH06Save::singleton();
    for (int spell = 0; spell < 65; ++spell)
    for (int diff = 0; diff < 5; ++diff)
    for (int shot = 0; shot < 4; ++shot) {
        stats.AddAttempt(spell, diff, shot);
        stats.AddTimeOut(spell, diff, shot);
        stats.AddCapture(spell, diff, shot);
        for (auto state : {TH06Save::Capture, TH06Save::Attempt, TH06Save::Timeout}) {
            assert(stats.GetCurrentSpellCardCount(spell, diff, shot, state) == 1);
            assert(stats.GetTotalSpellCardCount(spell, diff, shot, state) == 1);
        }
    }
    stats.AddCapture(65, 0, 0);
    stats.AddAttempt(-1, 0, 0);
    stats.AddTimeOut(0, 5, 0);
    stats.AddTimeOut(0, 0, 4);
    assert(!stats.GetCurrentSpellCardCount(-1, 0, 0, TH06Save::Capture));
    assert(!stats.GetTotalSpellCardCount(65, 0, 0, TH06Save::Capture));
    assert(!stats.GetTotalSpellCardCount(0, 0, 0, TH06Save::TH06SpellState(3)));
    stats.save_total.SC_History[64][4][3][0] = INT32_MAX;
    stats.save_total.timePlayer[4][3] = 1234567890123LL;
    stats.AddCapture(64, 4, 3);
    assert(stats.GetTotalSpellCardCount(64, 4, 3, TH06Save::Capture) == INT32_MAX);
    assert(stats.GetCurrentSpellCardCount(64, 4, 3, TH06Save::Capture) == 2);
    assert(stats.GetTotalGameTime(4, 3) == 1234567890123LL);
    assert(!stats.GetTotalGameTime(5, 3));
    TH06Save reload;
    assert(reload.GetTotalGameTime(4, 3) == 1234567890123LL);
    assert(reload.GetTotalSpellCardCount(64, 4, 3, TH06Save::Capture) == INT32_MAX);
    fs::current_path(previous);
    fs::remove_all(directory);
}
}

int main()
{
    assert(SDL_Init(0));
    test_auto_name();
    test_replay_padding();
    test_save();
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
    assert(!load(header));
    auto legacy = header;
    assert(ReplaySaveParam(legacy, R"({"schema":"eagler-touhou/thprac-replay/1","game":"th06","params":{"mode":1,"stage":99,"life":99,"rank":-5}})"));
    assert(load(legacy));
    assert(restored.mode == 1 && restored.stage == 6 && restored.life == 8 && restored.rank == 0);
    legacy.back() ^= 1;
    assert(!load(legacy));
    auto foreign = header;
    assert(ReplaySaveParam(foreign, R"({"version":"2.3.0.3","game":"th07","mode":1,"stage":5})"));
    assert(!load(foreign));
    assert(restored.mode == 1 && restored.stage == 6 && restored.life == 8 && restored.rank == 0);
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
                assert(restored.stage == stage && restored.section == 10000 + 100 * (stage + 1) + i && restored.life == 5);
            }
        }
    }
    SDL_Quit();
}
