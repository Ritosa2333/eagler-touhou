// Test the real TH07 Replay callbacks. The first zero input is an intentional
// one-tick pipeline delay: the recorder samples after gameplay at priority 16.
// Device and presentation effects are stubbed; this is not a world-state oracle.
#include "AsciiManager.hpp"
#include "Controller.hpp"
#include "GameManager.hpp"
#include "Gui.hpp"
#include "../runtime/callback/replay-fixture.hpp"
#include "ReplayManager.hpp"
#include "Player.hpp"
#include "multiplayer/GameplaySession.hpp"
#include "Rng.hpp"
#include "pbg4/Lzss.hpp"
#ifdef TH_ENABLE_NETPLAY
#include <eagler/netplay/NetplayInput.hpp>
#endif
#include <algorithm>
#include <array>
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <vector>

AsciiManager::AsciiManager() {}
PauseMenu::PauseMenu() {}
RetryMenu::RetryMenu() {}
AsciiManager g_AsciiManager{};
Gui g_Gui{};
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
namespace MultiplayerGameplay
{
bool IsMultiplayer() { return false; }
u8 GetPlayerCount() { return 3; }
}
#endif

void AsciiManager::AddString(ZunVec3 *, const char *) {}
#ifdef TH_ENABLE_NETPLAY
namespace Netplay::Th07DeterminismProbe
{
void BeforeDemoReplayFrame() {}
void AfterDemoReplayFrame() {}
}
#endif

static void Reset(GameConfiguration &cfg)
{
    g_GameManager.defaultCfg = &cfg;
    cfg.slowMode = 0;
    g_GameManager.notInMenu = 1;
    g_CurFrameGameInput = g_LastFrameGameInput = 0;
    g_CurFrameRawInput = g_LastFrameRawInput = 0;
    g_Supervisor.timingBad = 0;
    g_Supervisor.timingErrorCount = 0;
    g_Supervisor.curFps = 60;
    g_NumOfFramesInputsWereHeld = g_IsEighthFrameOfHeldInput = 0;
    ReplayExtension::multiplayer = false;
#ifdef TH_ENABLE_NETPLAY
    Netplay::Input::ClearPlayerButtonOverrides();
#endif
}

static void CheckRecordedInput()
{
    GameConfiguration cfg{};
    std::array<u16, 95> buttons{};
    for (unsigned frame = 0; frame < buttons.size(); ++frame)
        buttons[frame] = u16((frame % 17 < 8 ? TH_BUTTON_SHOOT : 0) |
                            (frame % 13 < 5 ? TH_BUTTON_SKIP : TH_BUTTON_FOCUS) |
                            (frame % 11 < 5 ? TH_BUTTON_RIGHT : TH_BUTTON_LEFT));
    for (int stage = 1; stage <= 8; ++stage)
    {
        Reset(cfg);
        g_GameManager.currentStage = stage;
        std::array<ReplayDataInput, 100> stream{};
        std::array<u8, 8> fps{};
        fps.fill(60);
        ReplayManager recorder{};
        recorder.frameId = 0;
        recorder.replayInputs = stream.data();
        recorder.fpsCursor = fps.data();
        for (unsigned frame = 0; frame < buttons.size(); ++frame)
        {
            g_CurFrameRawInput = buttons[frame];
            recorder.replayEventFlags = u16(frame % 9);
            ReplayManager::OnUpdate(&recorder);
            assert(g_CurFrameGameInput == buttons[frame]);
            assert(stream[frame + 1].frameNum == buttons[frame]);
            assert(stream[frame + 1].inputKey == frame % 9);
        }
        g_ReplayManager = &recorder;
        ReplayManager::StopRecording();
        g_ReplayManager = nullptr;
        assert(recorder.replayInputsByStage[std::min(stage - 1, 6)] == recorder.replayInputs + 1);
        Reset(cfg);
        ReplayManager playback{};
        playback.frameId = 0;
        playback.replayInputs = stream.data();
        playback.fpsCursor = fps.data();
        u16 previous = 0;
        for (unsigned frame = 0; frame <= buttons.size(); ++frame)
        {
            g_CurFrameRawInput = TH_BUTTON_MENU | TH_BUTTON_SHOOT | TH_BUTTON_SKIP;
            ReplayManager::OnUpdateDemoHighPrio(&playback);
            const u16 expected = frame == 0 ? 0 : buttons[frame - 1];
            assert(g_CurFrameGameInput == expected);
            assert(bool(WAS_PRESSED_GAME(TH_BUTTON_SHOOT)) ==
                   bool((expected & TH_BUTTON_SHOOT) && !(previous & TH_BUTTON_SHOOT)));
            assert(g_CurFrameRawInput & TH_BUTTON_MENU);
            assert(g_Supervisor.curFps == 60);
            previous = expected;
        }
        const auto *cursor = playback.replayInputs;
        const int frame = playback.frameId;
        g_GameManager.notInMenu = 0;
        ReplayManager::OnUpdateDemoHighPrio(&playback);
        assert(playback.frameId == frame && playback.replayInputs == cursor);
        g_GameManager.notInMenu = 1;
        cfg.slowMode = 1;
        ReplayManager::OnUpdateDemoHighPrio(&playback);
        assert(playback.frameId == frame && playback.replayInputs == cursor);
    }
}

