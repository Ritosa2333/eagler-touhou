#include "TitleScreen.h"
#include "../Practice/Practice.h"
#include "../Practice/PracticePanel.h"
#include "../MusicRoom/MusicRoom.h"

namespace th5w {
namespace {
enum MainRow { MainGame, Extra, Practice, Replay, HighScore, MusicRoom, Option, Quit, MainCount };
enum OptionRow { PageTitle, Rank, Lives, Bombs, BGM, SE, Speed, Language, PlayerPoint,
                 Hitboxes, Smooth, Effects, Aspect, MusicVolume, EffectVolume, Reset, LeaveOptions };
struct OptionPage {
    const char* name;
    std::vector<OptionRow> rows;
};
const OptionPage Pages[] = {
    {"Main", {PageTitle, Rank, Lives, Bombs, Speed, Language, Reset, LeaveOptions}},
    {"Display", {PageTitle, PlayerPoint, Hitboxes, Smooth, Effects,
#ifdef __EMSCRIPTEN__
                 Aspect,
#endif
                 Reset, LeaveOptions}},
    {"Sound", {PageTitle, BGM, SE, MusicVolume, EffectVolume, Reset, LeaveOptions}},
};
int OptionY(int row, OptionRow item)
{
    if (item == Reset) return 340;
    if (item == LeaveOptions) return 360;
    return 216 + row * 20;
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
constexpr int MainY(int row) { return 224 + 20 * row; }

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

// SFT2 words are 96x16. Keep the menu's original proportions and baseline.
struct Letter { char code; int cel, left, width; };
constexpr Letter Letters[] = {
    {'M',3,0,15}, {'a',6,41,9}, {'i',4,52,1}, {'n',6,51,9},
    {'D',17,19,11}, {'s',3,26,9}, {'p',4,36,9}, {'l',7,35,1}, {'y',7,46,10},
    {'S',10,34,11}, {'o',8,39,9}, {'u',3,16,9}, {'d',22,77,9},
    {'L',14,20,10}, {'c',2,42,9}, {'e',2,71,9}, {'P',7,23,11}, {'E',11,28,10},
    {'N',12,21,11}, {'H',2,16,11}, {'t',0,62,6}, {'b',8,61,9}, {'x',1,11,10},
    {'m',8,49,11}, {'f',18,50,6}, {'R',6,29,11}, {'O',4,23,12},
    {'.',10,46,2}, {'T',22,0,13}, {'r',2,62,8},
    // Derive missing letters from matching strokes in the same sheet.
    {'h',6,51,9}, {'C',4,23,12}, {'J',5,45,9}, {'W',3,0,15}, {'V',7,46,10}
};
}

void CTitleScreen::LoadOptionLetters(CCD2CDGFile& sheet, op::Palette& white)
{
    unsigned char source[96 * 16 * 4];
    for (const auto& glyph : Letters) {
        sheet.ExtractImage(source, glyph.cel, white.data());
        auto* image = C2DImage::Create2DImage(glyph.width, 16);
        auto* pixels = image->GetDataPointer();
        for (int y = 0; y < 16; ++y) {
            const int row = glyph.code == 'W' ? 15-y : glyph.code == 'V' ? 1+(y*9/15) : y;
            std::memcpy(pixels + y*glyph.width*4, source + (row*96+glyph.left)*4, glyph.width*4);
        }
        auto pixel = [&](int x, int y, bool on) {
            std::memset(pixels + ((15-y)*glyph.width+x)*4, on ? 255 : 0, 4);
        };
        if (glyph.code == 'h') for (int y=1; y<6; ++y) pixel(0,y,true);
        if (glyph.code == 'C') for (int y=5; y<11; ++y) pixel(11,y,false);
        if (glyph.code == 'J') {
            for (int y=1; y<12; ++y) { pixel(0,y,false); pixel(8,y,true); }
            pixel(8,14,false);
        }
        image->UploadToTexture();
        m_optionLetters[glyph.code] = image;
        m_optionImages.AddImage(image);
    }
}

void CTitleScreen::OptionText(const std::string& text, int center, int y, int color)
{
    const auto width = [&](char c) {
        if (c == ' ') return 4;
        if (c >= '0' && c <= '9') return 12;
        if (c == '%' || c == '<' || c == '>') return 8;
        return m_optionLetters[c]->m_width;
    };
    int length = -1;
    for (char c : text) length += width(c)+1;
    int x = center - length/2;
    const auto* rgb = m_palette.data() + color*3;
    for (char c : text) {
        if (c >= '0' && c <= '9') DrawLabel(c-'0',x+6-48,y,color);
        else if (auto* letter = m_optionLetters[c])
            letter->DrawColorScaled(float(x),float(op::ScreenY(y)),rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f);
        else if (c != ' ') op::Text(std::string(1,c),x,y,m_palette,color);
        x += width(c)+1;
    }
}

namespace {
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
    LoadOptionLetters(sheet, white);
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
    const auto* line=locale::Line(text);
    op::BoldText(text, 624 - (line ? locale::Pixels(line) : int(std::strlen(text))*8), 384, m_palette, Description);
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
    case BGM: Cycle(g.m_bgmMode, delta, 0, 2); g.m_activeSeMode = g.m_seMode; op::PlayCue("OP"); break;
    case SE: Cycle(g.m_seMode, -delta, 0, 2); break;
    case Language: Cycle(o.language, delta, 0, ExtraOptions::LanguageCount - 1); locale::Select(o.language); break;
    case PlayerPoint: o.playerPoint = !o.playerPoint; break;
    case Hitboxes: o.hitboxes = !o.hitboxes; break;
    case Smooth: o.smoothMotion = !o.smoothMotion; break;
    case Aspect: Cycle(o.aspect, delta, 0, 3); o.ApplyAspect(); break;
    case Effects: o.reduceFlashes = !o.reduceFlashes; break;
    case MusicVolume: o.musicVolume = std::clamp(o.musicVolume + 5 * delta, 0, 100); break;
    case EffectVolume: o.effectVolume = std::clamp(o.effectVolume + 5 * delta, 0, 100); break;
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
            o.playerPoint = o.hitboxes = o.smoothMotion = o.reduceFlashes = false;
            o.aspect = 0;
            o.ApplyAspect();
            break;
        case 2:
            g.m_bgmMode = 2;
            g.m_seMode = g.m_activeSeMode = 1;
            o.musicVolume = o.effectVolume = 100;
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
    const auto toggle = [](bool enabled) { return enabled ? "On" : "Off"; };
    for (int row = 0; row < int(page.rows.size()); ++row) {
        const auto item = page.rows[row];
        const bool selected = row == m_optionCursor;
        const int color = selected ? Active : Inactive;
        const int y = OptionY(row, item);
        int description = -1;
        bool centered = false;
        const auto localized = [&](const std::string& text, int center) {
            const auto* rgb=m_palette.data()+color*3;
            locale::Print(text,center-locale::Pixels(text)/2,op::ScreenY(y),rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f,2);
        };
        const auto setting = [&](const char* label, const std::string& value) {
            if (o.language==1) OptionText(label, 272, y, color);
            else localized(label,272);
            if (value == "Off") DrawLabel(28, 320, y, color);
            else if (value == "Normal") DrawLabel(22, 320, y, color);
            else if (value=="Reduced" && o.language!=1) localized(locale::Text(u8"\u51cf\u5f31"),368);
            else OptionText(value, 368, y, color);
        };
        switch (item) {
        case PageTitle: {
            const std::string name = std::string("<  ") + page.name + "  >";
            if (o.language==1) OptionText(name, 320, y, color);
            else {
                const char* names[]={locale::Text(u8"\u5e38\u89c4"),locale::Text(u8"\u663e\u793a"),locale::Text(u8"\u58f0\u97f3")};
                const std::string title=std::string("<  ")+names[m_optionPage]+"  >";
                localized(title,320);
            }
            break;
        }
        case Rank: case Lives: case Bombs: case BGM: case SE: {
            const int values[] = {21 + g.m_initDifficulty, g.m_nInitLife, g.m_nInitBomb,
                g.m_bgmMode ? 24 + g.m_bgmMode : 28, g.m_seMode ? 31 - g.m_seMode : 28};
            const int descriptions[] = {6 + g.m_initDifficulty, 10, 11, 12 + g.m_bgmMode, 15 + g.m_seMode};
            DrawLabel(16 + item - Rank, 224, y, color);
            DrawLabel(values[item - Rank], 320, y, color);
            description = descriptions[item - Rank];
            break;
        }
        case Speed:
            centered = true;
            DrawLabel(g.m_turboMode ? 32 : 33, 272, y, color);
            description = 18 + int(g.m_turboMode);
            break;
        case Language: setting(o.language==1?"Locale":locale::Text(u8"\u8bed\u8a00"), languages[o.language]); break;
        case PlayerPoint: setting(locale::Text(u8"\u5224\u5b9a\u70b9"), toggle(o.playerPoint)); break;
        case Hitboxes: setting(locale::Text(u8"\u78b0\u649e\u7bb1"), toggle(o.hitboxes)); break;
        case Smooth: setting(locale::Text(u8"\u5e73\u6ed1"), toggle(o.smoothMotion)); break;
        case Effects: setting(locale::Text(u8"\u95ea\u70c1"), o.reduceFlashes ? "Reduced" : "Normal"); break;
        case Aspect: {
            const char* modes[]={"16:10", "4:3", "16:9", locale::Text(u8"\u94fa\u6ee1")};
            localized(locale::Text(u8"\u753b\u9762\u6bd4\u4f8b"),272);
            localized(modes[o.aspect],368);
            break;
        }
        case MusicVolume: setting(locale::Text(u8"\u97f3\u4e50\u97f3\u91cf"), std::to_string(o.musicVolume) + "%"); break;
        case EffectVolume: setting(locale::Text(u8"\u97f3\u6548\u97f3\u91cf"), std::to_string(o.effectVolume) + "%"); break;
        case Reset: case LeaveOptions:
            centered = true;
            DrawLabel(item == Reset ? 31 : 15, 272, y, color);
            if (item == LeaveOptions) description = 21;
            break;
        }
        if (selected) {
            DrawCursors(centered ? 256 : 224, centered ? 352 : 384, y);
            if (description >= 0) DrawDescription(MenuDescriptions[description]);
        }
    }
    if (practice::UIReady() && !practice::panel::blocked && !practice::AdvancedOpen()) {
        using namespace practice::panel;
        regions.push_back({216, 0, 208, 480});
        if (!ImGui::IsMouseClicked(0)) return;
        const auto mouse = ImGui::GetIO().MousePos;
#if defined(__EMSCRIPTEN__)
        const int y = int(mouse.y * 5 / 6);
#else
        const int y = int(mouse.y) - 40;
#endif
        for (int row = 0; row < int(page.rows.size()); ++row) {
            if (Bounds{216, OptionY(row, page.rows[row]) - 2, 208, 20}.contains(mouse.x, float(y))) {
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
            case Option: m_optionMenu = true; m_optionPage = 0; m_optionCursor = 1; break;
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
