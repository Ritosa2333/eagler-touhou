#include "SelectCharaScreen.h"
#include "../Practice/Practice.h"
#include "../Stage/Stage.h"

namespace th5w {
namespace {
constexpr int PortraitW = 256, PortraitH = 244;
constexpr int Selected = 15, Inactive = 3, BoxColor = 2, Shadow = 1;

bool LoadPortraits(Cth5DatFile& dat, op::Palette& palette, C2DImageArray& portraits, C2DImageArray& dark)
{
    constexpr int headerSize = 16, planeSize = PortraitW * PortraitH / 8;
    const int id = dat.GetChildFileIndex("SL.CD2");
    if (id < 0 || dat.GetChildFileLength(id) < headerSize) return false;
    const auto* data = dat.GetChildFileContentPointer(id);
    if (data[11] > 1 || data[10] != 2) return false;
    const int alpha = data[11];
    if (dat.GetChildFileLength(id) < headerSize + 2 * (4 + alpha) * planeSize) return false;

    // cdg_load_all_noalpha consumes any alpha planes but never uses them.
    std::vector<unsigned char> opaque(headerSize + 2 * 4 * planeSize);
    std::copy_n(data, headerSize, opaque.data());
    opaque[11] = 0;
    for (int i = 0; i < 2; ++i)
        std::copy_n(data + headerSize + (i * (4 + alpha) + alpha) * planeSize,
                    4 * planeSize, opaque.data() + headerSize + i * 4 * planeSize);
    CCD2CDGFile cdg(opaque.data(), int(opaque.size()));
    if (!cdg.m_bValidFormat || cdg.GetWidth() != PortraitW || cdg.GetHeight() != PortraitH) return false;

    for (int i = 0; i < 2; ++i) {
        auto* normal = C2DImage::Create2DImage(PortraitW, PortraitH);
        auto* shaded = C2DImage::Create2DImage(PortraitW, PortraitH);
        portraits.AddImage(normal);
        dark.AddImage(shaded);
        if (!normal || !shaded || !cdg.ExtractImage(normal->GetDataPointer(), i, palette.data())) return false;
        auto* pixels = shaded->GetDataPointer();
        std::copy_n(normal->GetDataPointer(), PortraitW * PortraitH * 4, pixels);
        for (int y = 0; y < PortraitH; ++y)
            for (int x = (PortraitH - 1 - y) & 1; x < PortraitW; x += 2)
                std::copy_n(palette.data() + Shadow * 3, 3, pixels + (y * PortraitW + x) * 4);
        if (!normal->UploadToTexture() || !shaded->UploadToTexture()) return false;
    }
    return true;
}

void RoundedBox(int x, int y, int w, int h, const op::Palette& palette, int color)
{
    // Integer circle rasterization in master.lib/grcg_round_boxfill.asm, r=8.
    static constexpr int inset[] = {6, 4, 3, 2, 1, 1, 0, 0};
    constexpr int radius = int(sizeof(inset) / sizeof(inset[0]));
    for (int i = 0; i < radius; ++i) {
        op::Box(x + inset[i], y + i, w - 2 * inset[i], 1, palette, color);
        op::Box(x + inset[i], y + h - 1 - i, w - 2 * inset[i], 1, palette, color);
    }
    op::Box(x, y + radius, w, h - 2 * radius, palette, color);
}

void TitleBox(int x, int y, int w, int h, const op::Palette& palette)
{
    RoundedBox(x + 8, y + 8, w, h, palette, Shadow);
    RoundedBox(x, y, w, h, palette, BoxColor);
}
}

CSelectCharaScreen::~CSelectCharaScreen()
{
    if (m_background) m_background->Destroy();
}

void CSelectCharaScreen::Initialize()
{
    auto& dat = CGame::s_pCurGame->m_th5Dat1;
    op::IndexedPI background;
    if (background.Load(dat, "SLB1.PI", m_palette)) m_background = background.Image(m_palette);
    if (!m_background || !LoadPortraits(dat, m_palette, m_portraits, m_darkPortraits)) {
        m_quitCode = SELECTCHARASCREEN_END_BACK;
        return;
    }
    m_chara = CharaAvailable(0) ? 0 : 1;
    m_lastKey = op::MenuKeys();
    for (int i=0;i<CStage::localPlayers;++i)
        m_choices[i]={m_chara,ShotAvailable(m_chara,0)?0:1,i?CStage::localInput[i]:m_lastKey,false};
}

bool CSelectCharaScreen::ShotAvailable(int chara, int shot) const
{
    const auto& g = CGame::GVar();
    return g.m_playDifficulty != 4 || g.ExtraUnlocked(chara, shot);
}

bool CSelectCharaScreen::CharaAvailable(int chara) const
{
    return ShotAvailable(chara, 0) || ShotAvailable(chara, 1);
}

int CSelectCharaScreen::Step()
{
    // sync_pages_and_delay() blocks input sampling. Finish the original
    // sample's confirm/cancel checks after both page waits.
    if (m_syncDelay > 0) {
        if (--m_syncDelay == 0) ParseKey(m_afterSyncKey);
        return 0;
    }
    const auto held = op::MenuKeys();
    const auto pressed = static_cast<unsigned short>(m_lastKey ? 0 : held);
    m_lastKey = held;
    if (m_quitCode) {
        m_fade = (std::max)(0, m_fade - 6);
        return m_fade ? 0 : m_quitCode;
    }
    if (m_fade < 100) {
        m_fade = (std::min)(100, m_fade + 6);
    } else if (m_practiceSetup) {
        ++m_practiceAge;
    } else if (m_flash) {
        m_flash = (std::max)(0, m_flash - 6); // palette_white_in(1)

    } else {
        if (CStage::localPlayers>1) StepCoop(held);
        else ParseKey(pressed);
    }
    return 0;
}

void CSelectCharaScreen::StepCoop(unsigned short held)
{
    bool ready=true;
    for (int i=0;i<CStage::localPlayers;++i) {
        auto& c=m_choices[i];
        const auto input=i?CStage::localInput[i]:held;
        const unsigned short key=input & ~c.held;
        c.held=input;
        if (!i && op::Cancel(key)) {
            m_quitCode=SELECTCHARASCREEN_END_BACK;
            return;
        }
        if (op::Input::XKey(key)) {
            c.ready=false;
        } else if (!c.ready) {
            if ((key&12) && CharaAvailable(1-c.role)) {
                c.role=1-c.role;
                if (!ShotAvailable(c.role,c.shot)) c.shot=1-c.shot;
                op::Sound(1);
            }
            if ((key&3) && ShotAvailable(c.role,1-c.shot)) {
                c.shot=1-c.shot;
                op::Sound(1);
            }
            if (op::Confirm(key)) {
                c.ready=true;
                op::Sound(11);
            }
        }
        ready &= c.ready;
    }
    if (!ready) return;
    m_chara=m_choices[0].role;
    m_shot=m_choices[0].shot;
    for (int i=1;i<CStage::localPlayers;++i)
        CGame::GVar().coopStyle[i]=2*m_choices[i].role+m_choices[i].shot;
    StartGame();
}

void CSelectCharaScreen::StartGame()
{
    auto& g=CGame::GVar();
    g.m_playChara=m_chara;
    g.m_playShotType=m_shot;
    m_flash=m_syncDelay=0;
    if (g.m_bPracticeMode) {
        m_practiceSetup=true;
        m_practiceAge=0;
        practice::OpenSetup(0);
        return;
    }
    g.OnBeginGame();
    m_quitCode=SELECTCHARASCREEN_END_SELECTED_CHARA;
}

void CSelectCharaScreen::ParseKey(unsigned short key)
{
    // ReC98 th04/m_char.cpp:490-545: process direction first, then confirm (returning early), then cancel.
    if (!m_chooseShot) {
        if (op::Input::LeftKey(key) || op::Input::RightKey(key)) {
            if (CharaAvailable(1 - m_chara)) m_chara = 1 - m_chara;
            op::Sound(1);
            m_syncDelay = 2;
            m_afterSyncKey = key & ~0x0f;
            return;
        }
        if (op::Confirm(key) && CharaAvailable(m_chara)) {
            op::Sound(11);
            m_shot = ShotAvailable(m_chara, 0) ? 0 : 1;
            m_chooseShot = true;
            m_flash = 100;
            m_syncDelay = 0;
            return;
        }
        if (op::Cancel(key)) {
            m_flash = 0;
            m_syncDelay = 0;
            m_quitCode = SELECTCHARASCREEN_END_BACK;
        }
    } else {
        if (op::Input::UpKey(key) || op::Input::DownKey(key)) {
            if (ShotAvailable(m_chara, 1 - m_shot)) m_shot = 1 - m_shot;
            op::Sound(1);
            m_syncDelay = 2;
            m_afterSyncKey = key & ~0x0f;
            return;
        }
        if (op::Confirm(key) && ShotAvailable(m_chara, m_shot)) {
            op::Sound(11);
            StartGame();
            return;
        }
        if (op::Cancel(key)) {
            m_flash = 0;
            m_syncDelay = 0;
            m_chooseShot = false;
            m_fade = 0;
        }
    }
}

void CSelectCharaScreen::DrawPortrait(int chara, int x, int y, bool selected)
{
    if (selected) {
        op::Box(x + PortraitW, y + 8, 8, PortraitH - 8, m_palette, Shadow);
        op::Box(x + 8, y + PortraitH, PortraitW, 8, m_palette, Shadow);
    }
    auto* image = (selected ? m_portraits : m_darkPortraits).GetImagePtr(chara);
    if (image) image->Draw(float(x), float(op::ScreenY(y)));
}

void CSelectCharaScreen::DrawCharacters()
{
    // th04/shiftjis/m_char.cpp, byte-for-byte CP932 (including alignment spaces).
    static constexpr const char* names[] = {
        "\x81\x40\x94\x8e\x97\xed\xe8\xcb\x96\xb2\x81\x69\x9b\xde\x8f\x97\x82\xb3\x82\xf1\x81\x6a\x20",
        "\x20\x96\xb6\x89\x4a\x96\x82\x97\x9d\x8d\xb9\x81\x69\x96\x82\x96\x40\x8e\x67\x82\xa2\x81\x6a"
    };
    static constexpr const char* roles[] = {
        "\x20\x20\x20\x20\x20\x8d\x4c\x94\xcd\x88\xcd\x8d\x55\x8c\x82\x8c\x5e\x81\x40\x20\x20\x20\x20",
        "\x20\x20\x20\x20\x20\x8d\x55\x8c\x82\x97\xcd\x8f\x64\x8e\x8b\x8c\x5e\x20\x20\x20\x20\x20\x20"
    };
    for (int i = 0; i < 2; ++i) {
        bool raised = i == m_chara;
        if (CStage::localPlayers>1) {
            constexpr float ink[][3]={{1,.4f,.5f},{.4f,.8f,1},{.4f,1,.5f}};
            raised=false;
            int copies=0;
            for (int p=0;p<CStage::localPlayers;++p) {
                const auto& c=m_choices[p];
                if (c.role!=i) continue;
                raised=true;
                const int x=168+i*288+(2*p+1-CStage::localPlayers)*40;
                RoundedBox(x-34,10,68,24,m_palette,BoxColor);
                constexpr float marisa[]={1,.45f,1};
                const auto color=i && !copies ? marisa : ink[copies];
                ++copies;
                locale::Print("P"+std::to_string(p+1)+(c.shot?" B":" A"),x-16,op::ScreenY(14),color[0],color[1],color[2]);
                if (c.ready) op::Box(x-25,31,50,2,m_palette,Selected);
            }
        }
        DrawPortrait(i, 48 + i * 288 - (raised ? 8 : 0), raised ? 44 : 52, raised);
        const int x = 80 + i * 288;
        TitleBox(x, 312, 193, 65, m_palette);
        op::CenteredText(names[i], x + 96, 320, m_palette, raised ? Selected : Inactive);
        op::CenteredText(roles[i], x + 96, 352, m_palette, raised ? Selected : Inactive);
    }
}

void CSelectCharaScreen::DrawShots()
{
    static constexpr const char* shots[2][2] = {
        {"\x81\x40\x20\x20\x83\x54\x81\x5b\x83\x60\x83\x56\x83\x87\x83\x62\x83\x67\x81\x40\x20\x20",
         "\x20\x20\x20\x20\x83\x8f\x83\x43\x83\x68\x83\x56\x83\x87\x83\x62\x83\x67\x20\x20\x20\x20"},
        {"\x83\x43\x83\x8a\x83\x85\x81\x5b\x83\x57\x83\x87\x83\x93\x83\x8c\x81\x5b\x83\x55\x81\x5b",
         "\x20\x20\x20\x83\x89\x83\x73\x83\x62\x83\x68\x83\x56\x83\x87\x83\x62\x83\x67\x20\x20\x20"},
    };
    if (m_practiceSetup) {
        DrawPortrait(m_chara, 12, 48, true);
        TitleBox(40, 308, 193, 32, m_palette);
        op::CenteredText(shots[m_chara][m_shot], 136, 316, m_palette, Selected);
        return;
    }
    DrawPortrait(m_chara, 184, 44, true);
    // The two shot shadows are one pixel narrower than their foregrounds.
    RoundedBox(328, 320, 192, 24, m_palette, Shadow);
    RoundedBox(328, 344, 192, 24, m_palette, Shadow);
    RoundedBox(136, 320, 192, 24, m_palette, Shadow);
    RoundedBox(320, 312, 193, 24, m_palette, BoxColor);
    RoundedBox(320, 336, 193, 24, m_palette, BoxColor);
    RoundedBox(128, 312, 192, 24, m_palette, BoxColor);
    op::CenteredText("\x83\x54\x83\x75\x83\x45\x83\x46\x83\x7c\x83\x93\x82\xcc\x91\x49\x91\xf0", 224, 316, m_palette, Inactive);
    for (int i = 0; i < 2; ++i) {
        const int y = 312 + 24 * i;
        const auto& g = CGame::GVar();
        const auto clear = g.m_clearFlags[m_chara][g.m_playDifficulty] & (1 << i);
        op::CenteredText(shots[m_chara][i], 416, y + 4, m_palette, i == m_shot ? Selected : Inactive);
        // Native normal-weight fullwidth star straddles the box edge at x=312.
        if (clear) op::Text("\x81\x99", 312, y + 4, m_palette, Selected);
    }
}

void CSelectCharaScreen::Draw()
{
    glClearColor(0, 0, 0, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    if (!m_background) return;
    glEnable(GL_SCISSOR_TEST);
    glScissor(0, 40, 640, 400);
    m_background->Draw(0, op::ScreenY(0));
    if (m_chooseShot || m_practiceSetup) DrawShots();
    else DrawCharacters();
    if (m_practiceSetup && !m_quitCode) {
        const int action = practice::DrawSetup(m_practiceAge);
        if (action == 1 && practice::StartSetup()) {
            op::Sound(11);
            m_practiceSetup = false;
            m_quitCode = SELECTCHARASCREEN_END_SELECTED_CHARA;
        } else if (action == 2) {
            m_practiceSetup = false;
            for (auto& c:m_choices) c.ready=false;
        }
    }
    CCommonFunctionGraphic::ScreenFade(float(m_flash ? 100 + m_flash : m_fade));
    glDisable(GL_SCISSOR_TEST);
}

}
