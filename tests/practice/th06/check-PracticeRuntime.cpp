#include "PracticeRuntime.cpp"

namespace PracticeRuntime
{
void DebugAcceptPracticeMenu()
{
    if (!g_MenuOpen)
        return;
    CurrentSection();
    StoreWorkingMenuConfig();
    CommitMenuConfigToRuntime(false);
    g_PreserveConfigOnFreshStart = true;
#if defined(THPRAC_PORTABLE_ENABLED)
    PublishPortableSession();
#endif
    g_MenuOpen = false;
    g_MenuVisualState = MenuVisualState::Closed;
    g_MenuPendingResult = MenuResult::Waiting;
    g_MenuResult = MenuResult::Accepted;
}

bool DebugReplayMetadataRoundTrip(const char *replayPath)
{
#if !defined(__EMSCRIPTEN__)
    if (replayPath == nullptr || *replayPath == '\0')
        return false;
    Config expected;
    expected.active = true;
    expected.mode = 1;
    expected.stage = 4;
    // Upstream THPracParam::GetJson() does not serialize the menu-only warp
    // selector; replay identity is carried by section/frame instead.
    expected.warp = 0;
    expected.section = 41;
    expected.phase = 3;
    expected.frame = 12345;
    expected.dialogue = true;
    expected.score = 76543210;
    expected.life = 5;
    expected.bomb = 3;
    expected.power = 96;
    expected.graze = 1200;
    expected.point = 340;
    expected.rank = 47;
    expected.rankLock = true;
    expected.fakeType = 2;
    SetConfig(expected);
    const std::string json = ReplayMetadataJson();
    std::vector<u8> fakeReplay(sizeof(ReplayHeader) + 32, 0);
    std::memcpy(fakeReplay.data(), "T6RP", 4);
    fakeReplay[offsetof(ReplayHeader, key)] = 0x40;
    if (!EmbedReplayMetadata(fakeReplay, json))
        return false;

    SDL_IOStream *file = FileSystem::OpenFileStream(replayPath, "wb");
    if (file == nullptr)
        return false;
    const bool wroteReplay = SDL_WriteIO(file, fakeReplay.data(), fakeReplay.size()) == fakeReplay.size();
    SDL_CloseIO(file);
    if (!wroteReplay)
    {
        std::remove(replayPath);
        return false;
    }

    Config stale;
    stale.active = true;
    stale.stage = 1;
    stale.section = 999;
    SetConfig(stale);
    const bool loaded = LoadReplayMetadata(replayPath);
    std::remove(replayPath);
    if (!loaded)
        return false;
    const Config &actual = GetConfig();
    return actual.active == expected.active && actual.mode == expected.mode && actual.stage == expected.stage &&
        actual.warp == expected.warp && actual.section == expected.section && actual.phase == expected.phase &&
        actual.frame == expected.frame && actual.dialogue == expected.dialogue && actual.score == expected.score &&
        actual.life == expected.life && actual.bomb == expected.bomb && actual.power == expected.power &&
        actual.graze == expected.graze && actual.point == expected.point && actual.rank == expected.rank &&
        actual.rankLock == expected.rankLock && actual.fakeType == expected.fakeType;
#else
    (void)replayPath;
    return false;
#endif
}

bool DebugLoadSessionFile(const char *path)
{
    if (path == nullptr || *path == '\0')
        return false;
    u8 *bytes = FileSystem::OpenPath(path, 1);
    if (bytes == nullptr)
        return false;
    const std::string json(reinterpret_cast<char *>(bytes), g_LastFileSize);
    std::free(bytes);
    return LoadConfigJson(json);
}

bool DebugRestartPreservesConfig()
{
#if !defined(__EMSCRIPTEN__)
    const Config savedConfig = g_Config;
    const Config savedMenuConfig = g_MenuConfig;
    const bool savedPreserveRestart = g_PreserveConfigOnRestart;
    const bool savedPreserveFresh = g_PreserveConfigOnFreshStart;
    const bool savedMenuOpen = g_MenuOpen;
    const u8 savedPracticeMode = g_GameManager.isInPracticeMode;
    const u32 savedReplayMode = g_GameManager.isInReplay;
    const u8 savedInGameMenu = g_GameManager.isInGameMenu;

    // TH06 leaves isInReplay set after returning from Replay until the next
    // non-replay run actually starts. The Practice stage-selection hook must
    // still open THGuiPrac on that very first post-Replay attempt.
    g_GameManager.isInPracticeMode = 1;
    g_GameManager.isInReplay = 1;
    const bool staleReplayDoesNotGatePractice = Enabled();

    // Conversely, while gameplay really is a Replay, the advanced-practice
    // metadata must not steal TH06's vanilla Replay ESC/Pause state machine.
    g_Config = {};
    g_Config.active = true;
    g_Config.mode = 1;
    g_GameManager.isInGameMenu = 1;
    const bool replayPauseOwnedByVanilla = !UpdatePauseMenu();

    Config expected;
    expected.active = true;
    expected.mode = 1;
    expected.stage = 4;
    expected.section = 41;
    expected.life = 3;
    expected.power = 104;
    expected.fakeType = 2;
    SetConfig(expected);
    g_PreserveConfigOnRestart = true;
    RefreshFromHost();
    const Config afterRestart = GetConfig();
    const bool restartPreserved = afterRestart.active && afterRestart.mode == expected.mode &&
        afterRestart.stage == expected.stage && afterRestart.section == expected.section &&
        afterRestart.life == expected.life && afterRestart.power == expected.power &&
        afterRestart.fakeType == expected.fakeType && !g_PreserveConfigOnRestart;

    SetConfig(expected);
    g_PreserveConfigOnFreshStart = true;
    RefreshFromHost();
    const Config afterFreshAccept = GetConfig();
    const bool freshAcceptPreserved = afterFreshAccept.active && afterFreshAccept.stage == expected.stage &&
        afterFreshAccept.section == expected.section && !g_PreserveConfigOnFreshStart;

    SetConfig(expected);
    RefreshFromHost();
    const bool staleRuntimeReset = !g_Config.active;

    Config rememberedMenu;
    rememberedMenu.mode = 1;
    rememberedMenu.stage = 2;
    rememberedMenu.warp = 5;
    rememberedMenu.section = 18;
    rememberedMenu.life = 6;
    g_MenuConfig = rememberedMenu;
    SetConfig(expected); // stand in for unrelated replay/current-run metadata
    OpenPracticeMenu(NORMAL, 0);
    const bool replayDidNotPolluteMenu = !g_Config.active && g_Config.stage == rememberedMenu.stage &&
        g_Config.warp == rememberedMenu.warp && g_Config.life == rememberedMenu.life;
    g_MenuOpen = false;

    // State(5) leaves dlg/fakeType untouched when the newly selected section
    // does not own those fields; State(3) starts from Reset(), so they remain 0.
    Config oldRuntime;
    oldRuntime.active = true;
    oldRuntime.mode = 1;
    oldRuntime.stage = 0;
    oldRuntime.warp = 5;
    oldRuntime.section = 4;
    oldRuntime.dialogue = true;
    oldRuntime.fakeType = 4;
    g_Config = oldRuntime;
    g_MenuConfig = rememberedMenu; // section 18 has neither dialogue nor Stage4 fakeType storage
    CommitMenuConfigToRuntime(true);
    const bool restartConditionalWrites = g_Config.dialogue && g_Config.fakeType == 4;
    g_Config = oldRuntime;
    CommitMenuConfigToRuntime(false);
    const bool freshConditionalWrites = !g_Config.dialogue && g_Config.fakeType == 0;

    // Regression for the real-world "first Practice works, second loses
    // power/section, third becomes ordinary Start" failure.  Run the same
    // persistent THGuiPrac selection through three complete fresh-accept / new
    // run-reset cycles.  Each cycle must publish the same live parameters,
    // consume the one-shot fresh-start preserve exactly once, then end the
    // live run without changing the remembered widget values.
    Config repeatedMenu;
    repeatedMenu.mode = 1;
    repeatedMenu.stage = 0;
    repeatedMenu.warp = 5; // Spell
    repeatedMenu.section = 4;
    repeatedMenu.life = 5;
    repeatedMenu.bomb = 4;
    repeatedMenu.power = 96;
    repeatedMenu.rank = 28;
    g_MenuConfig = repeatedMenu;
    bool repeatedPracticeStable = true;
    for (i32 round = 0; round < 3 && repeatedPracticeStable; round++)
    {
        OpenPracticeMenu(NORMAL, 0);
        repeatedPracticeStable = !g_Config.active && g_Config.mode == repeatedMenu.mode &&
            g_Config.stage == repeatedMenu.stage && g_Config.warp == repeatedMenu.warp &&
            g_Config.power == repeatedMenu.power;
        if (!repeatedPracticeStable)
            break;

        DebugAcceptPracticeMenu();
        repeatedPracticeStable = g_Config.active && g_Config.mode == 1 && g_Config.stage == 0 &&
            g_Config.section == 4 && g_Config.life == 5 && g_Config.bomb == 4 &&
            g_Config.power == 96 && g_PreserveConfigOnFreshStart;
        if (!repeatedPracticeStable)
            break;

        RefreshFromHost(); // GameManager fresh-start boundary consumes preserve.
        repeatedPracticeStable = g_Config.active && g_Config.section == 4 && g_Config.power == 96 &&
            !g_PreserveConfigOnFreshStart;
        if (!repeatedPracticeStable)
            break;

        RefreshFromHost(); // Ordinary later boundary ends this run's live owner.
        repeatedPracticeStable = !g_Config.active && g_MenuConfig.section == 4 &&
            g_MenuConfig.power == 96;
    }

    SetConfig(savedConfig);
    g_MenuConfig = savedMenuConfig;
    g_PreserveConfigOnRestart = savedPreserveRestart;
    g_PreserveConfigOnFreshStart = savedPreserveFresh;
    g_MenuOpen = savedMenuOpen;
    g_GameManager.isInPracticeMode = savedPracticeMode;
    g_GameManager.isInReplay = savedReplayMode;
    g_GameManager.isInGameMenu = savedInGameMenu;
    return staleReplayDoesNotGatePractice && replayPauseOwnedByVanilla && restartPreserved && freshAcceptPreserved &&
        staleRuntimeReset && replayDidNotPolluteMenu && restartConditionalWrites && freshConditionalWrites &&
        repeatedPracticeStable;
#else
    return false;
#endif
}

bool DebugSectionCatalogSelfTest()
{
#if defined(THPRAC_PORTABLE_ENABLED)
    const thprac::portable::generated::SectionLabel *matches[160] = {};

    // Chapter is encoded into g_Config.section, but the menu slider itself is
    // the authoritative value while the user is editing it.  Reproduce the
    // production edit path and ensure CurrentSection(0, false) never restores
    // the previous encoded section over a freshly edited chapter.
    g_Config = {};
    g_Config.mode = 1;
    g_Config.stage = 0;
    g_Config.warp = 1;
    g_Config.section = 10101;
    g_MenuChapter = 1;
    CurrentSection();
    if (g_MenuChapter != 1 || g_Config.section != 10101)
        return false;
    g_MenuChapter = 3;
    CurrentSection(0, false);
    if (g_MenuChapter != 3 || g_Config.section != 10103)
        return false;
    g_Config.section = 10104;
    g_MenuChapter = 2;
    CurrentSection(0, false);
    if (g_MenuChapter != 2 || g_Config.section != 10102)
        return false;

    static constexpr struct
    {
        i32 warp;
        i32 expectedCount;
        i32 firstPatch;
        i32 lastPatch;
    } extraCases[] = {
        {2, 3, 50, 52},
        {3, 18, 53, 70},
        {4, 8, 53, 67},
        {5, 13, 50, 70},
    };
    for (const auto &test : extraCases)
    {
        const i32 count = BuildSectionMatchesFor(6, test.warp, 0, NORMAL, 0, matches, 160);
        if (count != test.expectedCount || matches[0] == nullptr || matches[count - 1] == nullptr ||
            matches[0]->patchId != test.firstPatch || matches[count - 1]->patchId != test.lastPatch)
            return false;
    }

    const i32 normalCount = BuildSectionMatchesFor(1, 5, 0, NORMAL, 0, matches, 160);
    const thprac::portable::generated::SectionLabel *normalNine = nullptr;
    for (i32 index = 0; index < normalCount; ++index)
        if (matches[index]->patchId == 9)
            normalNine = matches[index];
    if (normalNine == nullptr || std::strcmp(normalNine->en, "Ice Sign \"Icicle Fall\"") != 0)
        return false;

    const i32 hardCount = BuildSectionMatchesFor(1, 5, 0, HARD, 0, matches, 160);
    const thprac::portable::generated::SectionLabel *hardNine = nullptr;
    for (i32 index = 0; index < hardCount; ++index)
        if (matches[index]->patchId == 9)
            hardNine = matches[index];
    if (hardCount != normalCount || hardNine == nullptr ||
        std::strcmp(hardNine->en, "Hail Sign \"Hailstorm\"") != 0)
        return false;

    // THGuiPrac keeps mDlg alive while its checkbox is hidden. Exercise one
    // dialogue-capable boss section followed by a normal section and ensure
    // merely changing the section cannot erase the user's checkbox state.
    g_Config = {};
    g_Config.mode = 1;
    g_Config.stage = 0;
    g_Config.warp = 3;
    g_Config.dialogue = true;
    g_MenuDifficulty = NORMAL;
    g_MenuShotType = 0;
    g_MenuSectionIndex = 0;
    const CurrentSectionInfo *dialogueSection = CurrentSection(0, false);
    if (dialogueSection == nullptr || !dialogueSection->dialogue || !g_Config.dialogue)
        return false;
    g_MenuSectionIndex = 1;
    const CurrentSectionInfo *nonDialogueSection = CurrentSection(0, false);
    if (nonDialogueSection == nullptr || nonDialogueSection->dialogue || !g_Config.dialogue)
        return false;

    // Warp changes reset phase/frame in upstream PracticeMenu.  This matters
    // because the portable runtime consumes frame directly during startup.
    g_Config.warp = 5;
    g_Config.phase = 7;
    g_Config.frame = 12345;
    ResetWarpDependentMenuState();
    if (g_Config.phase != 0 || g_Config.frame != 0 || g_MenuSectionIndex != 0 || g_MenuChapter != 1)
        return false;

    // Stage 4 shot variants use parallel section tables. Original mFakeShot
    // changes the table but deliberately preserves the current mSection index.
    g_Config.stage = 3;
    g_Config.warp = 3;
    g_Config.fakeType = 1;
    g_MenuSectionIndex = 1;
    if (CurrentSection(0, false) == nullptr || g_MenuSectionIndex != 1)
        return false;
    g_Config.fakeType = 2;
    if (CurrentSection(0, false) == nullptr || g_MenuSectionIndex != 1)
        return false;

    // Deterministically exercise the actual production ImGui menu instead of
    // depending on the vanilla title/practice state machine reaching it in a
    // bounded offscreen run. Only the outer vanilla menu wait is bypassed;
    // OpenPracticeMenu(), DrawPracticeMenu(), CurrentSection() and GuiCombo()
    // are the same code used by a player.
    g_Config = {};
    OpenPracticeMenu(NORMAL, 0);
    g_Config.mode = 1;
    g_Config.stage = 6;
    g_Config.warp = 5;
    g_Config.section = 70;
    if (!ThpracImGui::Initialize())
        return false;
    bool rendered = false;
    for (i32 frame = 0; frame < 10; ++frame)
    {
        ThpracImGui::BeginFrame(1.0f / 60.0f);
        DrawPracticeMenu();
        ThpracImGui::EndFrame();
        const ImDrawData *drawData = ThpracImGui::GetDrawData();
        rendered = rendered || (drawData != nullptr && drawData->CmdListsCount > 0 &&
                                drawData->TotalVtxCount > 0 && drawData->TotalIdxCount > 0);
    }
    const bool selectedExtraSpell = g_Config.section >= 50 && g_Config.section <= 70;
    ThpracImGui::Shutdown();
    g_MenuOpen = false;
    if (!rendered || !selectedExtraSpell)
        return false;

#ifdef TH_ENABLE_THPRAC
    // GuiButton in upstream accepts Z/Return separately from ImGui's own
    // NavActivate path.  Exercise that exact portable helper with a focused
    // button so the Practice-menu ownership fix cannot silently break Pause.
    if (!ThpracImGui::Initialize())
        return false;
    ThpracImGui::SetGameInput(0, true);
    ThpracImGui::BeginFrame(1.0f / 60.0f);
    ImGui::Begin("PauseConfirmSelfTest");
    GuiPauseButton("Resume", ImVec2(130.0f, 25.0f));
    ImGui::SetItemFocusAlt("###Resume", true);
    ImGui::End();
    ThpracImGui::EndFrame();

    ThpracImGui::SetGameInput(TH_BUTTON_SELECTMENU, true);
    ThpracImGui::BeginFrame(1.0f / 60.0f);
    ImGui::Begin("PauseConfirmSelfTest");
    const bool pauseConfirm = GuiPauseButton("Resume", ImVec2(130.0f, 25.0f));
    ImGui::End();
    ThpracImGui::EndFrame();
    ThpracImGui::SetGameInput(0, true);
    ThpracImGui::Shutdown();
    if (!pauseConfirm)
        return false;
#endif

    // Mode=Original must not replace TH06's vanilla Pause state machine, but
    // upstream thprac still handles R (and Ctrl+Shift+Down) as an immediate
    // current-stage restart. Exercise UpdatePauseMenu() directly so this
    // contract has deterministic runtime coverage independent of window focus.
    const Config savedConfig = g_Config;
    const u8 savedInGameMenu = g_GameManager.isInGameMenu;
    const u32 savedInReplay = g_GameManager.isInReplay;
    const auto savedSupervisorState = g_Supervisor.curState;
    const u16 savedCurrentInput = g_CurFrameInput;
    const u16 savedLastInput = g_LastFrameInput;

    g_Config = {};
    g_Config.active = true;
    g_Config.mode = 0;
    g_GameManager.isInGameMenu = 1;
    g_GameManager.isInReplay = 0;
    g_CurFrameInput = 0;
    g_LastFrameInput = 0;
    const bool vanillaPauseOwned = !UpdatePauseMenu() && g_Config.active && g_GameManager.isInGameMenu != 0;

    g_CurFrameInput = TH_BUTTON_R;
    const bool quickRestartHandled = UpdatePauseMenu() && !g_Config.active && g_GameManager.isInGameMenu == 0 &&
        g_Supervisor.curState == SUPERVISOR_STATE_GAMEMANAGER_RESTART;

    g_Config = savedConfig;
    g_GameManager.isInGameMenu = savedInGameMenu;
    g_GameManager.isInReplay = savedInReplay;
    g_Supervisor.curState = savedSupervisorState;
    g_CurFrameInput = savedCurrentInput;
    g_LastFrameInput = savedLastInput;
    if (!vanillaPauseOwned || !quickRestartHandled)
        return false;
#endif
    return true;
}
} // namespace PracticeRuntime