static std::vector<u8> ReplayBytes(int declaredExtra = 0, int compressedExtra = 0, ReplayData data = {})
{
    const size_t inputOffset = sizeof(ReplayHeader) + sizeof(ReplayData);
    const size_t fpsOffset = inputOffset + offsetof(StageReplayData, replayInputs) + 2 * sizeof(ReplayDataInput);
    std::vector<u8> plain(fpsOffset + 2 - sizeof(ReplayHeader));
    std::memcpy(plain.data(), &data, sizeof(data));
    plain[plain.size() - 2] = plain.back() = 60;
    i32 compressedSize = 0;
    u8 *compressed = Lzss::Compress(plain.data(), plain.size(), &compressedSize);
    ReplayHeader header{};
    std::memcpy(&header.magic, "T7RP", 4);
    header.version = 0x1100;
    header.key = 64;
    header.sizeWithoutHeader = plain.size() + declaredExtra;
    header.replaySize = sizeof(ReplayHeader) + header.sizeWithoutHeader;
    header.compressedSize = compressedSize + compressedExtra;
    header.stageReplayDataOffsets[0] = inputOffset;
    header.stageEndDataOffsets[0] = fpsOffset;
    std::vector<u8> bytes(sizeof(header) + compressedSize);
    std::memcpy(bytes.data(), &header, sizeof(header));
    std::memcpy(bytes.data() + sizeof(header), compressed, compressedSize);
    std::free(compressed);
    u32 checksum = 0x3f000318;
    for (size_t i = offsetof(ReplayHeader, key); i < bytes.size(); ++i) checksum += bytes[i];
    std::memcpy(bytes.data() + offsetof(ReplayHeader, checksum), &checksum, sizeof(checksum));
    u8 key = header.key;
    for (size_t i = offsetof(ReplayHeader, replaySize); i < bytes.size(); ++i, key += 7) bytes[i] += key;
    return bytes;
}

static ReplayFile *Validate(const std::vector<u8> &bytes)
{
    auto *copy = static_cast<ReplayFile *>(std::malloc(std::max<size_t>(bytes.size(), 1)));
    std::memcpy(copy, bytes.data(), bytes.size());
    return ReplayManager::ValidateReplayData(copy, bytes.size());
}

static void CheckValidation()
{
    ReplayFile *valid = Validate(ReplayBytes());
    assert(valid && valid->stageReplayData[0] && valid->stageEndData[0]);
    ReplayManager::FreeReplay(valid);
    for (size_t size = 0; size < sizeof(ReplayHeader); ++size)
        assert(Validate(std::vector<u8>(size)) == nullptr);
    assert(Validate(ReplayBytes(1)) == nullptr);
    assert(Validate(ReplayBytes(-1)) == nullptr);
    assert(Validate(ReplayBytes(0, 1)) == nullptr);

    char versions[] = "0100a 4321 5678\n0100b 1234 6789\n";
    g_Supervisor.version = versions;
    g_Supervisor.versionTableSize = sizeof(versions) - 1;
    ReplayData metadata{};
    std::memcpy(metadata.replayStr, "0100", 4);
    metadata.versionChar2 = 'b';
    metadata.exeSize = 1234;
    metadata.exeChecksum = 6789;
    valid = Validate(ReplayBytes(0, 0, metadata));
    assert(valid);
    ReplayManager::FreeReplay(valid);
    for (auto field : {&ReplayData::exeSize, &ReplayData::exeChecksum})
    {
        auto other = metadata;
        ++(other.*field);
        assert(!Validate(ReplayBytes(0, 0, other)));
    }
    metadata.versionChar2 = 'c';
    assert(!Validate(ReplayBytes(0, 0, metadata)));
    metadata.versionChar2 = 'b';
    metadata.cfg.slowMode = 1;
    assert(!Validate(ReplayBytes(0, 0, metadata)));
    g_Supervisor.version = nullptr;
    g_Supervisor.versionTableSize = 0;
}

#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
static void CheckMultiplayerInput()
{
    GameConfiguration cfg{};
    Reset(cfg);
    ReplayExtension::multiplayer = true;
    ReplayExtension::players[0].buttons = TH_BUTTON_SHOOT;
    ReplayExtension::players[1].buttons = TH_BUTTON_LEFT;
    ReplayExtension::players[2].buttons = TH_BUTTON_SKIP;
    std::array<ReplayDataInput, 2> stream{};
    std::array<u8, 4> fps{60,60,60,60};
    ReplayManager playback{};
    playback.frameId = 0;
    playback.replayInputs = stream.data();
    playback.fpsCursor = fps.data();
    ReplayManager::OnUpdateDemoHighPrio(&playback);
    for (int player = 0; player < 3; ++player)
        assert(g_CurFrameGameInputs[player] == ReplayExtension::players[player].buttons);
    assert(WAS_PRESSED_GAME(TH_BUTTON_SHOOT));
    ReplayManager::OnUpdateDemoHighPrio(&playback);
    assert(!WAS_PRESSED_GAME(TH_BUTTON_SHOOT));
}
#endif

