#pragma once
#include "../Scheme.h"
#include "OpParticle.h"
#include "ScreenSupport.h"

namespace th5w {

class COpening : public CScheme {
    int m_curFrame = -1;
    C2DImageArray m_patternArray;
    C2DImage* m_background = nullptr;
    op::IndexedPI m_logo;
    op::Palette m_palette{};
    std::vector<std::vector<unsigned char>> m_patternIndices;
    std::vector<std::vector<unsigned char>> m_patternPixels;
    COpParticle m_particle;
    int m_logoTone = 0;
    int m_exitTone = 100;
    bool m_skipping = false, m_waitingForMusic = true;
    int m_lastTone = -1;

public:
    void Initialize();
    int Step() override;
    void Draw() override;
    ~COpening() override;
};

}
