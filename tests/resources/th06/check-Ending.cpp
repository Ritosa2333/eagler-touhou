#include "Ending.cpp"

bool DebugTranslatedLineSelfTest()
{
    char translated[] = "A translated TH06 ending line that is deliberately longer than the vanilla thirty-two byte split.\0\n@w";
    char *lineEnd = nullptr;
    const char *line = FindTranslatedEndingLine(translated, lineEnd);
    if (line != translated || lineEnd == nullptr || *lineEnd != '\0' || lineEnd - line <= 32)
        return false;

    char originalStyle[] = "Original CP932-style line without an inserted terminator\n@w";
    lineEnd = nullptr;
    if (FindTranslatedEndingLine(originalStyle, lineEnd) != nullptr || lineEnd != nullptr)
        return false;
    return true;
}
