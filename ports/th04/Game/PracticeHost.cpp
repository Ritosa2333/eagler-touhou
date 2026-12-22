#include "Practice/PracticeHost.h"
#include "Game.h"
#include "Stage/Stage.h"
#include "Stage/Boss/BossHealth.h"
#include "OP/ScreenSupport.h"
#include "../portable/Localization.hpp"

namespace th5w::practice::host {
Scene CurrentScene() {
    const auto* game = CGame::s_pCurGame;
    if (!game) return Scene::None;
    if (game->m_curSchemeID == 4 && game->m_pCurScheme) return Scene::Stage;
    if (game->m_curSchemeID == 8) return Scene::MusicRoom;
    return Scene::Menu;
}

bool Demo() { return original::DemoActive(); }
bool Replay() { return CGame::s_pCurGame && CGame::GVar().m_bReplayMode; }
bool Practice() { return CGame::s_pCurGame && CGame::GVar().m_bPracticeMode; }
void DisableReplaySave() { if (CGame::s_pCurGame) CGame::GVar().DisableReplaySave(); }
int Stage4Variant() { return CGame::GVar().m_playChara == 1; }
int DefaultDifficulty() { return CGame::GVar().m_initDifficulty; }
bool StageUnlocked(int stage) { return CGame::GVar().PracticeStageUnlocked(stage); }

void Start(const Config& setup, int difficulty) {
    auto& game = CGame::GVar();
    game.m_practiceConfig = setup;
    game.m_playStage = setup.stage;
    game.m_playDifficulty = difficulty;
    game.m_bPracticeMode = true;
    game.m_bReplayMode = false;
    game.OnBeginGame();
}

void Sound(int id) { op::Sound(id); }
bool FocusPoint() { return CGame::GVar().m_options.playerPoint; }
void SetFocusPoint(bool enabled) {
    auto& game = CGame::GVar();
    game.m_options.playerPoint = enabled;
    game.SaveConfig();
}
void SelectLanguage(const char* language) {
    auto& game = CGame::GVar();
    game.m_options.language = locale::LanguageIndex(language);
    locale::Select(game.m_options.language);
    game.SaveConfig();
}

bool FixedMidbossTimeline() {
    return CurrentScene()==Scene::Stage && static_cast<CStage*>(CGame::s_pCurGame->m_pCurScheme)->FixedMidbossTimeline();
}
int LockTimerFrames() {
    return static_cast<CStage*>(CGame::s_pCurGame->m_pCurScheme)->LockTimerFrames();
}
Viewport GameViewport() {
    const auto& game = *CGame::s_pCurGame;
    return {game.m_windowWidth, game.m_windowHeight};
}
const Health& BossHealth() {
    static constexpr Health hp{health::stage1, health::stage2, health::stage3, health::reimu,
        health::stage5, health::stage6, health::mugetsu, health::gengetsu, health::marisaHP};
    return hp;
}
}