static int borders;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
Player g_Players[TH07_MULTI_MAX_PLAYERS]{};
#else
Player g_Player{};
#endif
void Player::ActivateBorder() { ++borders; }

#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
static u8 replayCharacter, replayShot;
void MultiplayerGameplay::ResetToSinglePlayer(u8 character, u8 shot)
{
    replayCharacter = character;
    replayShot = shot;
}
bool ReplayExtension::MultiplayerPlaybackActive() { return multiplayer; }
i32 GetActivePlayerCount() { return 1; }
#endif

static void CheckStageRestore()
{
    g_GameManager.isInPauseMenu = 1;
    for (int i = 0; i < 3; ++i) GameManager::OnDraw(&g_GameManager);
    assert(g_GameManager.isInPauseMenu == 1);
    g_GameManager.isInPauseMenu = 0;
    static ZunGlobals globals{};
    static GameConfiguration config{};
    static StageReplayData previous{}, stage{}, end{};
    Reset(config);
    g_GameManager.globals = &globals;
    globals.cherryStart = 1100;
    g_GameManager.currentStage = STAGE2;
    ReplayFile file{};
    file.data.shotType = 5;
    file.data.difficulty = 2;
    file.data.cfg.bombCount = 4;
    file.data.cfg.slowMode = 0;
    previous.score = 8123;
    file.stageReplayData[0] = &previous;
    file.stageEndData[1] = &end;
    stage.stageRngSeed = 1501;
    stage.rank = 7;
    stage.livesRemaining = 3;
    stage.bombsRemaining = 2;
    stage.currentPower = 86;
    stage.cherry = 12345;
    stage.cherryMax = 20000;
    stage.grazeInTotal = 987;
    stage.pointItemsCollectedForExtend = 125;
    stage.spellCardsCaptured = 3;
    stage.nextNeededPointItemsForExtend = 400;
    ReplayManager playback{};
    playback.data = &file;
    assert(ReplayManager::AddedCallbackDemo(&playback) == ZUN_ERROR);
    file.stageReplayData[1] = &stage;
    for (int cherry : {49999, 50000, 50081})
    {
        stage.cherryPlus = cherry;
        borders = 0;
        config.bombCount = 0;
        config.slowMode = 1;
        globals.livesRemaining = globals.currentPower = 0;
        g_Rng.SetSeed(43);
        playback.frameId = 123;
        assert(ReplayManager::AddedCallbackDemo(&playback) == ZUN_SUCCESS);
        assert(playback.frameId == 0 && playback.replayInputs == stage.replayInputs);
        assert(playback.stageReplayData == &end && playback.fpsCursor == reinterpret_cast<u8 *>(&end.score));
        assert(g_GameManager.character == 2 && g_GameManager.shotType == 1 && g_GameManager.difficulty == 2);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        assert(replayCharacter == 2 && replayShot == 1);
#endif
        assert(g_Rng.seed == 1501 && g_GameManager.rank.rank == 7);
        assert(globals.livesRemaining == 3 && globals.bombsRemaining == 2 && globals.currentPower == 86);
        assert(config.bombCount == 4 && config.slowMode == 0);
        assert(globals.grazeInTotal == 987 && globals.pointItemsCollectedForExtend == 125);
        assert(globals.spellCardsCaptured == 3 && globals.nextNeededPointItemsForExtend == 400);
        assert(globals.score == 8123 && globals.guiScore == 8123);
        assert(g_GameManager.cherry == 13445 && g_GameManager.cherryMax == 21100);
        assert(g_GameManager.cherryPlus == 1100 + std::min(cherry, 50000));
        assert(borders == (cherry >= 50000));
    }
}

int main(int argc, char **argv)
{
    CheckStageRestore();
    CheckRecordedInput();
    CheckValidation();
    for (int i = 1; i < argc; ++i)
    {
        std::ifstream file(argv[i], std::ios::binary);
        assert(file);
        const std::vector<u8> bytes((std::istreambuf_iterator<char>(file)), {});
        ReplayFile *parsed = Validate(bytes);
        assert(parsed);
        ReplayManager::FreeReplay(parsed);
        std::printf("TH07 Replay file validation: PASS %s\n", argv[i]);
    }
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    CheckMultiplayerInput();
#endif
    std::puts("TH07 Replay input: PASS (stage 1-6/Extra/Phantasm, pipeline delay, Z/Ctrl edges, FPS, live-input isolation)");
}
