#include "ResultScreen.cpp"

bool DebugThpracResultRoutingSelfTest()
{
    return ResolveFromGameResultState(true, true, true, false) == RESULT_SCREEN_STATE_SAVE_REPLAY_QUESTION &&
           ResolveFromGameResultState(true, true, true, true) == RESULT_SCREEN_STATE_SAVE_REPLAY_QUESTION &&
           ResolveFromGameResultState(false, true, true, false) == RESULT_SCREEN_STATE_WRITING_HIGHSCORE_NAME &&
           ResolveFromGameResultState(false, true, false, false) == RESULT_SCREEN_STATE_WRITING_HIGHSCORE_NAME &&
           ResolveFromGameResultState(false, true, true, true) == RESULT_SCREEN_STATE_WRITING_HIGHSCORE_NAME &&
           ResolveFromGameResultState(false, false, false, true) == RESULT_SCREEN_STATE_WRITING_HIGHSCORE_NAME &&
           ResolveFromGameResultState(false, false, false, false) == RESULT_SCREEN_STATE_WRITING_HIGHSCORE_NAME;
}

static ZunResult ShowAuditPage();

static bool g_DebugStatsAuditRequested = false;
static bool g_DebugShotTypeAuditRequested = false;
static bool g_DebugSpellAuditRequested = false;
static ResultScreen *g_DebugStatsAuditResult = nullptr;
static int g_DebugSpellAuditId = -1;
ZunResult DebugRegisterStatsAudit()
{
    g_GameManager.difficulty = NORMAL;
    g_GameManager.score = 123456789;
    g_GameManager.guiScore = 123456789;
    g_GameManager.counat = 19800;
    g_GameManager.numRetries = 2;
    g_GameManager.deaths = 1;
    g_GameManager.pointItemsCollected = 321;
    g_GameManager.grazeInTotal = 456;
    g_GameManager.isGameCompleted = 1;
    g_GameManager.isInPracticeMode = 0;
    g_GameManager.isInReplay = 0;
    g_DebugStatsAuditRequested = true;
    const ZunResult result = ShowAuditPage();
    if (result != ZUN_SUCCESS)
    {
        g_DebugStatsAuditRequested = false;
        g_DebugStatsAuditResult = nullptr;
    }
    return result;
}

ZunResult DebugRegisterSpellAudit()
{
    g_DebugSpellAuditRequested = true;
    g_DebugSpellAuditId = -1;
    const ZunResult result = ShowAuditPage();
    if (result != ZUN_SUCCESS)
    {
        g_DebugSpellAuditRequested = false;
        g_DebugStatsAuditResult = nullptr;
    }
    return result;
}

ZunResult DebugRegisterShotTypeAudit()
{
    g_DebugShotTypeAuditRequested = true;
    const ZunResult result = ShowAuditPage();
    if (result != ZUN_SUCCESS)
    {
        g_DebugShotTypeAuditRequested = false;
        g_DebugStatsAuditResult = nullptr;
    }
    return result;
}

void DebugCloseStatsAudit()
{
    if (!g_DebugStatsAuditResult) return;
    for (auto *link = g_Chain.calcChain.next; link; link = link->next)
    {
        if (link->arg != g_DebugStatsAuditResult) continue;
        g_Chain.Cut(link);
        break;
    }
    g_DebugStatsAuditResult = nullptr;
}

