#include "Opening.h"
#include "ScreenSupport.h"
#include "../../gameLib/th5DatFile/BFT/BFTFile.h"

namespace th5w {

COpening::~COpening()
{
    if (m_background) m_background->Destroy();
}

void COpening::Initialize()
{
    auto& game = *CGame::s_pCurGame;
    if (m_logo.Load(game.m_th5Dat1, "ZUN00.PI", m_palette)) m_background = m_logo.Image(m_palette);
    op::Palette indices{};
    for (int i = 0; i < 16; ++i) indices[i * 3] = static_cast<unsigned char>(i);
    const char* banks[] = {"ZUN02.BFT", "ZUN04.BFT", "ZUN01.BFT", "ZUN03.BFT"};
    bool banksOk = true;
    for (const char* bank : banks) {
        const int bftIdx = game.m_th5Dat1.GetChildFileIndex(bank);
        if (bftIdx < 0) { banksOk = false; break; }
        CBFTFile bft(game.m_th5Dat1.GetChildFileContentPointer(bftIdx),
                     game.m_th5Dat1.GetChildFileLength(bftIdx));
        if (!bft.m_bValidFormat) { banksOk = false; break; }
        for (int i = 0; i < bft.NPattern(); ++i) {
            C2DImage* image = C2DImage::Create2DImage(bft.GetWidth(), bft.GetHeight());
            if (!image || !bft.ExtractImageAndPalette(image->GetDataPointer(), nullptr, i, indices.data(), 0)) {
                if (image) image->Destroy();
                banksOk = false;
                break;
            }
            const std::size_t nPix = std::size_t(image->m_width) * std::size_t(image->m_height);
            std::vector<unsigned char> idxBuf(nPix);
            std::vector<unsigned char> rgbaBuf(nPix * 4);
            const unsigned char* src = image->GetDataPointer();
            for (std::size_t p = 0; p < nPix; ++p) {
                idxBuf[p] = src[p * 4];
                rgbaBuf[p * 4 + 0] = 0;
                rgbaBuf[p * 4 + 1] = 0;
                rgbaBuf[p * 4 + 2] = 0;
                rgbaBuf[p * 4 + 3] = src[p * 4 + 3];
            }
            if (!image->UploadToTexture()) {
                image->Destroy();
                banksOk = false;
                break;
            }
            m_patternArray.AddImage(image);
            m_patternIndices.push_back(std::move(idxBuf));
            m_patternPixels.push_back(std::move(rgbaBuf));
        }
        if (!banksOk) break;
    }
    if (!banksOk) {
        m_patternArray.UnloadRange(0);
        m_patternIndices.clear();
        m_patternPixels.clear();
    }
    m_particle.Initialize();
    op::PlayCue("LOGO");
    game.m_fpsLimit = 28;
}

int COpening::Step()
{
    if (!m_background) return 1;
    // snd_delay_until_measure(2, 0): no artificial delay when BGM is off.
    if (m_waitingForMusic) {
        const int measure = CPMDPlayer::Measure();
        if (CGame::GVar().m_bgmMode && measure >= 0 && measure < 2) return 0;
        m_waitingForMusic = false;
    }
    ++m_curFrame;
    if (m_curFrame >= 170) {
        CGame::s_pCurGame->m_fpsLimit = 56; // palette_black_out(1), not the 2-VSync pyro loop.
        m_exitTone = m_curFrame == 170 ? 100 : (std::max)(0, m_exitTone - 6);
        if (!m_exitTone) { CPMDPlayer::Pause(); return 1; }
        return 0;
    }
    if (op::MenuKeys()) m_skipping = true;
    if (m_skipping) {
        // ReC98 th04/zunsoft.asm:422-468: reaching tone 0 still completes one
        // particle/SE/draw iteration before exiting on the subsequent check.
        if (m_exitTone <= 0) { CPMDPlayer::Pause(); return 1; }
        m_exitTone = (std::max)(0, m_exitTone - 2);
    }
    static constexpr struct { int frame, pat, count, x, y; } bursts[] = {
        { 0,  0, 20, 180, 180}, {16, 10, 20, 460, 220},
        {24,  0, 20, 220, 160}, {32, 10, 20, 380, 240},
        {40,  0, 20, 200, 190}, {44, 10, 20, 340, 200},
        {48,  0, 20, 280, 170}, {52, 10, 20, 380, 260},
        {56,  0, 20, 200, 190}, {60, 10, 20, 440, 210},
        {64,  0, 64, 320, 200}, {68, 10, 64, 320, 200},
    };
    for (const auto& burst : bursts)
        if (burst.frame == m_curFrame)
            m_particle.AddParticles(burst.pat, burst.count, burst.x, burst.y);

    bool burstSound = false;
    m_particle.Step(&burstSound);
    if (burstSound) op::Sound(15);
    if (!m_skipping && m_curFrame >= 16 && m_logoTone < 100) m_logoTone += 2;
    return 0;
}

void COpening::Draw()
{
    glClearColor(0, 0, 0, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    if (!m_background) return;
    if (m_waitingForMusic) return;
    const int toneKey = m_logoTone * 101 + m_exitTone;
    if (toneKey != m_lastTone) {
        op::Palette colors = m_palette;
        // zunsoft_palette_update_and_show changes only indices 0..14.
        // Index 15 (the sparks) stays at its original brightness.
        for (int i = 0; i < 45; ++i)
            colors[i] = static_cast<unsigned char>(((int(m_logo.FilePalette()[i]) * m_logoTone / 100) >> 4) * 17);
        colors = op::TonedPalette(colors, m_exitTone);
        m_logo.Recolor(*m_background, colors);
        for (std::size_t i = 0; i < m_patternIndices.size(); ++i) {
            auto* image = m_patternArray.GetImagePtr(int(i));
            if (!image) continue;
            auto& pixels = m_patternPixels[i];
            for (std::size_t p = 0; p < m_patternIndices[i].size(); ++p)
                std::copy_n(colors.data() + (m_patternIndices[i][p] & 15) * 3, 3, pixels.data() + p * 4);
            glBindTexture(GL_TEXTURE_2D, image->GetTexID());
            glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, image->m_width, image->m_height,
                           GL_RGBA, GL_UNSIGNED_BYTE, pixels.data());
        }
        m_lastTone = toneKey;
    }
    glEnable(GL_SCISSOR_TEST);
    glScissor(0, 40, 640, 400);
    m_background->Draw(0, op::ScreenY(0));
    m_particle.Draw(&m_patternArray);
    glDisable(GL_SCISSOR_TEST);
}

}
