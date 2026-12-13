#pragma once
#include "../OP/ScreenSupport.h"
#include "TitleRollingTama.h"

#define TITLESCREEN_END_QUIT_GAME 1
#define TITLESCREEN_END_START_GAME 2
#define TITLESCREEN_END_START_EXTRA 3
#define TITLESCREEN_END_CHOOSE_REPLAY 4
#define TITLESCREEN_END_VIEW_HIGHSCORE 5
#define TITLESCREEN_END_START_PRACTICE 6
#define TITLESCREEN_END_MUSIC_ROOM 7
#define TITLESCREEN_END_DEMO 8
#define TITLESCREEN_END_EXTRA_DEMO 9

namespace th5w {

class CTitleScreen : public CScheme {
    CTitleRollingTama m_tama;
    op::IndexedPI m_title;
    op::Palette m_palette{};
    C2DImage* m_background = nullptr;
    C2DImageArray m_menuSprites;
    C2DImageArray m_cursors, m_optionImages;
    C2DImage* m_optionLetters[128]{};
    void LoadOptionLetters(CCD2CDGFile& sheet, op::Palette& white);
    void OptionText(const std::string& text, int center, int y, int color);
    int m_mainCursor = 0, m_optionCursor = 0;
    int m_optionPage = 0;
    bool m_lastTab = false;
    int m_nameFadeAge = 0;
    int m_fade = 0, m_quitCode = 0;
    int m_introFrame = 0, m_lastPaletteFrame = -1, m_idleFrame = 0;
    unsigned short m_lastKey = 0;
    bool m_sliding = false, m_optionMenu = false, m_lastR = false;
    bool m_extraUnlocked = false, m_musicRoomAvailable = false;
    bool m_rPressed = false, m_switchMusic = true;

    void LoadTitle(bool animate);
    void DrawMainMenu();
    void DrawOptionMenu();
    void ChangeOption(int delta, bool confirm);
    void TurnPage(int delta);
    void DrawLabel(int slot, int x, int y, int color);
    void DrawCursors(int left, int right, int y);
    void DrawDescription(const char* text);
    void ParseMenuKey(unsigned short key);
    bool MainEnabled(int row) const;

public:
    void Initialize(bool bRollTama, int cursorInitialPos = 0, bool bSwitchMusic = true);
    int Step() override;
    void Draw() override;
    ~CTitleScreen() override;
};

}
