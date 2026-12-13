#pragma once
#include "../OP/ScreenSupport.h"
#include <array>

namespace th5w {

class CTitleRollingTama {
    static constexpr int CelCount = 6;
    static constexpr int FadeFrames = 17 * 4;
    std::array<C2DImage*, CelCount> m_images{};
    std::array<op::IndexedPI, CelCount> m_cels;
    op::Palette m_palette{};
    int m_frame = -1, m_lastTone = -1;

public:
    ~CTitleRollingTama();
    void Initialize();
    int Step();
    void Draw();
    void Clear();
};

}
