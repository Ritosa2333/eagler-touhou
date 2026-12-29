#include "ResultScreen.hpp"

#include <cstdio>
#include <optional>
#include <SDL3/SDL_log.h>

#include "GameManager.hpp"

namespace
{
constexpr i32 fallbackSpell = 3;

struct Fixture
{
    ResultScreen *screen = new ResultScreen;
    std::optional<Catk> savedSpell;
    std::optional<u8> savedClear;

    void SelectSpellPage()
    {
        screen->lastSpellcardSelected = -1;
        for (i32 id = 0; id < SPELLCARD_COUNT; ++id)
        {
            const auto attempts = g_GameManager.catk[id].numAttemptsPerShot[SHOT_COUNT];
            if (attempts == 0)
                continue;
            screen->cursor = id / 10;
            SDL_Log("th07 dev: Result spell-history first known id=%d page=%d attempts=%u",
                    id, screen->cursor, static_cast<unsigned>(attempts));
            return;
        }

        auto &spell = g_GameManager.catk[fallbackSpell];
        savedSpell = spell;
        spell.numAttemptsPerShot[SHOT_COUNT] = 1;
        std::snprintf(spell.name, sizeof(spell.name), "Result spell audit fallback");
        screen->cursor = fallbackSpell / 10;
        SDL_Log("th07 dev: Result spell-history CATK empty; using read-only fixture id=%d",
                fallbackSpell);
    }

    void UnlockPhantasm()
    {
        auto &clear = g_GameManager.clrd[SHOT_REIMU_A].difficultyClearedWithRetries[DIFF_PHANTASM];
        savedClear = clear;
        clear = 99;
        g_GameManager.HasUnlockedPhantasmAndMaxClears();
        SDL_Log("th07 dev: Result Stats Phantasm read-only fixture enabled");
    }
};

u32 Update(void *arg)
{
    auto *screen = static_cast<Fixture *>(arg)->screen;
    const bool layout = screen->resultScreenState == RESULT_STATE_OVERALL_STATS_INIT &&
                        screen->frameTimer == 1;
    const u32 result = ResultScreen::OnUpdate(screen);
    if (layout)
    {
        for (i32 row = 0; row < MAX_SPELLCARD_LIST_ENTRIES; ++row)
        {
            const auto &pos = screen->spellcardListVms[row].pos;
            SDL_Log("th07 Stats row geometry: index=%d x=%.3f y=%.3f", row, pos.x, pos.y);
        }
    }
    return result;
}

ZunResult Close(void *arg)
{
    auto *fixture = static_cast<Fixture *>(arg);
    auto *screen = fixture->screen;
    if (fixture->savedSpell)
        g_GameManager.catk[fallbackSpell] = *fixture->savedSpell;
    if (fixture->savedClear)
        g_GameManager.clrd[SHOT_REIMU_A].difficultyClearedWithRetries[DIFF_PHANTASM] = *fixture->savedClear;
    delete fixture;

    // Detach the read-only score data before normal chain cleanup can write it.
    if (screen->scoreDat)
    {
        ResultScreen::ReleaseScoreDat(screen->scoreDat);
        screen->scoreDat = nullptr;
    }
    return ResultScreen::DeletedCallback(screen);
}
} // namespace

ZunResult OpenResultScreenFixture(i32 type)
{
    if (type < 3 || type > 5)
        return ZUN_ERROR;

    auto *fixture = new Fixture;
    auto *screen = fixture->screen;
    screen->resultScreenState = type == 3 ? RESULT_STATE_SPELLCARD_LIST : RESULT_STATE_OVERALL_STATS_INIT;
    screen->calcChain = g_Chain.CreateElem(Update);
    screen->calcChain->arg = fixture;
    screen->calcChain->addedCallback = [](void *arg) {
        return ResultScreen::AddedCallback(static_cast<Fixture *>(arg)->screen);
    };
    screen->calcChain->deletedCallback = Close;
    if (g_Chain.AddToCalcChain(screen->calcChain, 14) != ZUN_SUCCESS)
    {
        g_Chain.Cut(screen->calcChain);
        return ZUN_ERROR;
    }

    // AddedCallback has now read the real score.dat, including CATK and CLRD.
    if (type == 3)
        fixture->SelectSpellPage();
    else if (type == 5)
        fixture->UnlockPhantasm();

    screen->drawChain = g_Chain.CreateElem([](void *arg) {
        return ResultScreen::OnDraw(static_cast<ResultScreen *>(arg));
    });
    screen->drawChain->arg = screen;
    return g_Chain.AddToDrawChain(screen->drawChain, 13);
}
