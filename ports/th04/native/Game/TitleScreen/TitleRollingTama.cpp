#include "TitleRollingTama.h"

namespace th5w {

CTitleRollingTama::~CTitleRollingTama() { Clear(); }

void CTitleRollingTama::Clear()
{
    for (auto*& image : m_images) {
        if (image) image->Destroy();
        image = nullptr;
    }
}

void CTitleRollingTama::Initialize()
{
    Clear();
    m_frame = -1;
    m_lastTone = -1;
    auto& dat = CGame::s_pCurGame->m_th5Dat1;
    // th04/op/title.cpp: six cels, not TH05's OP2A..H animation.
    static constexpr const char* names[CelCount] = {
        "OP5B.PI", "OP4B.PI", "OP3B.PI", "OP2B.PI", "OP1B.PI", "OP0B.PI"
    };
    for (int i = 0; i < CelCount; ++i) {
        op::Palette filePalette{};
        if (!m_cels[i].Load(dat, names[i], filePalette)) continue;
        if (i == 0) m_palette = filePalette;
        m_images[i] = m_cels[i].Image(m_palette);
    }
}

int CTitleRollingTama::Step() { return ++m_frame >= FadeFrames + 28; }

void CTitleRollingTama::Draw()
{
    const int frame = (std::max)(0, m_frame);
    const bool fading = frame < FadeFrames;
    const int slide = frame - FadeFrames;
    const int tone = fading ? (frame / 4) * 6 : 100 + slide * 2;
    const auto colors = op::TonedPalette(m_palette, tone);
    glEnable(GL_SCISSOR_TEST);
    glScissor(0, 40, 640, 400);
    // The pages are filled with index 15, which is not necessarily pure white.
    op::Box(0, 0, 640, 400, colors, 15);
    if (!fading) {
        const int cel = (std::min)(slide / 4, CelCount - 1);
        if (m_images[cel]) {
            if (tone != m_lastTone) {
                m_cels[cel].Recolor(*m_images[cel], colors);
                m_lastTone = tone;
            }
            m_images[cel]->Draw(0, op::ScreenY(38));
        }
    }
    glDisable(GL_SCISSOR_TEST);
}

}
