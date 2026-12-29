#include "AsciiManager.cpp"

bool DebugLocalizedFormatSelfTest()
{
    if (!Localization::Active())
        return false;
    AsciiManager manager;
    manager.numStrings = 0;
    manager.scale = {1.0f, 1.0f};
    manager.color = COLOR_WHITE;
    manager.isGui = 0;
    manager.isSelected = false;
    g_LastScoreLengthTen = false;

    ZunVec3 pos{};
    pos.x = 100.0f;
    pos.y = 40.0f;

    manager.AddFormatText(&pos, "%.9d", 1000000000);
    if (manager.numStrings != 1 || std::strcmp(manager.strings[0].text, "1000000000") != 0 ||
        manager.strings[0].scale.x != 0.9f)
        return false;
    manager.AddFormatText(&pos, "%.9d", 123);
    if (manager.numStrings != 2 || std::strcmp(manager.strings[1].text, "0000000123") != 0 ||
        manager.strings[1].scale.x != 0.9f)
        return false;
    manager.AddFormatText(&pos, "%.9d", 123);
    if (manager.numStrings != 3 || std::strcmp(manager.strings[2].text, "000000123") != 0 ||
        manager.strings[2].scale.x != 1.0f)
        return false;

    const int resultStart = manager.numStrings;
    manager.AddFormatText(&pos, "%8s %9d(%d)", "ReimuA", 123, 4);
    if (manager.numStrings != resultStart + 3 ||
        std::strcmp(manager.strings[resultStart].text, "ReimuA") != 0 ||
        std::strcmp(manager.strings[resultStart + 1].text, "       123") != 0 ||
        std::strcmp(manager.strings[resultStart + 2].text, "(4)") != 0 ||
        manager.strings[resultStart].position.x != 100.0f ||
        manager.strings[resultStart + 1].position.x != 226.0f ||
        manager.strings[resultStart + 1].scale.x != 0.9f ||
        manager.strings[resultStart + 2].position.x != 352.0f)
        return false;

    const int clearStart = manager.numStrings;
    manager.AddFormatText(&pos, "%8s %9d(C)", "ReimuA", 456);
    if (manager.numStrings != clearStart + 3 ||
        std::strcmp(manager.strings[clearStart + 2].text, "(C)") != 0)
        return false;

    const int rankStart = manager.numStrings;
    manager.AddFormatText(&pos, "     Easy");
    if (manager.numStrings != rankStart + 1 ||
        manager.strings[rankStart].position.x !=
            398.0f - std::strlen(manager.strings[rankStart].text) * AsciiCharWidth(&manager))
        return false;

    const int centeredStart = manager.numStrings;
    manager.AddFormatText(&pos, "STAGE %d", 2);
    if (manager.numStrings != centeredStart + 1 ||
        manager.strings[centeredStart].position.x !=
            224.0f - std::strlen(manager.strings[centeredStart].text) * AsciiCharWidth(&manager) * 0.5f)
        return false;

    const int fullPowerStart = manager.numStrings;
    manager.AddFormatText(&pos, "Full Power Mode!!");
    const float expectedFullPowerX = 100.0f + std::strlen("Full Power Mode!!") * 7.0f -
                                     std::strlen(manager.strings[fullPowerStart].text) * 7.0f;
    if (manager.numStrings != fullPowerStart + 1 ||
        manager.strings[fullPowerStart].position.x != expectedFullPowerX)
        return false;

    const int bonusStart = manager.numStrings;
    manager.AddFormatText(&pos, "BONUS %8d", 123);
    const float bonusSourceWidth = std::strlen("BONUS 12345678") * 14.0f;
    const float bonusCenter = 100.0f + bonusSourceWidth * 0.5f +
                              (224.0f - bonusSourceWidth * 0.5f - 104.0f);
    if (manager.numStrings != bonusStart + 1 || std::strstr(manager.strings[bonusStart].text, "123") == nullptr ||
        manager.strings[bonusStart].position.x !=
            bonusCenter - std::strlen(manager.strings[bonusStart].text) * AsciiCharWidth(&manager) * 0.5f)
        return false;

    const int practiceStart = manager.numStrings;
    manager.AddFormatText(&pos, "STAGE %d  %.9d", 2, 123);
    if (manager.numStrings != practiceStart + 1 ||
        std::strstr(manager.strings[practiceStart].text, "123") == nullptr)
        return false;

    const int replayStart = manager.numStrings;
    manager.AddFormatText(&pos, "%s %9d", "Stage1", 123);
    const char *translatedStage = Localization::AsciiString("Stage1");
    if (translatedStage != nullptr && !IsSingleByteSpriteTranslation(translatedStage))
        translatedStage = "Stage1";
    if (manager.numStrings != replayStart + 1 ||
        std::strstr(manager.strings[replayStart].text, translatedStage != nullptr ? translatedStage : "Stage1") == nullptr ||
        std::strstr(manager.strings[replayStart].text, "123") == nullptr)
        return false;

    // Replay list rows contain several conversions in one format string. A
    // formatter must continue after every conversion instead of silently
    // truncating the row after the leading "No.xx" field.
    const int replayRowStart = manager.numStrings;
    manager.AddFormatText(&pos, "No.%.2d %8s  %8s %7s  %7s", 1, "TEST", "08/31/26", "MarisaA", "Normal");
    if (manager.numStrings != replayRowStart + 1 ||
        std::strstr(manager.strings[replayRowStart].text, "No.01") == nullptr ||
        std::strstr(manager.strings[replayRowStart].text, "TEST") == nullptr ||
        std::strstr(manager.strings[replayRowStart].text, "MarisaA") == nullptr ||
        std::strstr(manager.strings[replayRowStart].text, "Normal") == nullptr)
        return false;

    // Result/Replay stats append a literal percent sign after a formatted
    // float ("%3.2f%%"). Keep exercising the literal suffix explicitly.
    const int percentStart = manager.numStrings;
    manager.AddFormatText(&pos, "    %3.2f%%", 12.5);
    if (manager.numStrings != percentStart + 1 ||
        std::strcmp(manager.strings[percentStart].text, "    12.50%") != 0)
        return false;

    const int unknownStart = manager.numStrings;
    manager.AddFormatText(&pos, "Unknown %d", 42);
    if (manager.numStrings != unknownStart + 1 ||
        std::strcmp(manager.strings[unknownStart].text, "Unknown 42") != 0 ||
        manager.strings[unknownStart].position.x != pos.x)
        return false;
    return true;
}
