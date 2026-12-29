#include "TextHelper.cpp"

bool DebugLocalizedFontMetricsSelfTest()
{
    FILE *auditFile = std::fopen("thcrap-font-selftest.txt", "wb");
    auto audit = [auditFile](const char *message) {
        if (auditFile != nullptr)
        {
            std::fputs(message, auditFile);
            std::fflush(auditFile);
        }
    };
    if (!Localization::Active())
    {
        SDL_Log("th06 thcrap font metrics self-test: localization inactive");
        std::fprintf(stderr, "th06 thcrap font metrics self-test: localization inactive\n");
        audit("th06 thcrap font metrics self-test: localization inactive\n");
        if (auditFile != nullptr)
            std::fclose(auditFile);
        return false;
    }
    if (TextHelper::CreateTextBuffer() != ZUN_SUCCESS || g_Font == nullptr)
    {
        std::fprintf(stderr, "th06 thcrap font metrics self-test: CreateTextBuffer failed\n");
        audit("th06 thcrap font metrics self-test: CreateTextBuffer failed\n");
        if (auditFile != nullptr)
            std::fclose(auditFile);
        return false;
    }

    static constexpr const char *sample = "Agypqj";
    bool passed = true;
    for (const i32 logicalHeight : {15, 16})
    {
        SetLocalizedFontSize(logicalHeight);
        const i32 targetCellHeight = logicalHeight * 2;
        const i32 cellHeight = TTF_GetFontHeight(g_Font);
        const i32 ascent = TTF_GetFontAscent(g_Font);
        const i32 descent = TTF_GetFontDescent(g_Font);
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

        const bool fitsCell = cellHeight > 0 && cellHeight <= targetCellHeight;
        const bool descenderVisible = bottomInkRow >= 0 && bottomInkRow < 32;
        SDL_Log("th06 thcrap SDL_ttf font metrics: logical=%d targetCell=%d point=%.3f "
                "cell=%d ascent=%d descent=%d surface=%dx%d bottomInk=%d %s",
                logicalHeight, targetCellHeight, TTF_GetFontSize(g_Font), cellHeight,
                ascent, descent, surface->w, surface->h, bottomInkRow,
                (fitsCell && descenderVisible) ? "PASS" : "FAIL");
        std::fprintf(stderr,
                     "th06 thcrap SDL_ttf font metrics: logical=%d targetCell=%d point=%.3f "
                     "cell=%d ascent=%d descent=%d surface=%dx%d bottomInk=%d %s\n",
                     logicalHeight, targetCellHeight, TTF_GetFontSize(g_Font), cellHeight,
                     ascent, descent, surface->w, surface->h, bottomInkRow,
                     (fitsCell && descenderVisible) ? "PASS" : "FAIL");
        if (auditFile != nullptr)
        {
            std::fprintf(auditFile,
                         "logical=%d targetCell=%d point=%.3f cell=%d ascent=%d descent=%d "
                         "surface=%dx%d bottomInk=%d %s\n",
                         logicalHeight, targetCellHeight, TTF_GetFontSize(g_Font), cellHeight,
                         ascent, descent, surface->w, surface->h, bottomInkRow,
                         (fitsCell && descenderVisible) ? "PASS" : "FAIL");
            std::fflush(auditFile);
        }
        passed = passed && fitsCell && descenderVisible;
        SDL_DestroySurface(surface);
    }

    TextHelper::ReleaseTextBuffer();
    if (auditFile != nullptr)
        std::fclose(auditFile);
    return passed;
}
