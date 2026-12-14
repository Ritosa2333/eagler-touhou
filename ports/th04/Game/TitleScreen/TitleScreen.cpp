#include "TitleScreen.h"
#include "../Practice/Practice.h"
#include "../Practice/PracticePanel.h"
#include "../MusicRoom/MusicRoom.h"

namespace th5w {
namespace {
enum MainRow { MainGame, Extra, Practice, Replay, HighScore, MusicRoom, Option, About, Quit, MainCount };
constexpr char SongCode[] = "BADAPPLE";
enum OptionRow { PageTitle, Rank, Lives, Bombs, BGM, SE, Speed, Language, PlayerPoint,
                 Hitboxes, Smooth, Effects, Aspect, StageIntro, BossInfo, MusicVolume, EffectVolume, Reset, LeaveOptions };
struct OptionPage {
    const char* name;
    std::vector<OptionRow> rows;
};
const OptionPage Pages[] = {
    {u8"\u5e38\u89c4", {PageTitle, Rank, Lives, Bombs, Speed, Language, Reset, LeaveOptions}},
    {u8"\u663e\u793a", {PageTitle, PlayerPoint, Hitboxes, Smooth, Effects,
#ifdef __EMSCRIPTEN__
                 Aspect,
#endif
                 StageIntro, BossInfo, Reset, LeaveOptions}},
    {u8"\u58f0\u97f3", {PageTitle, BGM, SE, MusicVolume, EffectVolume, Reset, LeaveOptions}},
};
int OptionY(int row, const OptionPage& page)
{
    const auto item = page.rows[row];
    if (item == Reset) return 298;
    if (item == LeaveOptions) return 318;
    return 168 + row * (page.rows.size() > 9 ? 16 : page.rows.size() > 8 ? 18 : 20);
}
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
constexpr int MainY(int row) { return 156 + 20 * row; }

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
        // SFT2 has no capital A. Use the same single-pixel stroke and cap height.
        if (strip.cel == -1) {
            for (int y = 1; y <= 14; ++y) {
                const int edge = (14-y)*5/13;
                auto* line = pixels + ((15-y)*width+x)*4;
                std::memset(line+edge*4,255,4);
                std::memset(line+(10-edge)*4,255,4);
                if (y==10) std::memset(line+4,255,9*4);
            }
            x += strip.width + 1;
            continue;
        }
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
    if (m_aboutArt) m_aboutArt->Destroy();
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
    m_menuSprites.AddImage(MenuLabel(sheet, white, { // About: Bomb, Quit
        {-1, 0, 11}, {8, 61, 9}, {8, 39, 9}, {5, 45, 9}, {5, 57, 6}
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
    const bool mainMenu = !m_optionMenu && !m_about;
    const bool tab = CGame::s_pCurGame->m_input.GetKeyState(DIK_TAB) != 0;
    if (m_optionMenu && tab && !m_lastTab) TurnPage(1);
    else ParseMenuKey(pressed);
    m_lastTab = tab;
    if (m_quitCode == TITLESCREEN_END_START_GAME || m_quitCode == TITLESCREEN_END_START_EXTRA)
        return 0;
    if (mainMenu && !m_quitCode && m_idleFrame >= 640) {
        m_quitCode = TITLESCREEN_END_DEMO;
        return 0;
    }
    if (held || m_about) m_idleFrame = 0;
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
    if (m_about) {
        DrawAbout();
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
                if (CGame::GVar().m_options.reduceFlashes)
                    for (std::size_t i = 0; i < colors.size(); ++i)
                        colors[i] = (colors[i] + m_palette[i] + 1) / 2;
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
    const auto* line=locale::Line(text);
    op::BoldText(text, 624 - (line ? locale::Pixels(line) : int(std::strlen(text))*8), 384, m_palette, Description);
}

void CTitleScreen::DrawMainMenu()
{
    // SFT2.CD2 and MenuDescriptions use the original six-row ordering.
    constexpr int originalRow[MainCount] = {0, 1, -3, -2, 2, 3, 4, -1, 5};
    for (int row = 0; row < MainCount; ++row) {
        const int color = !MainEnabled(row) ? Locked : row == m_mainCursor ? Active : Inactive;
        const int slot = originalRow[row] < 0 ? m_menuSprites.NImage() + originalRow[row] : 10 + originalRow[row];
        DrawLabel(slot, 272, MainY(row), color);
    }
    DrawCursors(256, 352, MainY(m_mainCursor));
    if (m_mainCursor == Extra && !m_extraUnlocked) {
        const auto* text=locale::Text(u8"据说，About 里藏着一首曲子……");
        locale::Print(text,624-locale::Pixels(text),op::ScreenY(384),1,1,1,2);
    } else if (m_mainCursor == About) {
        const auto* text=locale::Text(u8"\u5173\u4e8e\u672c\u4f5c");
        locale::Print(text,624-locale::Pixels(text),op::ScreenY(384),1,1,1,2);
    } else if (m_mainCursor == Practice)
        DrawDescription("\x97\xfb\x8f\x4b\x83\x82\x81\x5b\x83\x68"); // Practice mode
    else if (m_mainCursor == Replay)
        DrawDescription("\x83\x8a\x83\x76\x83\x8c\x83\x43\x82\xf0\x8d\xc4\x90\xb6\x82\xb5\x82\xdc\x82\xb7");
    else
        DrawDescription(MenuDescriptions[m_mainCursor == MainGame ? 22 + CGame::GVar().m_initDifficulty : originalRow[m_mainCursor]]);
}

void CTitleScreen::AboutLetter(char letter)
{
    auto& g = CGame::GVar();
    if (!m_about || g.m_allStagesUnlocked) return;
    m_songLetters = letter == SongCode[m_songLetters] ? m_songLetters + 1 : int(letter == SongCode[0]);
    if (SongCode[m_songLetters]) return;
    g.m_allStagesUnlocked = true;
    m_extraUnlocked = true;
    g.SaveConfig();
    op::Sound(7);
}

void CTitleScreen::DrawAbout()
{
    const int top=op::ScreenY(0);
    CCommonFunctionGraphic::DrawRectangle(0,top,639,top+399,.086f,.059f,.125f);
    if (m_aboutArt) {
        // The top left quarter of ED04.PI is a complete 320x200 portrait.
        glPushAttrib(GL_SCISSOR_BIT | GL_ENABLE_BIT);
        glEnable(GL_SCISSOR_TEST);
        glScissor(304,CGame::s_pCurGame->m_windowHeight-top-300,320,200);
        m_aboutArt->Draw(304,top+100);
        glPopAttrib();
    }
    const auto line=[&](int y,const char* text,bool bright=false) {
        locale::Print(locale::Text(text),24,top+y,bright?1.f:.87f,bright?1.f:.79f,bright?1.f:.92f);
    };
    locale::Print("ABOUT",24,top+32,1,1,0,2);
    line(64,u8"\u8fd9\u662f\u4e1c\u65b9 Project \u7684\u975e\u5b98\u65b9\u4e8c\u6b21\u521b\u4f5c\u3002",true);
    line(90,u8"\u539f\u4f5c\uff1aZUN",true);
    line(108,u8"\u00a9 ZUN / \u4e0a\u6d77\u7231\u4e3d\u4e1d\u5e7b\u4e50\u56e2");
    line(136,u8"\u8bf7\u4f7f\u7528\u5408\u6cd5\u53d6\u5f97\u7684\u539f\u4f5c\u3002");
    line(154,u8"\u672a\u7ecf\u6388\u6743\uff0c\u8bf7\u52ff\u8f6c\u8f7d");
    line(172,u8"\u6216\u518d\u5206\u53d1\u539f\u4f5c\u8d44\u6e90\u3002");
    line(200,"the-hereafter",true);
    line(218,u8"\u57fa\u4e8e ReC98 \u7684\u7814\u7a76\u5b9e\u73b0\u79fb\u690d");
    line(244,"IxinorTyan",true);
    line(262,u8"\u67e5\u9519\u53ca\u4f18\u5316");
    line(292,u8"\u611f\u8c22\u6e38\u73a9\uff01",true);
    line(310,u8"\u4e5f\u8c22\u8c22\u4f60\u770b\u5230\u8fd9\u91cc\u3002");
    line(352,u8"Esc\uff1a\u8fd4\u56de");
    if (CGame::GVar().m_allStagesUnlocked) {
        locale::Print(u8"♪ BAD APPLE!!",24,top+376,1.f,.81f,.27f,2);
    } else if (m_songLetters) {
        std::string song = u8"♪ ";
        for (int i=0; SongCode[i]; ++i) {
            if (i==3) song += ' ';
            song += i<m_songLetters ? SongCode[i] : '_';
        }
        locale::Print(song,24,top+376,.87f,.79f,.92f);
    } else {
        locale::Print(locale::Text(u8"♪ 还记得第三面的道中曲吗？"),24,top+376,.56f,.53f,.62f);
    }
}

void CTitleScreen::TurnPage(int delta)
{
    Cycle(m_optionPage, delta, 0, int(std::size(Pages)) - 1);
    m_optionCursor = 0;
    op::Sound(1);
}

void CTitleScreen::ChangeOption(int delta, bool confirm)
{
    auto& g = CGame::GVar();
    auto& o = g.m_options;
    switch (Pages[m_optionPage].rows[m_optionCursor]) {
    case PageTitle: TurnPage(delta); break;
    case Rank: Cycle(g.m_initDifficulty, delta, 0, 3); break;
    case Lives: Cycle(g.m_nInitLife, delta, 1, 6); break;
    case Bombs: Cycle(g.m_nInitBomb, delta, 0, 2); break;
    case Speed: g.m_turboMode = !g.m_turboMode; break;
    case BGM: Cycle(g.m_bgmMode, delta, 0, CPMDPlayer::AkyuAvailable()?3:2); g.m_activeSeMode = g.m_seMode; op::PlayCue("OP"); break;
    case SE: Cycle(g.m_seMode, -delta, 0, 2); break;
    case Language: Cycle(o.language, delta, 0, ExtraOptions::LanguageCount - 1); locale::Select(o.language); break;
    case PlayerPoint: o.playerPoint = !o.playerPoint; break;
    case Hitboxes: Cycle(o.hitboxes, delta, ExtraOptions::HitboxesOff, ExtraOptions::HitboxesAll); break;
    case Smooth: o.smoothMotion = !o.smoothMotion; break;
    case BossInfo: o.bossInfo = !o.bossInfo; break;
    case StageIntro: o.stageIntro = !o.stageIntro; break;
    case Aspect: Cycle(o.aspect, delta, 0, 3); o.ApplyAspect(); break;
    case Effects: o.reduceFlashes = !o.reduceFlashes; break;
    case MusicVolume: o.musicVolume = std::clamp(o.musicVolume + 5 * delta, 0, 100); CPMDPlayer::SetVolume(100); break;
    case EffectVolume:
        o.effectVolume = std::clamp(o.effectVolume + 5 * delta, 0, 100);
        CPMDPlayer::SetEffectVolume(o.effectVolume);
        break;
    case Reset:
        if (!confirm) break;
        switch (m_optionPage) {
        case 0:
            g.m_initDifficulty = 1;
            g.m_nInitLife = 3;
            g.m_nInitBomb = 2;
            g.m_turboMode = true;
            o.language = ExtraOptions::Japanese;
            locale::Select(o.language);
            break;
        case 1:
            o.playerPoint = o.smoothMotion = o.reduceFlashes = true;
            o.stageIntro = false;
            o.bossInfo = true;
            o.hitboxes = ExtraOptions::HitboxesOff;
            o.aspect = 0;
            o.ApplyAspect();
            break;
        case 2:
            g.m_bgmMode = 2;
            g.m_seMode = g.m_activeSeMode = 1;
            o.musicVolume = o.effectVolume = 100;
            CPMDPlayer::SetEffectVolume(o.effectVolume);
            op::PlayCue("OP");
            break;
        }
        break;
    case LeaveOptions:
        if (confirm) {
            op::Sound(11);
            g.SaveConfig();
            m_optionMenu = false;
        }
        break;
    }
}

void CTitleScreen::DrawOptionMenu()
{
    const auto& g = CGame::GVar();
    const auto& o = g.m_options;
    const auto& page = Pages[m_optionPage];
    constexpr const char* languages[] = {"JP", "EN", "CN", "TW"};
    using locale::Text;
    const auto toggle = [](bool enabled) { return Text(enabled ? u8"\u5f00\u542f" : u8"\u5173\u95ed"); };
    const char* ranks[]={Text(u8"\u7b80\u5355"),Text(u8"\u666e\u901a"),Text(u8"\u56f0\u96be"),Text(u8"\u75af\u72c2")};
    const char* music[]={Text(u8"\u5173\u95ed"),"FM26","FM86",Text(u8"\u5e7a\u4e50\u56e2")};
    const char* effects[]={Text(u8"\u5173\u95ed"),"FM",Text(u8"\u8702\u9e23\u5668")};
    for (int row = 0; row < int(page.rows.size()); ++row) {
        const auto item = page.rows[row];
        const bool selected = row == m_optionCursor;
        const int color = selected ? Active : Inactive;
        const int y = OptionY(row, page);
        int description = -1;
        bool centered = item==PageTitle;
        const auto localized = [&](const std::string& text, int center) {
            const auto* rgb=m_palette.data()+color*3;
            locale::Print(text,center-locale::Pixels(text)/2,op::ScreenY(y),rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f,2);
        };
        const auto setting = [&](const char* label, const std::string& value) {
            const auto* rgb=m_palette.data()+color*3;
            if (o.language==ExtraOptions::English || o.language==ExtraOptions::Japanese) {
                locale::PrintSmall(label,262,op::ScreenY(y+2),rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f);
                locale::PrintSmall(value,382-locale::Pixels(value)*3/4,op::ScreenY(y+2),rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f);
            } else {
                localized(label,262+locale::Pixels(label)/2);
                localized(value,382-locale::Pixels(value)/2);
            }
        };
        switch (item) {
        case PageTitle:
            localized(std::string("< ")+Text(page.name)+" >",320);
            break;
        case Rank: setting(Text(u8"\u96be\u5ea6"),ranks[g.m_initDifficulty]); description=6+g.m_initDifficulty; break;
        case Lives: setting(Text(u8"\u6b8b\u673a"),std::to_string(g.m_nInitLife)); description=10; break;
        case Bombs: setting(Text(u8"\u70b8\u5f39"),std::to_string(g.m_nInitBomb)); description=11; break;
        case BGM:
            setting(Text(u8"\u80cc\u666f\u97f3\u4e50"),music[g.m_bgmMode]);
            if(g.m_bgmMode!=3) description=12+g.m_bgmMode;
            break;
        case SE: setting(Text(u8"\u97f3\u6548"),effects[g.m_seMode]); description=15+g.m_seMode; break;
        case Speed:
            setting(Text(u8"\u6e38\u620f\u901f\u5ea6"),Text(g.m_turboMode ? u8"\u6807\u51c6" : u8"\u6162\u901f"));
            description=18+int(g.m_turboMode);
            break;
        case Language: setting("Language",languages[o.language]); break;
        case PlayerPoint: setting(Text(u8"\u5224\u5b9a\u70b9"),toggle(o.playerPoint)); break;
        case Hitboxes: {
            const char* mode = o.hitboxes == ExtraOptions::HitboxesAll ? u8"\u5168\u90e8" :
                               o.hitboxes == ExtraOptions::HitboxesSelf ? u8"\u4ec5\u81ea\u673a" : u8"\u5173\u95ed";
            setting(Text(u8"\u78b0\u649e\u7bb1"),Text(mode));
            break;
        }
        case Smooth: setting(Text(u8"\u5e73\u6ed1"),toggle(o.smoothMotion)); break;
        case BossInfo: setting(Text(u8"Boss \u4fe1\u606f"),toggle(o.bossInfo)); break;
        case StageIntro: setting(Text(u8"\u5173\u5361\u5f00\u573a"),toggle(o.stageIntro)); break;
        case Effects: setting(Text(u8"\u95ea\u70c1"),Text(o.reduceFlashes ? u8"\u51cf\u5f31" : u8"\u6b63\u5e38")); break;
        case Aspect: {
            const char* modes[]={"16:10","4:3","16:9",Text(u8"\u94fa\u6ee1")};
            setting(Text(u8"\u753b\u9762\u6bd4\u4f8b"),modes[o.aspect]);
            break;
        }
        case MusicVolume: setting(Text(u8"\u97f3\u4e50\u97f3\u91cf"),std::to_string(o.musicVolume)+"%"); break;
        case EffectVolume: setting(Text(u8"\u97f3\u6548\u97f3\u91cf"),std::to_string(o.effectVolume)+"%"); break;
        case Reset: case LeaveOptions:
            centered=true;
            localized(Text(item==Reset ? u8"\u91cd\u7f6e" : u8"\u8fd4\u56de"),320);
            description=item==Reset ? 20 : 21;
            break;
        }
        if (selected) {
            DrawCursors(centered ? 256 : 250, centered ? 352 : 362, y);
            if (description >= 0) DrawDescription(MenuDescriptions[description]);
        }
    }
    if (practice::UIReady() && !practice::panel::blocked && !practice::AdvancedOpen()) {
        using namespace practice::panel;
        regions.push_back({250, 0, 144, 480});
        if (!ImGui::IsMouseClicked(0)) return;
        const auto mouse = ImGui::GetIO().MousePos;
#if defined(__EMSCRIPTEN__)
        const int y = int(mouse.y * 5 / 6);
#else
        const int y = int(mouse.y) - 40;
#endif
        for (int row = 0; row < int(page.rows.size()); ++row) {
            const int top = OptionY(row, page);
            const int height = row+1 < int(page.rows.size()) ? std::min(20,OptionY(row+1,page)-top) : 20;
            if (Bounds{250, top - 2, 144, height}.contains(mouse.x, float(y))) {
                m_optionCursor = row;
                ChangeOption(mouse.x < 320 ? -1 : 1, true);
                break;
            }
        }
    }
}

void CTitleScreen::ParseMenuKey(unsigned short key)
{
    auto& g = CGame::GVar();
    const bool confirm = op::Confirm(key);
    if (m_about) {
        if (confirm || op::Cancel(key) || op::Input::XKey(key)) {
            m_about=false;
            op::Sound(1);
        }
        return;
    }
    if (!m_optionMenu) {
        if (m_rPressed) {
            op::Sound(11);
            m_quitCode = TITLESCREEN_END_CHOOSE_REPLAY;
            return;
        }
        // ReC98 th04/op/m_main.cpp:283-299,367-420: evaluate Up and Down independently, then confirm, then cancel.
        if (op::Input::UpKey(key)) {
            do { Cycle(m_mainCursor, -1, MainGame, Quit); } while (m_mainCursor != Extra && !MainEnabled(m_mainCursor));
            op::Sound(1);
        }
        if (op::Input::DownKey(key)) {
            do { Cycle(m_mainCursor, 1, MainGame, Quit); } while (m_mainCursor != Extra && !MainEnabled(m_mainCursor));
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
            case Option: m_optionMenu = true; m_optionPage = 0; m_optionCursor = 1; break;
            case About:
                if (!m_aboutArt) {
                    op::IndexedPI art;
                    op::Palette palette{};
                    if (art.Load(CGame::s_pCurGame->m_th5Dat1,"ED04.PI",palette))
                        m_aboutArt=art.Image(palette);
                }
                m_songLetters=0;
                m_about=true;
                break;
            case Quit: m_quitCode = TITLESCREEN_END_QUIT_GAME; break;
            }
            return;
        }
        if (op::Cancel(key)) {
            m_quitCode = TITLESCREEN_END_QUIT_GAME;
        }
        return;
    }

    const int step = int(op::Input::DownKey(key)) - int(op::Input::UpKey(key));
    if (step) {
        Cycle(m_optionCursor, step, 0, int(Pages[m_optionPage].rows.size()) - 1);
        op::Sound(1);
    }
    if (op::Cancel(key) || op::Input::XKey(key)) {
        g.SaveConfig();
        m_optionMenu = false;
    } else if (confirm || op::Input::RightKey(key)) ChangeOption(1, confirm);
    else if (op::Input::LeftKey(key)) ChangeOption(-1, false);
}

}
