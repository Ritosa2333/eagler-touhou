#include "PracticeRuntime.cpp"

namespace PracticeRuntime
{
void DebugAcceptPracticeMenu()
{
    if (!g_MenuOpen)
        return;
    CurrentSection();
    StoreWorkingMenuConfig();
    CommitMenuConfigToRuntime();
#if defined(THPRAC_PORTABLE_ENABLED)
    if (!PublishPortableSession())
        g_Config.active = false;
#endif
    g_MenuOpen = false;
    g_MenuResult = MenuResult::Accepted;
}

bool DebugReplayMetadataRoundTrip(const char *replayPath)
{
#if !defined(__EMSCRIPTEN__)
    if (!replayPath || !*replayPath)
        return false;
    // Prefer a caller-provided real replay when present. This lets the same
    // self-test prove that appending PRAC metadata still passes TH07's real
    // replay checksum/deobfuscation validator, while retaining the tiny T7RP
    // fallback for normal automated runs that do not ship copyrighted replay
    // fixtures.
    std::vector<u8> seed;
    const bool realReplaySeed = ReadWholeFile(replayPath, seed) && seed.size() >= 16 &&
                                std::memcmp(seed.data(), "T7RP", 4) == 0 &&
                                (static_cast<u16>(seed[4]) | (static_cast<u16>(seed[5]) << 8)) == 0x1100;
    if (!realReplaySeed)
    {
        seed.assign(16, 0);
        std::memcpy(seed.data(), "T7RP", 4);
        if (!WriteWholeFile(replayPath, seed))
            return false;
    }

    struct Cleanup
    {
        const char *path;
        ~Cleanup() { std::remove(path); }
    } cleanup {replayPath};

    Config expected;
    expected.active = true;
    expected.mode = 1;
    expected.stage = 5;
    // warp is a persistent menu-only selector and is not serialized by
    // upstream THPracParam::GetJson().
    expected.warp = 0;
    // Use a catalog-backed section so the portable adapter validates the same
    // payload that replay playback will consume.
    expected.section = 6;
    expected.phase = 2;
    expected.frame = 23456;
    expected.dialogue = true;
    expected.score = 87654320;
    expected.life = 4;
    expected.bomb = 2;
    expected.power = 112;
    expected.graze = 2300;
    expected.point = 0;
    expected.pointTotal = 460;
    expected.pointStage = 47;
    expected.cherry = 12000;
    expected.cherryMax = 321000;
    expected.cherryPlus = 8000;
    expected.spellBonus = 6;
    expected.rank = 28;
    expected.rankLock = true;
    SetConfig(expected);
    if (!SaveReplayMetadata(replayPath))
        return false;

    if (realReplaySeed)
    {
        ReplayFile *rawReplay = reinterpret_cast<ReplayFile *>(FileSystem::OpenFile(replayPath, 1));
        const i32 replaySize = static_cast<i32>(g_LastFileSize);
        ReplayFile *validatedReplay = ReplayManager::ValidateReplayData(rawReplay, replaySize);
        if (!validatedReplay)
            return false;
        ReplayManager::FreeReplay(validatedReplay);
    }

    // THGuiRep ownership contract: State(2) may inspect the selected replay,
    // but must not mutate live thPracParam or claim playback ownership. Only
    // State(3) copies the candidate into the live runtime.
    Config sentinel;
    sentinel.active = true;
    sentinel.stage = 1;
    sentinel.section = 999;
    SetConfig(sentinel);
    g_ReplayPlaybackActive = false;
    if (!ReplayMenuCheck(replayPath))
        return false;
    if (g_ReplayPlaybackActive || g_Config.stage != sentinel.stage || g_Config.section != sentinel.section)
        return false;
    ReplayMenuActivate();
    if (!g_ReplayPlaybackActive)
        return false;
    const Config &menuActivated = GetConfig();
    if (!menuActivated.active || menuActivated.stage != expected.stage || menuActivated.section != expected.section ||
        menuActivated.phase != expected.phase || menuActivated.frame != expected.frame ||
        menuActivated.dialogue != expected.dialogue || menuActivated.rank != expected.rank ||
        menuActivated.rankLock != expected.rankLock)
        return false;

    ReplayMenuReset();
    Config stale;
    stale.active = true;
    stale.stage = 1;
    stale.section = 999;
    SetConfig(stale);
    if (!LoadReplayMetadata(replayPath))
        return false;
    const Config &actual = GetConfig();
    const bool replayRoundTripStable = actual.active == expected.active && actual.mode == expected.mode && actual.stage == expected.stage &&
        actual.warp == expected.warp && actual.section == expected.section && actual.phase == expected.phase &&
        actual.frame == expected.frame && actual.dialogue == expected.dialogue && actual.score == expected.score &&
        actual.life == expected.life && actual.bomb == expected.bomb && actual.power == expected.power &&
        actual.graze == expected.graze && actual.point == expected.point && actual.pointTotal == expected.pointTotal &&
        actual.pointStage == expected.pointStage && actual.cherry == expected.cherry &&
        actual.cherryMax == expected.cherryMax && actual.cherryPlus == expected.cherryPlus &&
        actual.spellBonus == expected.spellBonus && actual.rank == expected.rank &&
        actual.rankLock == expected.rankLock;
    if (!replayRoundTripStable)
        return false;

    // Regression for the reported cross-run degeneration: run the exact same
    // persistent THGuiPrac selection through three fresh Practice lifetimes.
    // State(1) must reset only live ownership, State(3) must republish the full
    // parameter block, and leaving the run must clear live C++/adapter state
    // without erasing the widget values used by the next round.
    const i32 savedPractice = g_GameManager.practice;
    const i32 savedReplay = g_GameManager.replay;
    Config repeatedMenu;
    repeatedMenu.mode = 1;
    repeatedMenu.stage = 0;
    repeatedMenu.warp = 5; // Spell
    repeatedMenu.section = 4;
    repeatedMenu.life = 5;
    repeatedMenu.bomb = 4;
    repeatedMenu.power = 96;
    repeatedMenu.rank = 18;
    g_MenuConfig = repeatedMenu;
    g_ReplayPlaybackActive = false;
    g_GameManager.replay = 0;
    g_GameManager.practice = 1;
    bool repeatedPracticeStable = true;
    for (i32 round = 0; round < 3 && repeatedPracticeStable; round++)
    {
        OpenPracticeMenu(1, 0);
        repeatedPracticeStable = !g_Config.active && g_Config.mode == repeatedMenu.mode &&
            g_Config.stage == repeatedMenu.stage && g_Config.warp == repeatedMenu.warp &&
            g_Config.power == repeatedMenu.power;
        if (!repeatedPracticeStable)
            break;

        DebugAcceptPracticeMenu();
        repeatedPracticeStable = g_Config.active && g_Config.mode == 1 && g_Config.stage == 0 &&
            g_Config.section == 4 && g_Config.life == 5 && g_Config.bomb == 4 && g_Config.power == 96;
        if (!repeatedPracticeStable)
            break;

        RefreshFromHost();
        repeatedPracticeStable = g_Config.active && g_Config.section == 4 && g_Config.power == 96;
        if (!repeatedPracticeStable)
            break;

        g_GameManager.practice = 0;
        RefreshFromHost();
        repeatedPracticeStable = !g_Config.active && g_MenuConfig.section == 4 && g_MenuConfig.power == 96;
        g_GameManager.practice = 1;
    }
    g_GameManager.practice = savedPractice;
    g_GameManager.replay = savedReplay;
    return repeatedPracticeStable;
#else
    (void)replayPath;
    return false;
#endif
}
} // namespace PracticeRuntime
