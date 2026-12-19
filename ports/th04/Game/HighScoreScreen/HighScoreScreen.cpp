#include "HighScoreScreen.h"
#include "../Practice/Practice.h"
#include "../../gameLib/Graphic/Th5ExtFont.h"

namespace th5w {
namespace {
constexpr int NameX[] = {8, 320}, ScoreX[] = {156, 464}, StageX[] = {292, 600};
constexpr int RowY(int row) { return row == 0 ? 96 : 112 + 16 * row; }
constexpr int FirstName = 7, OtherName = 2, StageColor = 7, Shadow = 14;
constexpr int RankPattern = 10;

bool NativeStage(unsigned char flag)
{
    return (flag >= 0xa0 && flag <= 0xa9) || flag == 0xe9 || flag == 0xef || flag == 0xff;
}

unsigned char StageGlyph(unsigned char flag)
{
    if (flag == 0 || flag == 0xff) return 0xef;
    if (flag == 128) return 0xe9;
    if (flag <= 9) return static_cast<unsigned char>(0xa0 + flag);
    return NativeStage(flag) ? flag : 0xef;
}
}

CHighScoreScreen::CHighScoreScreen()
{
    for (int i = 0; i < 17; ++i) m_charTable[0][i] = static_cast<unsigned char>(0xaa + i);
    for (int i = 0; i < 9; ++i) m_charTable[1][i] = static_cast<unsigned char>(0xbb + i);
    const unsigned char symbols[8] = {0xc4, 0xc5, 0x03, 0x06, 0x07, 0x08, 0x0c, 0x0f};
    std::copy_n(symbols, 8, m_charTable[1] + 9);
    for (int i = 0; i < 10; ++i) m_charTable[2][i] = static_cast<unsigned char>(0xa0 + i);
    const unsigned char controls[7] = {0xe6, 0xe7, 0xe8, 0xce, 0xcf, 0xcd, 0xd5};
    std::copy_n(controls, 7, m_charTable[2] + 10);
}

CHighScoreScreen::~CHighScoreScreen()
{
    if (m_background) m_background->Destroy();
}

std::int64_t CHighScoreScreen::Points(const Entry& entry)
{
    return std::int64_t(entry.score) * 10 + entry.continues;
}

void CHighScoreScreen::Initialize(bool bViewMode, bool clearFlag)
{
    const auto& g = CGame::GVar();
    m_viewMode = bViewMode;
    m_waitReleased = false;
    m_fade = m_quitCode = m_age = m_repeat = 0;
    m_entryRow = m_namePosition = m_charX = m_charY = 0;
    m_rank = std::clamp(bViewMode ? g.m_initDifficulty : g.m_playStage == 6 ? 4 : g.m_playDifficulty, 0, 4);
    m_storeHighScore = !g.m_bDebugSession && !practice::Assisted() && !g.m_bPracticeMode && !g.m_bReplayMode && !original::DemoActive();
    for (int chara = 0; chara < 2; ++chara) {
        for (int rank = 0; rank < 5; ++rank) {
            for (int row = 0; row < Rows; ++row) {
                auto& entry = m_table[chara][rank][row];
                entry.score = g.m_highScore[chara][rank][row];
                entry.continues = g.m_highScoreContinues[chara][rank][row];
                entry.stage = g.m_highScoreFlag[chara][rank][row];
                std::copy_n(g.m_highScoreName[chara][rank][row], 10, entry.name);
            }
        }
    }
    if (!m_viewMode) {
        m_entryChara = g.m_playChara & 1;
        auto& entries = m_table[m_entryChara][m_rank];
        const auto points = std::int64_t(g.m_curScore) * 10 + g.m_nContinueUsed;
        if ((!g.m_runTurboMode && m_rank != 4) ||
            (practice::Assisted() && !clearFlag) || points == 0 || points < Points(entries[Rows - 1])) {
            m_entryRow = -1;
        } else {
            // Equal scores enter above the existing row (sub_C3B2).
            while (m_entryRow < Rows - 1 && points < Points(entries[m_entryRow])) ++m_entryRow;
            std::move_backward(entries + m_entryRow, entries + Rows - 1, entries + Rows);
            auto& entry = entries[m_entryRow];
            entry.score = g.m_curScore;
            entry.continues = static_cast<unsigned char>(g.m_nContinueUsed);
            entry.stage = static_cast<unsigned char>(clearFlag ? 128 : g.m_playStage + 1);
            std::fill_n(entry.name, 8, 0xc4); // Native entry starts with eight dots.
            entry.name[8] = entry.name[9] = 0;
        }
    }

    auto& dat = CGame::s_pCurGame->m_th5Dat1;
    op::IndexedPI background;
    if (background.Load(dat, "HI01.PI", m_palette)) {
        m_headerColor = background.TopLeft();
        m_background = background.Image(m_palette);
    }
    char numbers[] = "SCNUM.BFT", entryNumbers[] = "SCNUM2.BFT", ranks[] = "HI_M.BFT";
    CCommonFunctionGraphic::LoadBFTAllPatternFromDat(&m_patterns, nullptr, &dat, m_viewMode ? numbers : entryNumbers, 0, m_palette.data());
    if (m_viewMode) {
        m_patterns.UnloadRange(RankPattern);
        while (m_patterns.NImage() < RankPattern) m_patterns.AddImage(nullptr);
        CCommonFunctionGraphic::LoadBFTAllPatternFromDat(&m_patterns, nullptr, &dat, ranks, 0, m_palette.data());
    }
    // OP view starts NAME immediately. MAINE first waits 100 frames.
    if (m_viewMode) {
        CPMDPlayer::Pause();
        CPMDPlayer::SetVolume(100);
        op::PlayCue("NAME");
    }
    m_lastKey = op::MenuKeys();
}

void CHighScoreScreen::SaveEntry()
{
    auto& g = CGame::GVar();
    if (m_storeHighScore) {
        for (int row = 0; row < Rows; ++row) {
            const auto& entry = m_table[m_entryChara][m_rank][row];
            g.m_highScore[m_entryChara][m_rank][row] = entry.score;
            g.m_highScoreContinues[m_entryChara][m_rank][row] = entry.continues;
            g.m_highScoreFlag[m_entryChara][m_rank][row] = entry.stage;
            std::copy_n(entry.name, 10, g.m_highScoreName[m_entryChara][m_rank][row]);
        }
        g.SaveHighScore();
    }
    if (!g.m_bDebugSession) {
        std::copy_n(m_table[m_entryChara][m_rank][m_entryRow].name, 10, g.m_defaultHighScoreName);
        g.SaveConfig();
    }
    m_quitCode = HIGHSCORESCREEN_END_ENTER_END;
}

int CHighScoreScreen::Step()
{
    const auto held = op::MenuKeys();
    ++m_age;
    auto key = static_cast<unsigned short>(held & ~m_lastKey);
    if (held && held == m_lastKey) {
        if (++m_repeat > 30 && !(m_repeat & 1)) key = held;
    } else m_repeat = 0;
    m_lastKey = held;
    if (!m_viewMode) {
        if (m_age <= 100) {
            // th04/end/entry.cpp: fade STAFF at speed 4, then delay 100.
            if (original::Stats().endSequence >= 2)
                CPMDPlayer::SetVolume((std::max)(0.f,100.f-m_age*100.f/66.f));
            return 0;
        }
        if (m_age == 101) {
            // TH04 MAINE:2437-2482 tests Easy even for ES_SCORE. This is
            // a score-file star, independent of practice and Extra unlocks.
            const int sequence = original::Stats().endSequence;
            if (m_storeHighScore && (m_rank == 0 || sequence == 1 || sequence == 3)) {
                auto& g = CGame::GVar();
                g.m_clearFlags[m_entryChara][m_rank] |= 1 << (g.m_playShotType & 1);
            }
            CPMDPlayer::Pause();
            CPMDPlayer::SetVolume(100);
            op::PlayCue("NAME");
            m_repeat = 0;
        }
    }
    if (m_quitCode) {
        m_fade = (std::max)(0, m_fade - 6);
        return m_fade ? 0 : m_quitCode;
    }
    if (m_fade < 100) {
        if (m_viewMode || !(m_age & 1)) m_fade = (std::min)(100, m_fade + 6);
        return 0;
    }

    const int dx = op::Input::LeftKey(key) ? -1 : op::Input::RightKey(key) ? 1 : 0;
    if (m_viewMode) {
        if (op::Cancel(key) || op::Confirm(key)) {
            // ReC98 th04/hiscore/view.cpp:433: native KAJA_SONG_FADE(1) on exit from score view.
            CPMDPlayer::FadeOut(1);
            m_quitCode = HIGHSCORESCREEN_END_VIEW_END;
        } else {
            const int rank = std::clamp(m_rank + dx, 0, 4);
            if (rank != m_rank) { m_rank = rank; m_fade = 0; }
        }
        return 0;
    }
    if (m_entryRow < 0) {
        // MAINE:2737-2739 saves even an unranked table before waiting for a fresh key.
        if (!m_waitReleased) {
            if (m_storeHighScore) CGame::GVar().SaveHighScore();
            m_storeHighScore = false;
            m_waitReleased = !held;
        } else if (held) m_quitCode = HIGHSCORESCREEN_END_ENTER_SKIPPED;
        return 0;
    }

    // ReC98 th04_maine.asm:2541-2694: evaluate all four directions independently (opposite cancel),
    // then confirm, then bomb/backspace, then cancel/save.
    if (op::Input::LeftKey(key)) m_charX = (m_charX + 16) % 17;
    if (op::Input::RightKey(key)) m_charX = (m_charX + 1) % 17;
    if (op::Input::UpKey(key)) m_charY = (m_charY + 2) % 3;
    if (op::Input::DownKey(key)) m_charY = (m_charY + 1) % 3;
    if (op::Confirm(key)) {
        auto& name = m_table[m_entryChara][m_rank][m_entryRow].name;
        switch (m_charY * 17 + m_charX) {
        case 47: name[m_namePosition] = 0x02; m_namePosition = (std::max)(0, m_namePosition - 1); break;
        case 48: m_namePosition = (std::min)(7, m_namePosition + 1); break;
        case 50: SaveEntry(); return 0;
        default:
            name[m_namePosition] = (m_charY == 2 && m_charX == 15) ? 0x02 : m_charTable[m_charY][m_charX];
            if (m_namePosition == 7) { m_charX = 16; m_charY = 2; }
            else ++m_namePosition;
            break;
        }
    }
    if (op::Input::XKey(key)) {
        m_table[m_entryChara][m_rank][m_entryRow].name[m_namePosition] = 0x02;
        m_namePosition = (std::max)(0, m_namePosition - 1);
    }
    if (op::Input::ESCKey(key)) {
        SaveEntry();
    }
    return 0;
}

void CHighScoreScreen::Gaiji(const unsigned char* text, int count, int x, int y, int color)
{
    const auto* rgb = m_palette.data() + 3 * color;
    CTh5ExtFont::DrawExtString(text, count, x, op::ScreenY(y), rgb[0] / 255.f, rgb[1] / 255.f, rgb[2] / 255.f);
}

void CHighScoreScreen::DrawEntry(int chara, int row)
{
    const auto& entry = m_table[chara][m_rank][row];
    const int y = RowY(row);
    const bool entering = !m_viewMode && chara == m_entryChara && row == m_entryRow;
    int length = 0;
    while (length < 8 && entry.name[length]) ++length;
    const int nameX = !m_viewMode && chara == 0 ? 16 : NameX[chara];
    // ReC98 th04_maine.asm:2079-2167,2671,2691,2780-2850 (sub_C665 + sub_CBF3):
    // Every edit/backspace restores hi01.pi and redraws the updated entry.name shadow in color 14.
    Gaiji(entry.name, length, nameX + 2, y + 2, Shadow);
    if (entering) {
        if (!m_quitCode) {
            // Active names and cursor live in text RAM: fixed red, reverse cell.
            CTh5ExtFont::DrawExtString(entry.name, length, nameX, op::ScreenY(y), 1, 0, 0);
            CCommonFunctionGraphic::DrawRectangle(float(nameX + m_namePosition * 16), float(op::ScreenY(y)),
                float(nameX + m_namePosition * 16 + 15), float(op::ScreenY(y) + 15), 1, 0, 0);
            CTh5ExtFont::DrawExtChar(entry.name[m_namePosition], nameX + m_namePosition * 16, op::ScreenY(y), 0, 0, 0);
        }
    } else Gaiji(entry.name, length, nameX, y, m_viewMode ? (row == 0 ? FirstName : OtherName) : 12);

    auto points = std::clamp<std::int64_t>(Points(entry), 0, 999999999);
    for (int i = 7; i >= 0 || (i == -1 && points); --i, points /= 10) {
        if (auto* image = m_patterns.GetImagePtr(int(points % 10) + (entering ? 10 : 0)))
            image->Draw(float(ScoreX[chara] + 16 * i), float(op::ScreenY(y)));
    }

    if (!entry.stage && !entry.score) return;
    const auto stage = StageGlyph(entry.stage);
    Gaiji(&stage, 1, StageX[chara] + 2, y + 2, Shadow);
    Gaiji(&stage, 1, StageX[chara], y, m_viewMode || entering ? StageColor : 12);
}

void CHighScoreScreen::Draw()
{
    glClearColor(0, 0, 0, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    if (!m_fade) return;
    if (m_background) m_background->Draw(0, op::ScreenY(0));
    if (!locale::Japanese()) {
        // HI01.PI includes the registration heading and both name labels.
        const auto heading=[&](const char* key,int center,int y,float r,float g,float b) {
            const auto* text=locale::Text(key);
            locale::Print(text,center-locale::Pixels(text)/2,op::ScreenY(y),r,g,b,2);
        };
        op::Box(136,2,380,44,m_palette,m_headerColor);
        op::Box(148,53,60,22,m_palette,m_headerColor);
        op::Box(436,53,72,22,m_palette,m_headerColor);
        heading(m_viewMode?u8"\u9ad8\u5206\u699c":u8"\u5f97\u5206\u767b\u8bb0",320,16,1,0,0);
        heading(u8"\u7075\u68a6",176,55,0,0,1);
        heading(u8"\u9b54\u7406\u6c99",470,55,0,0,1);
    }
    for (int chara = 0; chara < 2; ++chara)
        for (int row = 0; row < Rows; ++row) DrawEntry(chara, row);

    if (m_viewMode) {
        for (int i = 0; i < 2; ++i)
            if (auto* image = m_patterns.GetImagePtr(RankPattern + m_rank * 2 + i))
                image->Draw(float(496 + 64 * i), float(op::ScreenY(376)));
    } else if (m_entryRow >= 0 && !m_quitCode) {
        for (int y = 0; y < 3; ++y)
            for (int x = 0; x < 17; ++x) {
                const bool selected = x == m_charX && y == m_charY;
                const int px = 184 + 16 * x, py = op::ScreenY(288 + 16 * y);
                if (selected) CCommonFunctionGraphic::DrawRectangle(float(px), float(py), float(px+15), float(py+15), 0, 1, 0);
                CTh5ExtFont::DrawExtChar(m_charTable[y][x], px, py, selected ? 0.f : 1.f, selected ? 0.f : 1.f, selected ? 0.f : 1.f);
            }
    }
    if (!m_viewMode && !CGame::GVar().m_runTurboMode && m_rank != 4) {
        // th04_maine.asm aGxgnbGvbGhvVGv / aGxgnbGvbGhvV_1.
        const char* message = "\x83\x58\x83\x8d\x81\x5b\x83\x82\x81\x5b\x83\x68\x82\xc5\x82\xcc\x83\x76\x83\x8c\x83\x43\x82\xc5\x82\xcd\x81\x41\x83\x58\x83\x52\x83\x41\x82\xcd\x8b\x4c\x98\x5e\x82\xb3\x82\xea\x82\xdc\x82\xb9\x82\xf1";
        for (int dx = 0; dx < 2; ++dx) op::CenteredText(message, 324-dx, 196, m_palette, 9, false);
        for (int dx = 0; dx < 2; ++dx) op::CenteredText(message, 320-dx, 192, m_palette, 2, false);
    }
    CCommonFunctionGraphic::ScreenFade(float(m_fade));
}

}
