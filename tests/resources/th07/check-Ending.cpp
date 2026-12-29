#include "Ending.cpp"

bool DebugTranslatedLineSelfTest()
{
    char translated[] = "A translated ending line that is deliberately much longer than sixty-eight bytes to prove direct-pointer handling.\0\n@w";
    char *lineEnd = nullptr;
    const char *line = FindTranslatedEndingLine(translated, lineEnd);
    if (line != translated || lineEnd == nullptr || *lineEnd != '\0' ||
        lineEnd - line <= 68)
        return false;

    char originalStyle[] = "Original line without an inserted terminator\n@w";
    lineEnd = nullptr;
    if (FindTranslatedEndingLine(originalStyle, lineEnd) != nullptr || lineEnd != nullptr)
        return false;
    return true;
}