static ZunResult ShowAuditPage()
{
    if (ResultScreen::RegisterChain(0) != ZUN_SUCCESS)
        return ZUN_ERROR;
    auto *entry = g_Chain.calcChain.next;
    while (entry && entry->callback != reinterpret_cast<ChainCallback>(ResultScreen::OnUpdate))
        entry = entry->next;
    if (!entry)
        return ZUN_ERROR;
    auto *resultScreen = static_cast<ResultScreen *>(entry->arg);
    // Keep the visual fixture read-only even if the game cuts the chain first.
    if (resultScreen->scoreDat)
    {
        ResultScreen::ReleaseScoreDat(resultScreen->scoreDat);
        resultScreen->scoreDat = nullptr;
    }
    if (g_DebugStatsAuditRequested)
    {
        resultScreen->resultScreenState = RESULT_SCREEN_STATE_STATS_SCREEN;
        resultScreen->frameTimer = 0;
        g_DebugStatsAuditResult = resultScreen;
        g_DebugStatsAuditRequested = false;
        SDL_Log("TH06 thcrap result stats audit: registered read-only stats chain");
    }
    else if (g_DebugShotTypeAuditRequested)
    {
        resultScreen->resultScreenState = RESULT_SCREEN_STATE_BEST_SCORES_EASY;
        resultScreen->diffSelected = EASY;
        resultScreen->cursor = 1;
        resultScreen->charUsed = 0;
        resultScreen->frameTimer = 20;
        g_DebugStatsAuditResult = resultScreen;
        g_DebugShotTypeAuditRequested = false;
        SDL_Log("TH06 thcrap result shot-type audit: registered read-only best-scores chain");
    }
    else if (g_DebugSpellAuditRequested)
    {
        resultScreen->resultScreenState = RESULT_SCREEN_STATE_SPELLCARDS;
        resultScreen->lastResultScreenState = RESULT_SCREEN_STATE_SPELLCARDS;
        resultScreen->previousCursor = 0;
        resultScreen->cursor = 0;
        resultScreen->lastSpellcardSelected = -1;
        resultScreen->frameTimer = 0;
        g_DebugStatsAuditResult = resultScreen;
        g_DebugSpellAuditRequested = false;
        SDL_Log("TH06 thcrap result spell audit: registered read-only spell-card chain");
    }
    if (resultScreen == g_DebugStatsAuditResult &&
        resultScreen->resultScreenState == RESULT_SCREEN_STATE_SPELLCARDS)
    {
        static const char auditFallback[] = "TH06_RESULT_SPELL_AUDIT";
        for (int spellId = 0; spellId < CATK_NUM_CAPTURES; ++spellId)
        {
            const char *localized = Localization::SpellName(static_cast<u32>(spellId), auditFallback);
            if (localized != auditFallback)
            {
                Catk &catk = g_GameManager.catk[spellId];
                std::memset(&catk, 0, sizeof(catk));
                catk.idx = static_cast<u16>(spellId);
                catk.numAttempts = 1;
                catk.numSuccess = 1;
                std::strncpy(catk.name, auditFallback, sizeof(catk.name) - 1);
                g_DebugSpellAuditId = spellId;
                resultScreen->cursor = spellId / 10;
                resultScreen->lastSpellcardSelected = -1;
                SDL_Log("TH06 thcrap result spell audit: fixture id=%d localized=%s", spellId, localized);
                break;
            }
        }
        if (g_DebugSpellAuditId < 0)
        {
            Catk &catk = g_GameManager.catk[0];
            std::memset(&catk, 0, sizeof(catk));
            catk.idx = 0;
            catk.numAttempts = 1;
            catk.numSuccess = 1;
            std::strncpy(catk.name, auditFallback, sizeof(catk.name) - 1);
            g_DebugSpellAuditId = 0;
            resultScreen->cursor = 0;
            resultScreen->lastSpellcardSelected = -1;
            SDL_Log("TH06 result spell audit: no translated record; using fallback fixture id=0 localization=%d",
                    Localization::Active() ? 1 : 0);
        }
        // AddedCallback initializes every result ANM VM after RegisterChain's
        // state selection, which clears any earlier pendingInterrupt. Apply
        // the exact real Spell Cards transition interrupt here, after that
        // initialization and score parsing have finished.
        for (AnmVm &vm : resultScreen->unk_40)
            vm.pendingInterrupt = RESULT_SCREEN_CURSOR_SPELLCARDS + 3;
    }
    return ZUN_SUCCESS;
}
