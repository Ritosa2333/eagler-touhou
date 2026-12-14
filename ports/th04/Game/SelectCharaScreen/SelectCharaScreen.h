#pragma once
#include "../OP/ScreenSupport.h"

#define SELECTCHARASCREEN_END_SELECTED_CHARA 1
#define SELECTCHARASCREEN_END_BACK 2

namespace th5w {

class CSelectCharaScreen : public CScheme {
    op::Palette m_palette{};
    C2DImage* m_background = nullptr;
    C2DImageArray m_portraits;
    C2DImageArray m_darkPortraits;
    int m_chara = 0, m_shot = 0;
    int m_fade = 0, m_flash = 0, m_quitCode = 0, m_practiceAge = 0, m_syncDelay = 0;
    bool m_chooseShot = false, m_practiceSetup = false;
    unsigned short m_lastKey = 0, m_afterSyncKey = 0;
    struct Choice {
        int role=0, shot=0;
        unsigned short held=0;
        bool ready=false;
    };
    Choice m_choices[3];
    void StepCoop(unsigned short held);
    void StartGame();

    bool ShotAvailable(int chara, int shot) const;
    bool CharaAvailable(int chara) const;
    void ParseKey(unsigned short key);
    void DrawPortrait(int chara, int x, int y, bool selected);
    void DrawCharacters();
    void DrawShots();

public:
    void Initialize();
    int Step() override;
    void Draw() override;
    ~CSelectCharaScreen() override;
};

}
