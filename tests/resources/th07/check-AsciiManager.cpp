#include "AsciiManager.cpp"

bool DebugLocalizedFormatSelfTest()
{
    if (!Localization::Active())
        return false;
    AsciiManager manager;
    manager.fontSpacing = 14;
    manager.scale.x = 1.0f;
    manager.scale.y = 1.0f;
    ZunVec3 sourcePos{};
    sourcePos.x = 100.0f;
    sourcePos.y = 40.0f;
    ZunVec3 outputPos{};
    char output[508];

    Localization::AsciiEntryView fullPower{};
    if (!Localization::LookupAscii("Full Power Mode!", fullPower))
        return false;
    const char *expectedFullPower =
        fullPower.hasTranslation && IsSingleByteSpriteTranslation(fullPower.text)
            ? fullPower.text
            : "Full Power Mode!";

    if (!DebugFormatLocalizedAscii(&manager, sourcePos, outputPos, output, sizeof(output),
                                   "Full Power Mode!") ||
        std::strcmp(output, expectedFullPower) != 0)
        return false;
    const float expectedFullPowerX =
        sourcePos.x + std::strlen("Full Power Mode!") * 14.0f * 0.5f + 8.5f -
        std::strlen(expectedFullPower) * 14.0f * 0.5f;
    if (outputPos.x != expectedFullPowerX || outputPos.y != sourcePos.y)
        return false;

    const char *stage1Source = "Stage1  ";
    const char *expectedStage1 = Localization::AsciiString(stage1Source);
    if (!IsSingleByteSpriteTranslation(expectedStage1))
        expectedStage1 = stage1Source;
    if (!DebugFormatLocalizedAscii(&manager, sourcePos, outputPos, output, sizeof(output),
                                   "%s %8s  %6s %7s  %8s",
                                   "Stage1  ", "NAME", "DATE", "PLAYER", "RANK") ||
        std::strstr(output, expectedStage1) == nullptr ||
        outputPos.x != sourcePos.x)
        return false;

    const char *expectedMax = Localization::AsciiString("MAX");
    if (!IsSingleByteSpriteTranslation(expectedMax))
        expectedMax = "MAX";
    if (!DebugFormatLocalizedAscii(&manager, sourcePos, outputPos, output, sizeof(output), "MAX") ||
        std::strcmp(output, expectedMax) != 0 || outputPos.x != sourcePos.x)
        return false;

    if (!DebugFormatLocalizedAscii(&manager, sourcePos, outputPos, output, sizeof(output),
                                   "Unknown %d", 42) ||
        std::strcmp(output, "Unknown 42") != 0 || outputPos.x != sourcePos.x)
        return false;
    return true;
}
