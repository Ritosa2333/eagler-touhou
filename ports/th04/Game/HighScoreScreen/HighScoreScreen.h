#pragma once
#include "../OP/ScreenSupport.h"
#include <cstdint>

#define HIGHSCORESCREEN_END_VIEW_END 1
#define HIGHSCORESCREEN_END_ENTER_END 2
#define HIGHSCORESCREEN_END_ENTER_SKIPPED 3

namespace th5w {

class CHighScoreScreen : public CScheme {
    static constexpr int Rows = 10;
    struct Entry {
        int score;
        unsigned char continues;
        unsigned char name[10];
        unsigned char stage;
    };
    Entry m_table[2][5][Rows]{};
    unsigned char m_charTable[3][17]{};
    op::Palette m_palette{};
    int m_headerColor = 0;
    C2DImage* m_background = nullptr;
    C2DImageArray m_patterns;
    bool m_viewMode = true, m_storeHighScore = false, m_waitReleased = false;
    int m_rank = 0, m_entryChara = 0, m_entryRow = 0;
    int m_namePosition = 0, m_charX = 0, m_charY = 0;
    int m_fade = 0, m_quitCode = 0, m_age = 0, m_repeat = 0;
    unsigned short m_lastKey = 0;

    static std::int64_t Points(const Entry& entry);
    void DrawEntry(int chara, int row);
    void Gaiji(const unsigned char* text, int count, int x, int y, int color);
    void SaveEntry();

public:
    void Initialize(bool bViewMode, bool clearFlag);
    int Step() override;
    void Draw() override;
    CHighScoreScreen();
    ~CHighScoreScreen() override;
};

}
