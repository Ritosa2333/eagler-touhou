// Build this fixture once per game against the actual writer, reader and
// binary-format helpers. Corrupt only copies of each writer's own recording.
#include <cmath>
#include "ReplayExtension.cpp"

#ifdef TEST_TH06
namespace FileSystem
{
SDL_IOStream *OpenFileStream(const char *path, const char *mode) { return SDL_IOFromFile(path, mode); }

int WriteDataToFile(const char *path, const void *data, std::size_t size)
{
    auto *file = SDL_IOFromFile(path, "wb");
    if (!file)
        return -1;
    const auto written = SDL_WriteIO(file, data, size);
    return SDL_CloseIO(file) && written == size ? 0 : -1;
}
}
#endif

namespace ReplayExtension
{
#ifdef TEST_TH06
bool WriteWholeFile(const char *path, const std::vector<u8> &bytes)
{
    return FileSystem::WriteDataToFile(path, bytes.data(), bytes.size()) == 0;
}

void RecalculateChecksum(std::vector<u8> &bytes)
{
    WriteLe32(bytes.data() + offsetof(ReplayHeader, checksum), ReplayChecksumForRawBytes(bytes));
}
constexpr auto Magic = "T6RP";
constexpr unsigned LastCharacter = 1;
constexpr unsigned LastDifficulty = 4;
#else
constexpr auto Magic = "T7RP";
constexpr unsigned LastCharacter = 2;
constexpr unsigned LastDifficulty = 5;
#endif

bool RoundTrip(const char *path)
{
    if (!path || !*path)
        return false;

    ResetRecording();
    const bool normalSuffix = EndsWith(ResolveSavePath(path).c_str(), ".rpy");
    BeginInputFrame();
    CaptureTouchEvent(9, 0.9f, 0.1f, TOUCH_ACTION_DOWN, TOUCH_ROLE_MOVE, 0);
    RecordFrame(0, 5);
    BeginStageRecording(0);
    BeginInputFrame();
    CaptureJoystick(0.5f, -0.25f);
    CaptureDirectTouch(3.25f, -7.5f, true);
    CaptureTouchState(true, true, true);
    CaptureTouchEvent(1, 0.25f, 0.75f, TOUCH_ACTION_DOWN, TOUCH_ROLE_MOVE, 0);
    CaptureTouchEvent(1, 0.50f, 0.60f, TOUCH_ACTION_MOTION, TOUCH_ROLE_MOVE, 0);
    RecordFrame(0, 0);
    BeginInputFrame();
    CaptureTouchState(true, false, true);
    CaptureTouchEvent(1, 0.50f, 0.60f, TOUCH_ACTION_UP, TOUCH_ROLE_MOVE, 0);
    RecordFrame(0, 1);
    const std::string extendedPath = ResolveSavePath(path);
    if (!normalSuffix || !EndsWith(extendedPath.c_str(), ".rpyx"))
    {
        std::fprintf(stderr, "ReplayExtension self-test path failure: normal=%d extended=%s\n",
                     normalSuffix ? 1 : 0, extendedPath.c_str());
        return false;
    }

    std::vector<u8> base(sizeof(ReplayHeader) + 16, 0);
    std::memcpy(base.data(), Magic, 4);
    base[offsetof(ReplayHeader, key)] = 0x40;
    if (!WriteWholeFile(extendedPath.c_str(), base) ||
        !AppendRecording(extendedPath.c_str()))
    {
        std::fprintf(stderr, "ReplayExtension self-test write/append failure: path=%s\n",
                     extendedPath.c_str());
        return false;
    }

    std::vector<u8> bytes;
    const bool read = ReadWholeFile(extendedPath.c_str(), bytes);
    const bool identity = read && MatchesPath(extendedPath.c_str(), bytes.data(), bytes.size()) &&
                          !MatchesPath(path, bytes.data(), bytes.size()) && BaseFileSize(bytes.data(), bytes.size()) == base.size();
    const bool loaded = identity && LoadPlayback(bytes.data(), bytes.size());
    SetPlaybackFrame(0, 0);
    f32 x = 0.0f;
    f32 y = 0.0f;
    f32 touchX = 0.0f;
    f32 touchY = 0.0f;
    bool unlimited = false;
    bool usedThisRun = false;
    bool bombedWithTouch = false;
    bool cheatMovementUsed = false;
    std::size_t eventCount = 0;
    const TouchEvent *events = GetPlaybackTouchEvents(&eventCount);
    const bool frame0 = loaded && GetPlaybackJoystick(&x, &y) &&
                        std::abs(x - 0.5f) < 0.0001f && std::abs(y + 0.25f) < 0.0001f &&
                        GetPlaybackDirectTouch(&touchX, &touchY, &unlimited) && unlimited &&
                        std::abs(touchX - 3.25f) < 0.0001f && std::abs(touchY + 7.5f) < 0.0001f &&
                        GetPlaybackTouchState(&usedThisRun, &bombedWithTouch, &cheatMovementUsed) &&
                        usedThisRun && bombedWithTouch && cheatMovementUsed &&
                        eventCount == 2 && events != nullptr &&
                        events[0].action == TOUCH_ACTION_DOWN && events[0].role == TOUCH_ROLE_MOVE &&
                        events[1].action == TOUCH_ACTION_MOTION &&
                        std::abs(events[1].x - 0.50f) < 0.0001f && std::abs(events[1].y - 0.60f) < 0.0001f;
    SetPlaybackFrame(0, 1);
    events = GetPlaybackTouchEvents(&eventCount);
    usedThisRun = bombedWithTouch = cheatMovementUsed = false;
    const bool frame1 = eventCount == 1 && events != nullptr && events[0].action == TOUCH_ACTION_UP &&
                        GetPlaybackTouchState(&usedThisRun, &bombedWithTouch, &cheatMovementUsed) &&
                        usedThisRun && !bombedWithTouch && cheatMovementUsed;
    SetPlaybackFrame(0, 5);
    events = GetPlaybackTouchEvents(&eventCount);
    const bool oldAttemptGone = eventCount == 0 && events == nullptr &&
                                !GetPlaybackDirectTouch(&touchX, &touchY, &unlimited);

    std::size_t payloadOffset = 0;
    std::size_t payloadSize = 0;
    u32 version = 0;
    const bool abiPresent = FindTrailer(bytes.data(), bytes.size(), payloadOffset, payloadSize, &version) &&
                            version == VERSION && ReadLe32(bytes.data() + payloadOffset + 92) == DETERMINISM_ABI;
    std::vector<u8> incompatible = bytes;
    if (abiPresent)
        WriteLe32(incompatible.data() + payloadOffset + 92, DETERMINISM_ABI + 1);
    const bool incompatibleRejected = abiPresent && !LoadPlayback(incompatible.data(), incompatible.size());
    std::vector<u8> developmentVersion = bytes;
    if (abiPresent)
        WriteLe32(developmentVersion.data() + payloadOffset, VERSION - 1);
    bool developmentVersionRejected = abiPresent && !LoadPlayback(developmentVersion.data(), developmentVersion.size());
    if (abiPresent)
        WriteLe32(developmentVersion.data() + payloadOffset, VERSION + 1);
    developmentVersionRejected &= !LoadPlayback(developmentVersion.data(), developmentVersion.size());

    // Keep a local touch gesture alongside the synchronized input lanes.
    ResetRecording();
    ClearPlayback();
    BeginStageRecording(0);
    MultiplayerReplayConfig mpConfig;
    mpConfig.playerCount = 3;
    mpConfig.difficulty = 3;
    mpConfig.localPlayer = 2;
    mpConfig.showContributionStats = false;
    mpConfig.challengeMode = true;
    mpConfig.gameplayAbi = 0x10203040u; // Exercise all four bytes of the replay field.
    mpConfig.characters[0] = 0;
    mpConfig.shots[0] = 1;
    mpConfig.characters[1] = 1;
    mpConfig.shots[1] = 0;
    mpConfig.characters[2] = LastCharacter;
#ifndef TEST_TH06
    mpConfig.stage4BossChain = true;
    mpConfig.showStagePlayerNames = false;
#endif
    mpConfig.shots[2] = 1;
    BeginMultiplayerRecording(mpConfig);
    const MultiplayerPlayerResourceSnapshot stage0Resources[3] = {
        {2, 3, 64, 0}, {1, 2, 96, 11}, {0, 1, 128, 7}};
    const MultiplayerPlayerResourceSnapshot stage3Resources[3] = {
        {4, 1, 128, 3}, {2, 0, 32, 29}, {3, 2, 80, 27}};
    CaptureMultiplayerStageResources(0, stage0Resources, 3);
    CaptureMultiplayerStageResources(3, stage3Resources, 3);
    const MultiplayerContributionSnapshot stage0Contributions[3] = {
        {11, 1200}, {7, 900}, {5, 700}};
    const MultiplayerContributionSnapshot stage3Contributions[3] = {
        {41, 8200}, {29, 6100}, {33, 7300}};
    CaptureMultiplayerStageContributions(0, stage0Contributions, 3);
    CaptureMultiplayerStageContributions(3, stage3Contributions, 3);
    eagler::input::FrameInput mpInputs[3]{};
    mpInputs[0].buttons = 0x0041;
    mpInputs[1].buttons = 0x0020;
    mpInputs[1].analogMode = eagler::input::AnalogMode::Joystick;
    mpInputs[1].x = 0.375f;
    mpInputs[1].y = -0.625f;
    mpInputs[2].buttons = 0x0080;
    mpInputs[2].analogMode = eagler::input::AnalogMode::DirectTouch;
    mpInputs[2].x = 2.5f;
    mpInputs[2].y = -1.25f;
    mpInputs[2].unlimited = true;
    mpInputs[2].touchUsed = true;
    mpInputs[2].touchBomb = true;
    BeginInputFrame();
    CaptureTouchState(true, true, false);
    CaptureTouchEvent(7, 0.2f, 0.8f, TOUCH_ACTION_DOWN, TOUCH_ROLE_FOCUS, 0);
    RecordFrame(0, 0);
    RecordMultiplayerFrame(0, 0, mpInputs, 3);
    // Rollback correction targets the same stage-local frame.  Keep EAGX
    // multiplayer frames overwriteable so the authoritative second pass
    // replaces an earlier predicted lane rather than creating a duplicate.
    mpInputs[1].buttons = 0x0033;
    mpInputs[1].x = -0.375f;
    mpInputs[1].y = 0.5f;
    RecordMultiplayerFrame(0, 0, mpInputs, 3);

    std::string multiplayerRequested = SwapExtension(path, false);
    if (multiplayerRequested.size() >= 4)
        multiplayerRequested.resize(multiplayerRequested.size() - 4);
    multiplayerRequested += "-mp.rpy";
    const std::string multiplayerPath = ResolveSavePath(multiplayerRequested.c_str());
    const bool multiplayerSuffix = EndsWith(multiplayerPath.c_str(), ".rpyx");
    const bool multiplayerWritten =
        WriteWholeFile(multiplayerPath.c_str(), base) &&
        AppendRecording(multiplayerPath.c_str());
    std::vector<u8> multiplayerBytes;
    const bool multiplayerRead = multiplayerWritten &&
        ReadWholeFile(multiplayerPath.c_str(), multiplayerBytes) &&
        LoadPlayback(multiplayerBytes.data(), multiplayerBytes.size());
    MultiplayerReplayConfig loadedConfig;
    eagler::input::FrameInput loadedInputs[3]{};
    SetPlaybackFrame(0, 0);
    std::size_t multiplayerEventCount = 0;
    const TouchEvent *multiplayerEvents = GetPlaybackTouchEvents(&multiplayerEventCount);
    bool multiplayerUsedTouch = false;
    bool multiplayerBombedWithTouch = false;
    bool multiplayerCheatTouch = false;
    const bool multiplayerConfigRead = GetMultiplayerPlaybackConfig(&loadedConfig);
    MultiplayerPlayerResourceSnapshot loadedStage0Player1{};
    MultiplayerPlayerResourceSnapshot loadedStage3Player2{};
    MultiplayerPlayerResourceSnapshot missingStageResources{};
    MultiplayerContributionSnapshot loadedStage0Contribution1{};
    MultiplayerContributionSnapshot loadedStage3Contribution2{};
    MultiplayerContributionSnapshot missingStageContributions{};
    const bool multiplayerResourcesRead =
        GetMultiplayerPlaybackStageResources(0, 1, &loadedStage0Player1) &&
        GetMultiplayerPlaybackStageResources(3, 2, &loadedStage3Player2) &&
        !GetMultiplayerPlaybackStageResources(2, 1, &missingStageResources);
    const bool multiplayerContributionsRead =
        GetMultiplayerPlaybackStageContributions(0, 1, &loadedStage0Contribution1) &&
        GetMultiplayerPlaybackStageContributions(3, 2, &loadedStage3Contribution2) &&
        !GetMultiplayerPlaybackStageContributions(2, 1, &missingStageContributions);
    const bool multiplayerFrameRead = GetMultiplayerPlaybackFrame(0, 0, loadedInputs, 3);
    const bool multiplayerTouchStateRead = GetPlaybackTouchState(
        &multiplayerUsedTouch, &multiplayerBombedWithTouch, &multiplayerCheatTouch);
    const bool multiplayerRoundTrip = multiplayerRead && multiplayerSuffix && multiplayerConfigRead &&
        loadedConfig.playerCount == 3 && loadedConfig.difficulty == 3 &&
        loadedConfig.localPlayer == 2 && !loadedConfig.showContributionStats &&
#ifndef TEST_TH06
        loadedConfig.stage4BossChain && !loadedConfig.showStagePlayerNames &&
#endif
        loadedConfig.challengeMode &&
        loadedConfig.gameplayAbi == mpConfig.gameplayAbi &&
        loadedConfig.characters[0] == 0 && loadedConfig.shots[0] == 1 &&
        loadedConfig.characters[1] == 1 && loadedConfig.shots[1] == 0 &&
        loadedConfig.characters[2] == LastCharacter && loadedConfig.shots[2] == 1 &&
        multiplayerResourcesRead &&
        loadedStage0Player1.lives == 1 && loadedStage0Player1.bombs == 2 &&
        loadedStage0Player1.power == 96 && loadedStage0Player1.challengeDeaths == 11 &&
        loadedStage3Player2.lives == 3 && loadedStage3Player2.bombs == 2 &&
        loadedStage3Player2.power == 80 && loadedStage3Player2.challengeDeaths == 27 &&
        multiplayerContributionsRead &&
        loadedStage0Contribution1.enemiesDefeated == 7 &&
        loadedStage0Contribution1.damageDealt == 900 &&
        loadedStage3Contribution2.enemiesDefeated == 33 &&
        loadedStage3Contribution2.damageDealt == 7300 &&
        multiplayerFrameRead &&
        loadedInputs[0].buttons == mpInputs[0].buttons &&
        loadedInputs[1].buttons == mpInputs[1].buttons &&
        loadedInputs[1].analogMode == eagler::input::AnalogMode::Joystick &&
        std::abs(loadedInputs[1].x - mpInputs[1].x) < 0.0001f &&
        std::abs(loadedInputs[1].y - mpInputs[1].y) < 0.0001f &&
        loadedInputs[2].buttons == mpInputs[2].buttons &&
        loadedInputs[2].analogMode == eagler::input::AnalogMode::DirectTouch &&
        loadedInputs[2].unlimited && loadedInputs[2].touchUsed && loadedInputs[2].touchBomb &&
        std::abs(loadedInputs[2].x - mpInputs[2].x) < 0.0001f &&
        std::abs(loadedInputs[2].y - mpInputs[2].y) < 0.0001f &&
        multiplayerTouchStateRead &&
        multiplayerUsedTouch && multiplayerBombedWithTouch && !multiplayerCheatTouch &&
        multiplayerEventCount == 1 && multiplayerEvents != nullptr &&
        multiplayerEvents[0].fingerId == 7 && multiplayerEvents[0].role == TOUCH_ROLE_FOCUS;
    if (!multiplayerRoundTrip)
    {
        std::fprintf(stderr,
                     "ReplayExtension multiplayer detail: read=%d suffix=%d configRead=%d "
                     "config=%u/%u/%u loadouts=%u%u/%u%u/%u%u frameRead=%d "
                     "buttons=%04x/%04x/%04x analog=%u/%u/%u touchFlags=%d/%d/%d "
                     "touchStateRead=%d touchState=%d/%d/%d events=%zu event=%d/%u\n",
                     multiplayerRead ? 1 : 0, multiplayerSuffix ? 1 : 0,
                     multiplayerConfigRead ? 1 : 0,
                     loadedConfig.playerCount, loadedConfig.difficulty, loadedConfig.gameplayAbi,
                     loadedConfig.characters[0], loadedConfig.shots[0],
                     loadedConfig.characters[1], loadedConfig.shots[1],
                     loadedConfig.characters[2], loadedConfig.shots[2],
                     multiplayerFrameRead ? 1 : 0,
                     loadedInputs[0].buttons, loadedInputs[1].buttons, loadedInputs[2].buttons,
                     static_cast<unsigned>(loadedInputs[0].analogMode),
                     static_cast<unsigned>(loadedInputs[1].analogMode),
                     static_cast<unsigned>(loadedInputs[2].analogMode),
                     loadedInputs[2].unlimited ? 1 : 0, loadedInputs[2].touchUsed ? 1 : 0,
                     loadedInputs[2].touchBomb ? 1 : 0, multiplayerTouchStateRead ? 1 : 0,
                     multiplayerUsedTouch ? 1 : 0, multiplayerBombedWithTouch ? 1 : 0,
                     multiplayerCheatTouch ? 1 : 0, multiplayerEventCount,
                     multiplayerEvents ? multiplayerEvents[0].fingerId : -1,
                     multiplayerEvents ? multiplayerEvents[0].role : 0);
    }

    std::size_t multiplayerPayloadOffset = 0;
    std::size_t multiplayerPayloadSize = 0;
    u32 multiplayerVersion = 0;
    u32 multiplayerFlags = 0;
    const bool multiplayerHeader = multiplayerRead &&
        FindTrailer(multiplayerBytes.data(), multiplayerBytes.size(),
                    multiplayerPayloadOffset, multiplayerPayloadSize,
                    &multiplayerVersion, &multiplayerFlags) &&
        multiplayerVersion == VERSION &&
        (multiplayerFlags & FLAG_MULTIPLAYER_INPUT) != 0 &&
        (multiplayerFlags & FLAG_MULTIPLAYER_STAGE_RESOURCES) != 0 &&
        (multiplayerFlags & FLAG_MULTIPLAYER_STAGE_CONTRIBUTIONS) != 0 &&
        multiplayerPayloadSize >= MP_HEADER_SIZE &&
        ReadLe32(multiplayerBytes.data() + multiplayerPayloadOffset + 92) == DETERMINISM_ABI;
    std::vector<u8> invalidCharacter = multiplayerBytes;
    if (multiplayerHeader)
        WriteLe32(invalidCharacter.data() + multiplayerPayloadOffset + MP_LOADOUT_OFFSET + 2 * 4,
                  (LastCharacter + 1u) | (1u << 8));
    const bool invalidCharacterRejected = multiplayerHeader &&
        !LoadPlayback(invalidCharacter.data(), invalidCharacter.size());
    std::vector<u8> invalidDifficulty = multiplayerBytes;
    if (multiplayerHeader)
        WriteLe32(invalidDifficulty.data() + multiplayerPayloadOffset + MP_DIFFICULTY_OFFSET, LastDifficulty + 1);
    const bool invalidDifficultyRejected = multiplayerHeader &&
        !LoadPlayback(invalidDifficulty.data(), invalidDifficulty.size());
    std::vector<u8> invalidLocalPlayer = multiplayerBytes;
    if (multiplayerHeader)
        WriteLe32(invalidLocalPlayer.data() + multiplayerPayloadOffset + MP_LOCAL_PLAYER_OFFSET, 3);
    const bool invalidLocalPlayerRejected = multiplayerHeader &&
        !LoadPlayback(invalidLocalPlayer.data(), invalidLocalPlayer.size());

    // Files from the earlier v1 writer have resources but no contribution
    // tail. They remain valid and simply start the optional HUD counters at 0.
    bool preContributionV1Accepted = false;
    if (multiplayerHeader &&
        multiplayerPayloadSize >= MP_HEADER_SIZE + MP_STAGE_CONTRIBUTION_BYTES)
    {
        std::vector<u8> preContribution = multiplayerBytes;
        const std::size_t oldPayloadSize =
            multiplayerPayloadSize - MP_STAGE_CONTRIBUTION_BYTES;
        const std::size_t contributionOffset = multiplayerPayloadOffset + oldPayloadSize;
        preContribution.erase(
            preContribution.begin() + contributionOffset,
            preContribution.begin() + contributionOffset + MP_STAGE_CONTRIBUTION_BYTES);
        WriteLe32(preContribution.data() + multiplayerPayloadOffset + 4,
                  multiplayerFlags & ~FLAG_MULTIPLAYER_STAGE_CONTRIBUTIONS);
        WriteLe32(preContribution.data() + multiplayerPayloadOffset + oldPayloadSize,
                  static_cast<u32>(oldPayloadSize));
        std::memcpy(preContribution.data() + multiplayerPayloadOffset + oldPayloadSize + 4,
                    "EAGX", 4);
        RecalculateChecksum(preContribution);
        MultiplayerContributionSnapshot oldContributions{};
        preContributionV1Accepted =
            LoadPlayback(preContribution.data(), preContribution.size()) &&
            !GetMultiplayerPlaybackStageContributions(0, 1, &oldContributions);
    }

    // Backward compatibility: VERSION=1 MP Replay files created before the
    // optional stage-resource feature end immediately after the MP input
    // lanes. Strip only the new appended block and its flag, then prove the
    // old v1 payload still loads its config/input lanes while correctly
    // reporting that no per-stage resource snapshot exists.
    bool legacyMultiplayerV1Accepted = false;
    if (multiplayerHeader && multiplayerPayloadSize >=
        MP_HEADER_SIZE + MP_STAGE_RESOURCE_BYTES + MP_STAGE_CONTRIBUTION_BYTES)
    {
        std::vector<u8> legacyMultiplayer = multiplayerBytes;
        const std::size_t legacyPayloadSize = multiplayerPayloadSize -
            MP_STAGE_RESOURCE_BYTES - MP_STAGE_CONTRIBUTION_BYTES;
        const std::size_t optionalTailOffset = multiplayerPayloadOffset + legacyPayloadSize;
        legacyMultiplayer.erase(
            legacyMultiplayer.begin() + optionalTailOffset,
            legacyMultiplayer.begin() + optionalTailOffset +
                MP_STAGE_RESOURCE_BYTES + MP_STAGE_CONTRIBUTION_BYTES);
        WriteLe32(legacyMultiplayer.data() + multiplayerPayloadOffset + 4,
                  multiplayerFlags & ~(FLAG_MULTIPLAYER_STAGE_RESOURCES |
                                       FLAG_MULTIPLAYER_STAGE_CONTRIBUTIONS));
        // Older VERSION=1 writers left this reserved word zero-filled.
        // Zero therefore remains the backward-compatible P1 viewpoint.
        // Old TH06 EAGX v1 files written before the shared ABI owner used 1.
        // Keep accepting that mislabeled legacy value; only new files must carry
        // the current deterministic gameplay ABI.
        WriteLe32(legacyMultiplayer.data() + multiplayerPayloadOffset + MP_GAMEPLAY_ABI_OFFSET, 1);
        WriteLe32(legacyMultiplayer.data() + multiplayerPayloadOffset + MP_LOCAL_PLAYER_OFFSET, 0);
        WriteLe32(legacyMultiplayer.data() + multiplayerPayloadOffset + MP_SESSION_FLAGS_OFFSET, 0);
        WriteLe32(legacyMultiplayer.data() + multiplayerPayloadOffset + legacyPayloadSize,
                  static_cast<u32>(legacyPayloadSize));
        std::memcpy(legacyMultiplayer.data() + multiplayerPayloadOffset + legacyPayloadSize + 4,
                    "EAGX", 4);
        RecalculateChecksum(legacyMultiplayer);

        MultiplayerReplayConfig legacyConfig{};
        eagler::input::FrameInput legacyInputs[3]{};
        MultiplayerPlayerResourceSnapshot legacyResources{};
        MultiplayerContributionSnapshot legacyContributions{};
        legacyMultiplayerV1Accepted =
            LoadPlayback(legacyMultiplayer.data(), legacyMultiplayer.size()) &&
            GetMultiplayerPlaybackConfig(&legacyConfig) &&
            legacyConfig.playerCount == 3 && legacyConfig.localPlayer == 0 &&
#ifndef TEST_TH06
            !legacyConfig.stage4BossChain && legacyConfig.showStagePlayerNames &&
#endif
            legacyConfig.showContributionStats &&
            legacyConfig.gameplayAbi == 1 &&
            GetMultiplayerPlaybackFrame(0, 0, legacyInputs, 3) &&
            legacyInputs[1].buttons == mpInputs[1].buttons &&
            !GetMultiplayerPlaybackStageResources(0, 1, &legacyResources) &&
            !GetMultiplayerPlaybackStageContributions(0, 1, &legacyContributions);
    }

#ifndef TEST_TH06
    // New streams round-trip both gesture reset and continuation. Old readers
    // must reject their session capability flag, not map an unknown mode to
    // None; conversely, old mode-2 Replays above keep their original meaning.
    bool incrementalRoundTrip = false;
    bool unflaggedIncrementalRejected = false;
    mpInputs[2].analogMode = eagler::input::AnalogMode::DirectTouchBegin;
    RecordMultiplayerFrame(0, 0, mpInputs, 3);
    mpInputs[2].analogMode = eagler::input::AnalogMode::DirectTouchDelta;
    mpInputs[2].x = 0.0f;
    mpInputs[2].y = 0.0f;
    RecordMultiplayerFrame(0, 1, mpInputs, 3);
    std::vector<u8> incrementalBytes;
    if (WriteWholeFile(multiplayerPath.c_str(), base) && AppendRecording(multiplayerPath.c_str()) &&
        ReadWholeFile(multiplayerPath.c_str(), incrementalBytes) &&
        LoadPlayback(incrementalBytes.data(), incrementalBytes.size()))
    {
        eagler::input::FrameInput first[3]{}, second[3]{};
        std::size_t offset = 0, size = 0;
        incrementalRoundTrip = GetMultiplayerPlaybackFrame(0, 0, first, 3) &&
            GetMultiplayerPlaybackFrame(0, 1, second, 3) &&
            first[2].analogMode == eagler::input::AnalogMode::DirectTouchBegin &&
            first[2].x == 2.5f && first[2].y == -1.25f &&
            second[2].analogMode == eagler::input::AnalogMode::DirectTouchDelta &&
            second[2].x == 0.0f && second[2].y == 0.0f &&
            FindTrailer(incrementalBytes.data(), incrementalBytes.size(), offset, size);
        if (incrementalRoundTrip)
        {
            const u32 flags = ReadLe32(incrementalBytes.data() + offset + MP_SESSION_FLAGS_OFFSET);
            incrementalRoundTrip = (flags & MP_SESSION_INCREMENTAL_TOUCH) != 0;
            WriteLe32(incrementalBytes.data() + offset + MP_SESSION_FLAGS_OFFSET,
                      flags & ~MP_SESSION_INCREMENTAL_TOUCH);
            RecalculateChecksum(incrementalBytes);
            unflaggedIncrementalRejected = !LoadPlayback(incrementalBytes.data(), incrementalBytes.size());
        }
    }

    if (!incrementalRoundTrip || !unflaggedIncrementalRejected)
        return false;
#endif
    std::remove(extendedPath.c_str());
    std::remove(multiplayerPath.c_str());
    ResetRecording();
    ClearPlayback();
    const bool passed = frame0 && frame1 && oldAttemptGone && incompatibleRejected &&
                        developmentVersionRejected && multiplayerRoundTrip && multiplayerHeader &&
                        invalidCharacterRejected && invalidDifficultyRejected &&
                        invalidLocalPlayerRejected &&
                        preContributionV1Accepted &&
                        legacyMultiplayerV1Accepted;
    if (!passed)
    {
        std::fprintf(stderr,
                     "ReplayExtension self-test detail: frame0=%d frame1=%d oldAttemptGone=%d "
                     "incompatibleRejected=%d developmentVersionRejected=%d multiplayerRoundTrip=%d "
                     "multiplayerHeader=%d invalidCharacterRejected=%d invalidDifficultyRejected=%d "
                     "preContributionV1Accepted=%d legacyMultiplayerV1Accepted=%d\n",
                     frame0 ? 1 : 0, frame1 ? 1 : 0, oldAttemptGone ? 1 : 0,
                     incompatibleRejected ? 1 : 0, developmentVersionRejected ? 1 : 0,
                     multiplayerRoundTrip ? 1 : 0, multiplayerHeader ? 1 : 0,
                     invalidCharacterRejected ? 1 : 0, invalidDifficultyRejected ? 1 : 0,
                     preContributionV1Accepted ? 1 : 0,
                     legacyMultiplayerV1Accepted ? 1 : 0);
    }
    return passed;
}
} // namespace ReplayExtension

int main()
{
    if (!ReplayExtension::RoundTrip("eagx.rpy"))
        return 1;
    std::puts("EAGX round-trip, input replacement, malformed and legacy recordings: PASS");
}
