#include "TextHelper.cpp"

bool DebugLocalizedFontMetricsSelfTest()
{
    FILE *auditFile = std::fopen("thcrap-font-selftest.txt", "wb");
    auto finish = [auditFile](bool result) {
        if (auditFile != nullptr)
            std::fclose(auditFile);
        return result;
    };

    if (!Localization::Active())
    {
        if (auditFile != nullptr)
            std::fputs("th07 thcrap font metrics self-test: localization inactive\n", auditFile);
        return finish(false);
    }
    if (TextHelper::CreateTextBuffer() != ZUN_SUCCESS || g_Font == nullptr)
    {
        if (auditFile != nullptr)
            std::fputs("th07 thcrap font metrics self-test: CreateTextBuffer failed\n", auditFile);
        return finish(false);
    }

    static constexpr const char *sample = "gypqj";
    bool passed = true;
    for (const i32 logicalHeight : {15, 16})
    {
        const i32 targetCellHeight = logicalHeight * 2 - 2;
        const i32 sourceHeight = logicalHeight * 2;
        SetTextFontSize(targetCellHeight);

        const i32 cellHeight = TTF_GetFontHeight(g_Font);
        const i32 ascent = TTF_GetFontAscent(g_Font);
        const i32 descent = TTF_GetFontDescent(g_Font);
        const i32 fallbackCell = g_OriginalFallbackFont != nullptr
                                     ? TTF_GetFontHeight(g_OriginalFallbackFont)
                                     : 0;
        SDL_Color white{255, 255, 255, 255};
        SDL_Surface *surface = TTF_RenderText_Blended(g_Font, sample, 0, white);
        if (surface == nullptr)
        {
            passed = false;
            continue;
        }

        i32 bottomInkRow = -1;
        if (SDL_LockSurface(surface))
        {
            const u8 *pixels = static_cast<const u8 *>(surface->pixels);
            for (i32 y = surface->h - 1; y >= 0 && bottomInkRow < 0; --y)
            {
                const u8 *row = pixels + y * surface->pitch;
                for (i32 x = 0; x < surface->w; ++x)
                {
                    if (row[x * 4 + 3] != 0)
                    {
                        bottomInkRow = y;
                        break;
                    }
                }
            }
            SDL_UnlockSurface(surface);
        }

        // The original function draws the main glyph at y=2 and copies only
        // 2*logicalHeight rows. Keep exactly that contract.
        const bool primaryFits = cellHeight > 0 && cellHeight <= targetCellHeight &&
                                 surface->h <= targetCellHeight;
        const bool fallbackFits = g_OriginalFallbackFont == nullptr ||
                                  (fallbackCell > 0 && fallbackCell <= targetCellHeight);
        const bool descenderVisible = bottomInkRow >= 0 && bottomInkRow + 2 < sourceHeight;
        const bool rowPassed = primaryFits && fallbackFits && descenderVisible;

        SDL_Log("th07 thcrap SDL_ttf font metrics: logical=%d targetCell=%d source=%d "
                "point=%.3f cell=%d ascent=%d descent=%d fallbackCell=%d surface=%dx%d "
                "bottomInk=%d %s",
                logicalHeight, targetCellHeight, sourceHeight, TTF_GetFontSize(g_Font),
                cellHeight, ascent, descent, fallbackCell, surface->w, surface->h,
                bottomInkRow, rowPassed ? "PASS" : "FAIL");
        if (auditFile != nullptr)
        {
            std::fprintf(auditFile,
                         "logical=%d targetCell=%d source=%d point=%.3f cell=%d ascent=%d "
                         "descent=%d fallbackCell=%d surface=%dx%d bottomInk=%d %s\n",
                         logicalHeight, targetCellHeight, sourceHeight, TTF_GetFontSize(g_Font),
                         cellHeight, ascent, descent, fallbackCell, surface->w, surface->h,
                         bottomInkRow, rowPassed ? "PASS" : "FAIL");
            std::fflush(auditFile);
        }
        passed = passed && rowPassed;
        SDL_DestroySurface(surface);
    }

    TextHelper::ReleaseTextBuffer();
    return finish(passed);
}

bool DebugLayoutSelfTest()
{
    if (TextHelper::CreateTextBuffer() != ZUN_SUCCESS || g_Font == nullptr)
        return false;
    SetTextFontSize(28);

    std::vector<i32> tabs;
    std::vector<LayoutFragment> fragments;
    if (!BuildLayoutFragments("<tl$Short$Longest candidate> tail", 1024, tabs, fragments) ||
        tabs.size() != 1 || fragments.size() != 2)
        return false;
    const i32 expectedTab = std::max(MeasureLayoutTextFull("Short"),
                                     MeasureLayoutTextFull("Longest candidate"));
    if (tabs[0] != expectedTab || fragments[0].xFull != 0 ||
        fragments[1].xFull != expectedTab)
        return false;

    const i32 persistentTab = tabs[0];
    if (!BuildLayoutFragments("<l$A> B", 1024, tabs, fragments) ||
        tabs.size() != 1 || fragments.size() != 2 ||
        fragments[0].xFull != 0 || fragments[1].xFull != persistentTab)
        return false;

    std::vector<i32> isolated;
    if (!BuildLayoutFragments("<c$ABC$>", 1024, isolated, fragments) || fragments.size() != 1)
        return false;
    const i32 abcWidth = MeasureLayoutTextFull("ABC");
    if (fragments[0].xFull != 512 - abcWidth / 2)
        return false;
    if (!BuildLayoutFragments("<r$ABC$>", 1024, isolated, fragments) ||
        fragments.size() != 1 || fragments[0].xFull != 1024 - abcWidth)
        return false;
    if (!BuildLayoutFragments("<s$Hidden>", 1024, isolated, fragments) || !fragments.empty())
        return false;

    if (BuildLayoutFragments("<ordinary text>", 1024, isolated, fragments))
        return false;
    if (MeasureLayoutTextFull("A\tB") != MeasureLayoutTextFull("AB"))
        return false;
    return true;
}
