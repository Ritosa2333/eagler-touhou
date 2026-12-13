#include "TitleScreen.h"
#include "../MusicRoom/MusicRoom.h"

namespace th5w {
namespace {
enum MainRow { MainGame, Extra, Practice, Replay, HighScore, MusicRoom, Option, Quit, MainCount };
enum OptionRow { Rank, Lives, Bombs, BGM, SE, Speed, Reset, LeaveOptions, OptionCount };
constexpr int Inactive = 1, Active = 8, Locked = 12, Description = 15;
constexpr int PaletteFadeFrames = 15 + 63; // 15 color-0 frames, then 63 color frames.
// Raw CP932 bytes from th04/shiftjis/m_main.hpp (GAME=4), including padding.
static constexpr const char* MenuDescriptions[] = {
    "\x83\x51\x81\x5b\x83\x80\x82\xf0\x8a\x4a\x8e\x6e\x82\xb5\x82\xdc\x82\xb7",
    "\x83\x47\x83\x4c\x83\x58\x83\x67\x83\x89\x83\x58\x83\x65\x81\x5b\x83\x57\x82\xf0\x8a\x4a\x8e\x6e\x82\xb5\x82\xdc\x82\xb7",
    "\x8c\xbb\x8d\xdd\x82\xcc\x83\x6e\x83\x43\x83\x58\x83\x52\x83\x41\x82\xf0\x95\x5c\x8e\xa6\x82\xb5\x82\xdc\x82\xb7",
    "\x89\xb9\x8a\x79\x8e\xba\x82\xc9\x93\xfc\x82\xe8\x82\xdc\x82\xb7",
    "\x8a\x65\x8e\xed\x90\xdd\x92\xe8\x82\xf0\x95\xcf\x8d\x58\x8f\x6f\x97\x88\x82\xdc\x82\xb7",
    "\x82\x63\x82\x6e\x82\x72\x82\xc9\x96\xdf\x82\xe8\x82\xdc\x82\xb7",
    "\x93\xef\x88\xd5\x93\x78\x82\xf0\x82\xe2\x82\xb3\x82\xb5\x82\xad\x82\xb5\x82\xdc\x82\xb7\x81\x40\x81\x69\x8f\x89\x90\x53\x8e\xd2\x8c\xfc\x82\xaf\x81\x41\x82\x54\x96\xca\x83\x47\x83\x93\x83\x68\x81\x6a",
    "\x93\xef\x88\xd5\x93\x78\x82\xf0\x95\x57\x8f\x80\x82\xc9\x82\xb5\x82\xdc\x82\xb7\x81\x40\x81\x40\x81\x40\x81\x69\x88\xea\x94\xca\x8c\xfc\x82\xaf\x81\x41\x91\x53\x82\x55\x96\xca\x81\x6a\x81\x40\x81\x40",
    "\x93\xef\x88\xd5\x93\x78\x82\xf0\x93\xef\x82\xb5\x82\xad\x82\xb5\x82\xdc\x82\xb7\x81\x40\x81\x40\x81\x40\x81\x69\x83\x41\x81\x5b\x83\x50\x81\x5b\x83\x5f\x81\x5b\x8c\xfc\x82\xaf\x81\x6a\x81\x40\x81\x40",
    "\x93\xef\x88\xd5\x93\x78\x82\xf0\x94\xf1\x8f\xed\x82\xc9\x93\xef\x82\xb5\x82\xad\x82\xb5\x82\xdc\x82\xb7\x81\x40\x81\x69\x83\x56\x83\x85\x81\x5b\x83\x5e\x81\x5b\x8c\xfc\x82\xaf\x81\x6a\x81\x40\x81\x40",
    "\x83\x51\x81\x5b\x83\x80\x83\x58\x83\x5e\x81\x5b\x83\x67\x8e\x9e\x82\xcc\x90\x6c\x90\x94\x82\xf0\x95\xcf\x8d\x58\x8f\x6f\x97\x88\x82\xdc\x82\xb7\x81\x69\x8f\x9c\x82\xad\x83\x47\x83\x4c\x83\x58\x83\x67\x83\x89\x81\x6a",
    "\x83\x7b\x83\x80\x82\xcc\x8e\x67\x97\x70\x89\xf1\x90\x94\x82\xf0\x95\xcf\x8d\x58\x8f\x6f\x97\x88\x82\xdc\x82\xb7\x81\x69\x8f\x9c\x82\xad\x83\x47\x83\x4c\x83\x58\x83\x67\x83\x89\x81\x6a",
    "\x82\x61\x82\x66\x82\x6c\x82\xcd\x97\xac\x82\xea\x82\xdc\x82\xb9\x82\xf1",
    "\x82\x61\x82\x66\x82\x6c\x82\xc9\x82\x51\x82\x55\x82\x6a\x89\xb9\x8c\xb9\x8c\xdd\x8a\xb7\x82\xf0\x8e\x67\x97\x70\x82\xb5\x82\xdc\x82\xb7",
    "\x82\x61\x82\x66\x82\x6c\x82\xc9\x82\x57\x82\x55\x89\xb9\x8c\xb9\x8c\xdd\x8a\xb7\x82\xf0\x8e\x67\x97\x70\x82\xb5\x82\xdc\x82\xb7",
    "\x8c\xf8\x89\xca\x89\xb9\x82\xcd\x97\xac\x82\xea\x82\xdc\x82\xb9\x82\xf1",
    "\x8c\xf8\x89\xca\x89\xb9\x82\xc9\x82\x65\x82\x6c\x89\xb9\x8c\xb9\x82\xf0\x8e\x67\x97\x70\x82\xb5\x82\xdc\x82\xb7",
    "\x8c\xf8\x89\xca\x89\xb9\x82\xc9\x82\x61\x82\x85\x82\x85\x82\x90\x89\xb9\x8c\xb9\x82\xf0\x8e\x67\x97\x70\x82\xb5\x82\xdc\x82\xb7",
    "\x93\x47\x92\x65\x82\xcc\x91\xbd\x82\xa2\x8f\xea\x8f\x8a\x82\xc5\x81\x41\x82\xed\x82\xb4\x82\xc6\x8f\x88\x97\x9d\x97\x8e\x82\xbf\x81\x69\x83\x58\x83\x8d\x81\x5b\x81\x6a\x82\xb3\x82\xb9\x82\xdc\x82\xb7\x81\x69\x8f\x89\x90\x53\x8e\xd2\x97\x70\x81\x6a",
    "\x8f\x88\x97\x9d\x97\x8e\x82\xbf\x82\xf0\x83\x7d\x83\x56\x83\x93\x82\xcc\x83\x58\x83\x73\x81\x5b\x83\x68\x82\xc9\x94\x43\x82\xb9\x82\xdc\x82\xb7\x81\x69\x95\x57\x8f\x80\x81\x6a",
    "\x82\xb1\x82\xcc\x83\x49\x83\x76\x83\x56\x83\x87\x83\x93\x82\xf0\x91\x53\x82\xc4\x95\x57\x8f\x80\x82\xc9\x96\xdf\x82\xb5\x82\xdc\x82\xb7",
    "\x83\x49\x83\x76\x83\x56\x83\x87\x83\x93\x82\xf0\x8f\x49\x97\xb9\x82\xb5\x82\xdc\x82\xb7",
    "\x83\x51\x81\x5b\x83\x80\x82\xf0\x8a\x4a\x8e\x6e\x82\xb5\x82\xdc\x82\xb7\x81\x69\x83\x43\x81\x5b\x83\x57\x81\x5b\x81\x6a",
    "\x83\x51\x81\x5b\x83\x80\x82\xf0\x8a\x4a\x8e\x6e\x82\xb5\x82\xdc\x82\xb7\x81\x69\x83\x6d\x81\x5b\x83\x7d\x83\x8b\x81\x6a",
    "\x83\x51\x81\x5b\x83\x80\x82\xf0\x8a\x4a\x8e\x6e\x82\xb5\x82\xdc\x82\xb7\x81\x69\x83\x6e\x81\x5b\x83\x68\x81\x6a",
    "\x83\x51\x81\x5b\x83\x80\x82\xf0\x8a\x4a\x8e\x6e\x82\xb5\x82\xdc\x82\xb7\x81\x69\x83\x8b\x83\x69\x83\x65\x83\x42\x83\x62\x83\x4e\x81\x6a",
};
constexpr int MainY(int row) { return 224 + 20 * row; }
constexpr int OptionY(int row) { return row == LeaveOptions ? 340 : 224 + 16 * row; }

struct Strip { int cel, left, width; };
C2DImage* MenuLabel(CCD2CDGFile& labels, op::Palette& white, std::initializer_list<Strip> strips)
{
    // SFT2.CD2 stores complete 96x16 words. Use its original letter spacing.
    constexpr int width = 96, height = 16;
    auto* image = C2DImage::Create2DImage(width, height);
    unsigned char source[width * height * 4];
    auto* pixels = image->GetDataPointer();
    std::memset(pixels, 0, sizeof(source));
    int x = 0;
    for (auto strip : strips) x += strip.width + 1;
    x = (width - (x - 1)) / 2;
    for (auto strip : strips) {
        labels.ExtractImage(source, strip.cel, white.data());
        for (int y = 0; y < height; ++y)
            std::memcpy(pixels + (y * width + x) * 4,
                        source + (y * width + strip.left) * 4, strip.width * 4);
        x += strip.width + 1;
    }
    image->UploadToTexture();
    return image;
}

void Cycle(int& value, int delta, int first, int last)
{
    value += delta;
    if (value < first) value = last;
    if (value > last) value = first;
}
}

CTitleScreen::~CTitleScreen()
{
    if (m_background) m_background->Destroy();
}

void CTitleScreen::Initialize(bool bRollTama, int cursorInitialPos, bool bSwitchMusic)
{
    const auto& g = CGame::GVar();
    for (int chara = 0; chara < 2; ++chara)
        for (int shot = 0; shot < 2; ++shot)
            m_extraUnlocked |= g.ExtraUnlocked(chara, shot);
    if (bRollTama) CMusicRoom::BeginOP();
    m_musicRoomAvailable = CMusicRoom::Available();

    // SchemeSwitcher still passes pre-port cursor IDs (4 = High Score, 5 = Music Room).
    switch (cursorInitialPos) {
    case 1: m_mainCursor = Extra; break;
    case 2: m_mainCursor = Practice; break;
    case 3: m_mainCursor = Replay; break;
    case 4: m_mainCursor = HighScore; break;
    case 5: m_mainCursor = MainGame; break; // TH04 returns here after Music Room.
    default: m_mainCursor = MainGame; break;
    }
    if (!MainEnabled(m_mainCursor)) m_mainCursor = MainGame;
    m_lastKey = op::MenuKeys();
    m_lastR = CGame::s_pCurGame->m_input.GetKeyState(DIK_R) != 0;
    m_idleFrame = 0;
    CGame::s_pCurGame->m_fpsLimit = 56;
    m_sliding = bRollTama;
    m_switchMusic = bSwitchMusic && original::Demo().number == 0;
    if (m_sliding) {
        // StopDemo() clears active, but keeps the resident demo number.
        // TH04 carries the demo BGM through the title entry in that case.
        if (m_switchMusic) CPMDPlayer::Pause();
        m_tama.Initialize();
    } else {
        LoadTitle(false);
        if (cursorInitialPos == 4 && bSwitchMusic) {
            m_fade = 0;
            m_nameFadeAge = op::ScoreFadeFrames;
        } else if (bSwitchMusic) op::PlayCue("OP");
    }
}

void CTitleScreen::LoadTitle(bool animate)
{
    auto& dat = CGame::s_pCurGame->m_th5Dat1;
    if (m_title.Load(dat, "OP1.PI", m_palette)) m_background = m_title.Image(m_palette);
    // ReC98 th04/op/title.cpp:87-123: animate starts with full-white flash frame (-1)
    // before darkening Palettes[0] from 0xF0 downward.
    m_introFrame = animate && m_background ? -1 : PaletteFadeFrames;
    m_lastPaletteFrame = -2;
    m_fade = 100; // No additional black fade after the native palette transition.

    op::Palette white;
    white.fill(255);
    char numerals[] = "SFT1.CD2", labels[] = "SFT2.CD2", cursors[] = "CAR.CD2";
    CCommonFunctionGraphic::LoadCD2CDGAllSpriteFromDat(&m_menuSprites, &dat, numerals, white.data());
    m_menuSprites.UnloadRange(10);
    while (m_menuSprites.NImage() < 10) m_menuSprites.AddImage(nullptr);
    CCommonFunctionGraphic::LoadCD2CDGAllSpriteFromDat(&m_menuSprites, &dat, labels, white.data());
    const int index = dat.GetChildFileIndex(labels);
    CCD2CDGFile sheet(dat.GetChildFileContentPointer(index), dat.GetChildFileLength(index));
    m_menuSprites.AddImage(MenuLabel(sheet, white, { // Practice
        {7, 23, 11}, {2, 62, 8}, {7, 37, 9}, {2, 42, 9}, {14, 59, 18}, {2, 71, 9}
    }));
    m_menuSprites.AddImage(MenuLabel(sheet, white, { // Replay: Rank, HiScore, Option, Player
        {6, 29, 11}, {2, 71, 9}, {4, 36, 9}, {7, 34, 21}
    }));
    CCommonFunctionGraphic::LoadCD2CDGAllSpriteFromDat(&m_cursors, &dat, cursors, m_palette.data());
}

bool CTitleScreen::MainEnabled(int row) const
{
    return (row != Extra || m_extraUnlocked) && (row != MusicRoom || m_musicRoomAvailable);
}

int CTitleScreen::Step()
{
    const auto held = op::MenuKeys();
    const auto pressed = static_cast<unsigned short>(m_lastKey ? 0 : held);
    m_lastKey = held;
    const bool rDown = CGame::s_pCurGame->m_input.GetKeyState(DIK_R) != 0;
    m_rPressed = rDown && !m_lastR;
    m_lastR = rDown;
    if (m_quitCode) {
        m_fade = (std::max)(0, m_fade - 6);
        return m_fade ? 0 : m_quitCode;
    }
    if (m_sliding) {
        if (m_tama.Step()) {
            m_sliding = false;
            m_tama.Clear();
            LoadTitle(true);
            if (m_switchMusic) op::PlayCue("OP");
        }
        return 0;
    }
    if (m_introFrame < PaletteFadeFrames) {
        ++m_introFrame;
        return 0;
    }
    if (m_nameFadeAge) {
        ++m_nameFadeAge;
        if (m_fade == 100) {
            if (!held) {
                CPMDPlayer::Pause();
                CPMDPlayer::SetVolume(100);
                op::PlayCue("OP");
                m_nameFadeAge = 0;
            }
            return 0;
        }
    }
    if (m_fade < 100) {
        m_fade = (std::min)(100, m_fade + 6);
        return 0;
    }
    // OP resumes at the loop tail only if character selection returns.
    const bool mainMenu = !m_optionMenu;
    ParseMenuKey(pressed);
    if (m_quitCode == TITLESCREEN_END_START_GAME || m_quitCode == TITLESCREEN_END_START_EXTRA)
        return 0;
    if (mainMenu && !m_quitCode && m_idleFrame >= 640) {
        m_quitCode = TITLESCREEN_END_DEMO;
        return 0;
    }
    if (held) m_idleFrame = 0;
    else if (m_idleFrame < 640) ++m_idleFrame;
    ++CGame::GVar().m_titleRandSeed;
    return 0;
}

void CTitleScreen::Draw()
{
    glClearColor(0, 0, 0, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    if (m_sliding) {
        m_tama.Draw();
        return;
    }
    if (m_background) {
        if (m_introFrame != m_lastPaletteFrame) {
            op::Palette colors = m_palette;
            if (m_introFrame < PaletteFadeFrames) {
                colors.fill(255);
                if (m_introFrame >= 0) {
                    const int black = 240 - 16 * (std::min)(m_introFrame, 14);
                    std::fill_n(colors.begin(), 3, static_cast<unsigned char>((black >> 4) * 17));
                    if (m_introFrame >= 15) {
                        const int white = 252 - 4 * (m_introFrame - 15);
                        for (std::size_t i = 3; i < colors.size(); ++i)
                            colors[i] = static_cast<unsigned char>((std::max)(int(m_palette[i]), (white >> 4) * 17));
                    }
                }
            }
            m_title.Recolor(*m_background, colors);
            m_lastPaletteFrame = m_introFrame;
        }
        m_background->Draw(0, op::ScreenY(0));
    }
    if (m_introFrame == PaletteFadeFrames) {
        if (!m_nameFadeAge) {
            if (m_optionMenu) DrawOptionMenu();
            else DrawMainMenu();
        }
        CCommonFunctionGraphic::ScreenFade(float(m_fade));
    }
}

void CTitleScreen::DrawLabel(int slot, int x, int y, int color)
{
    if (auto* image = m_menuSprites.GetImagePtr(slot)) {
        const auto* rgb = m_palette.data() + color * 3;
        image->DrawColorScaled(float(x), float(op::ScreenY(y)), rgb[0] / 255.f, rgb[1] / 255.f, rgb[2] / 255.f);
    }
}

void CTitleScreen::DrawCursors(int left, int right, int y)
{
    // CAR.CD2 starts at native slot 35; slot 34 in the label bank is unused.
    if (auto* image = m_cursors.GetImagePtr(0)) image->Draw(float(left), float(op::ScreenY(y)));
    if (auto* image = m_cursors.GetImagePtr(1)) image->Draw(float(right), float(op::ScreenY(y)));
}

void CTitleScreen::DrawDescription(const char* text)
{
    op::BoldText(text, 624 - int(std::strlen(text)) * 8, 384, m_palette, Description);
}

void CTitleScreen::DrawMainMenu()
{
    // SFT2.CD2 and MenuDescriptions use the original six-row ordering.
    constexpr int originalRow[MainCount] = {0, 1, -2, -1, 2, 3, 4, 5};
    for (int row = 0; row < MainCount; ++row) {
        const int color = !MainEnabled(row) ? Locked : row == m_mainCursor ? Active : Inactive;
        const int slot = originalRow[row] < 0 ? m_menuSprites.NImage() + originalRow[row] : 10 + originalRow[row];
        DrawLabel(slot, 272, MainY(row), color);
    }
    DrawCursors(256, 352, MainY(m_mainCursor));
    if (m_mainCursor == Practice)
        DrawDescription("\x97\xfb\x8f\x4b\x83\x82\x81\x5b\x83\x68"); // Practice mode
    else if (m_mainCursor == Replay)
        DrawDescription("\x83\x8a\x83\x76\x83\x8c\x83\x43\x82\xf0\x8d\xc4\x90\xb6\x82\xb5\x82\xdc\x82\xb7");
    else
        DrawDescription(MenuDescriptions[m_mainCursor == MainGame ? 22 + CGame::GVar().m_initDifficulty : originalRow[m_mainCursor]]);
}

void CTitleScreen::DrawOptionMenu()
{
    const auto& g = CGame::GVar();
    const int values[] = {21 + g.m_initDifficulty, g.m_nInitLife, g.m_nInitBomb,
                          g.m_bgmMode ? 24 + g.m_bgmMode : 28,
                          g.m_seMode ? 31 - g.m_seMode : 28};
    const int commands[] = {g.m_turboMode ? 32 : 33, 31, 15};
    const int descriptions[OptionCount] = {
        6 + g.m_initDifficulty, 10, 11, 12 + g.m_bgmMode,
        15 + g.m_seMode, 18 + int(g.m_turboMode), 20, 21
    };
    for (int row = 0; row < OptionCount; ++row) {
        const int color = row == m_optionCursor ? Active : Inactive;
        const int y = OptionY(row);
        if (row < Speed) {
            DrawLabel(16 + row, 224, y, color);
            DrawLabel(values[row], 320, y, color);
        } else {
            DrawLabel(commands[row - Speed], 272, y, color);
        }
    }
    const bool centered = m_optionCursor >= Speed;
    // These overlaps are intentional: CAR.CD2 has transparent inner halves.
    // OPTION_CURSOR_LEFT_LEFT=224, OPTION_CURSOR_RIGHT_LEFT=384 in ReC98.
    DrawCursors(centered ? 256 : 224, centered ? 352 : 384, OptionY(m_optionCursor));
    DrawDescription(MenuDescriptions[descriptions[m_optionCursor]]);
}

void CTitleScreen::ParseMenuKey(unsigned short key)
{
    auto& g = CGame::GVar();
    const bool confirm = op::Confirm(key);
    if (!m_optionMenu) {
        if (m_rPressed) {
            op::Sound(11);
            m_quitCode = TITLESCREEN_END_CHOOSE_REPLAY;
            return;
        }
        // ReC98 th04/op/m_main.cpp:283-299,367-420: evaluate Up and Down independently, then confirm, then cancel.
        if (op::Input::UpKey(key)) {
            do { Cycle(m_mainCursor, -1, MainGame, Quit); } while (!MainEnabled(m_mainCursor));
            op::Sound(1);
        }
        if (op::Input::DownKey(key)) {
            do { Cycle(m_mainCursor, 1, MainGame, Quit); } while (!MainEnabled(m_mainCursor));
            op::Sound(1);
        }
        if (confirm && MainEnabled(m_mainCursor)) {
            op::Sound(11);
            switch (m_mainCursor) {
            case MainGame:
            case Extra:
            case Practice:
                g.m_playDifficulty = m_mainCursor == Extra ? 4 : g.m_initDifficulty;
                g.m_playStage = m_mainCursor == Extra ? 6 : 0;
                g.m_bPracticeMode = m_mainCursor == Practice;
                g.m_bReplayMode = false;
                m_quitCode = g.m_bPracticeMode ? TITLESCREEN_END_START_PRACTICE :
                    m_mainCursor == Extra ? TITLESCREEN_END_START_EXTRA : TITLESCREEN_END_START_GAME;
                break;
            case Replay: m_quitCode = TITLESCREEN_END_CHOOSE_REPLAY; break;
            case HighScore: m_quitCode = TITLESCREEN_END_VIEW_HIGHSCORE; break;
            case MusicRoom: m_quitCode = TITLESCREEN_END_MUSIC_ROOM; break;
            case Option: m_optionMenu = true; m_optionCursor = Rank; break;
            case Quit: m_quitCode = TITLESCREEN_END_QUIT_GAME; break;
            }
            return;
        }
        if (op::Cancel(key)) {
            m_quitCode = TITLESCREEN_END_QUIT_GAME;
        }
        return;
    }

    // ReC98 th04/op/m_main.cpp:464-558: evaluate Up, Down, Confirm/Right, Left, then Cancel in order.
    if (op::Input::UpKey(key)) {
        Cycle(m_optionCursor, -1, Rank, LeaveOptions);
        op::Sound(1);
    }
    if (op::Input::DownKey(key)) {
        Cycle(m_optionCursor, 1, Rank, LeaveOptions);
        op::Sound(1);
    }
    const auto applyDelta = [&](int delta, bool allowReset) {
        if (m_optionCursor == Reset && !allowReset) return;
        if (m_optionCursor == LeaveOptions) return;
        switch (m_optionCursor) {
        case Rank: Cycle(g.m_initDifficulty, delta, 0, 3); break;
        case Lives: Cycle(g.m_nInitLife, delta, 1, 6); break;
        case Bombs: Cycle(g.m_nInitBomb, delta, 0, 2); break;
        case BGM: Cycle(g.m_bgmMode, delta, 0, 2); g.m_activeSeMode = g.m_seMode; op::PlayCue("OP"); break;
        case SE: Cycle(g.m_seMode, -delta, 0, 2); break; // ReC98 TH04: OC_SE does not reload runtime SE mode.
        case Speed: g.m_turboMode = !g.m_turboMode; break;
        case Reset:
            g.m_initDifficulty = 1;
            g.m_nInitLife = 3;
            g.m_nInitBomb = 2;
            g.m_bgmMode = 2;
            g.m_seMode = 1;
            g.m_activeSeMode = 1;
            g.m_turboMode = true;
            op::PlayCue("OP");
            break;
        }
    };
    if (confirm && m_optionCursor == LeaveOptions) {
        op::Sound(11);
        g.SaveConfig();
        m_optionMenu = false;
        return;
    }
    if (confirm || op::Input::RightKey(key)) applyDelta(1, confirm);
    if (op::Input::LeftKey(key)) applyDelta(-1, false);
    if (op::Cancel(key)) {
        g.SaveConfig();
        m_optionMenu = false;
        return;
    }
}

}
