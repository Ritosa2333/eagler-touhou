#include "MusicRoom.h"
#include "MusicTracks.h"
#include "../Practice/Practice.h"
#include "../Practice/PracticePanel.h"

namespace th5w {
namespace {
constexpr char CommentFile[] = "_MUSIC.TXT";
constexpr int QuitRow = MusicTrackCount + 1; // The line at MusicTrackCount is blank.
constexpr int TrackY(int row) { return 8 + 16 * row; }
constexpr int Selected = 3, Unselected = 5, CommentColor = 7;
constexpr int ControlY=376, PreviewX=320, SourceX=408;
int LastTrack = 0; // ReC98's track_playing survives re-entering this menu.
// ReC98 th02/op/m_music.cpp:362,383: polygon state and master.lib PRNG persist across entries.
bool PersistentPolygonsReady = false;
unsigned PersistentRandomState = 1;
struct PersistentPolygon { int x, y16, vx, vy16, angle, turn; };
std::array<PersistentPolygon, 16> PersistentPolygons{};
}

void CMusicRoom::BeginOP()
{
    // OP has its own master.lib seed (rand[data].asm), independent of
    // resident->rand. Recreating SCOREDAT encodes ten sections with two
    // irand() keys each before the music room can be entered.
    PersistentRandomState = 1;
    PersistentPolygonsReady = false;
    LastTrack = 0;
    for (const auto& ranks : CGame::GVar().m_scoreSegmentValid)
        for (bool valid : ranks) if (!valid) {
            for (int i=0; i<20; ++i) Random();
            return;
        }
}

CMusicRoom::~CMusicRoom()
{
    if (m_background) m_background->Destroy();
    if (m_polygonBackground) m_polygonBackground->Destroy();
}

bool CMusicRoom::Available()
{
    if (!CGame::s_pCurGame) return false;
    auto& dat = CGame::s_pCurGame->m_th5Dat1;
    const int id = dat.GetChildFileIndex(CommentFile);
    return dat.GetChildFileIndex("MUSIC.PI") >= 0 && id >= 0 &&
           dat.GetChildFileLength(id) >= MusicTrackCount * CommentLines * CommentStride;
}

bool CMusicRoom::Initialize()
{
    if (!Available()) return false;
    op::IndexedPI background;
    if (!background.Load(CGame::s_pCurGame->m_th5Dat1, "MUSIC.PI", m_palette)) return false;
    m_background = background.Image(m_palette);
    m_polygonBackground = background.Image(m_palette, 1); // Set the B-plane bit only.
    if (!m_background || !m_polygonBackground) return false;
    if (!PersistentPolygonsReady) {
        for (int i = 0; i < int(m_polygons.size()); ++i) {
            ResetPolygon(m_polygons[i], true);
            PersistentPolygons[i] = {m_polygons[i].x, m_polygons[i].y16, m_polygons[i].vx,
                                     m_polygons[i].vy16, m_polygons[i].angle, m_polygons[i].turn};
        }
        PersistentPolygonsReady = true;
    } else {
        for (int i = 0; i < int(m_polygons.size()); ++i)
            m_polygons[i] = {PersistentPolygons[i].x, PersistentPolygons[i].y16, PersistentPolygons[i].vx,
                             PersistentPolygons[i].vy16, PersistentPolygons[i].angle, PersistentPolygons[i].turn};
    }
    m_lastKey = op::MenuKeys();
    CGame::s_pCurGame->m_fpsLimit = 56;
    m_selection = LastTrack;
    m_preview = LastTrack == 0 && CGame::GVar().m_bgmMode != 0;
    m_commentFadeStep = 8; // Direct show on entry; fade-in plays only on track switch.
    LoadComment(LastTrack); // Entry keeps the current OP BGM; no song reload.
    return true;
}

void CMusicRoom::LoadComment(int track)
{
    auto& dat = CGame::s_pCurGame->m_th5Dat1;
    const auto* block = reinterpret_cast<const char*>(dat.GetChildFileContentPointer(dat.GetChildFileIndex(CommentFile)))
                        + track * CommentLines * CommentStride;
    for (int i = 0; i < CommentLines; ++i) {
        const char* line = block + i * CommentStride;
        auto& text = m_comment[i];
        text.clear();
        if (i == 0 || *line != ';') {
            const char* end = std::find(line, line + CommentStride - 2, '\0');
            while (end > line && end[-1] == ' ') --end;
            text.assign(line, end);
        }
    }
}

void CMusicRoom::StartTrackSwitch(int track)
{
    // ReC98 th02/op/m_music.cpp:956-982: request KAJA_SONG_FADE(32), run the
    // 4-stage comment fade-in, then load and play the new track.
    LastTrack = track;
    LoadComment(track);
    m_preview = CGame::GVar().m_bgmMode!=0;
    if (CGame::GVar().m_bgmMode) CPMDPlayer::FadeOut(32);
    m_pendingTrack = track;
    m_commentFadeStep = 0;
}

void CMusicRoom::Play(int track)
{
    LastTrack = track;
    auto& dat = CGame::s_pCurGame->m_th5Dat1;
    m_playFailed = false;
    const int mode = CGame::GVar().m_bgmMode;
    if (!mode) {
        CPMDPlayer::UnloadPMDData();
        return;
    }
    const std::string name = std::string(MusicTracks[track].stem) + (mode == 1 ? ".M26" : ".M86");
    const int id = dat.GetChildFileIndex(name.c_str());
    if (id < 0 || !CPMDPlayer::LoadPMDData(dat.GetChildFileContentPointer(id), dat.GetChildFileLength(id),MusicTracks[track].stem)) {
        CPMDPlayer::Pause();
        m_playFailed = true;
        return;
    }
#ifdef __EMSCRIPTEN__
    web::MusicRoomTrack(name.c_str(), MusicTracks[track].title);
#endif
    CPMDPlayer::SetVolume(100);
    CPMDPlayer::Play();
}

void CMusicRoom::Input(unsigned short held)
{
    const auto key = static_cast<unsigned short>(m_lastKey ? 0 : held);
    m_lastKey = held;
    const auto& input=CGame::s_pCurGame->m_input;
    const bool f4=input.GetKeyState(DIK_F4)!=0, f5=input.GetKeyState(DIK_F5)!=0;
    bool previous=op::Input::LeftKey(key);
    bool cycle=(f5 && !m_lastF5) || op::Input::RightKey(key) || previous;
    bool preview=f4 && !m_lastF4;
    if (practice::UIReady() && !practice::AdvancedOpen() && !practice::panel::blocked && ImGui::IsMouseClicked(0)) {
        const auto mouse=ImGui::GetIO().MousePos;
#if defined(__EMSCRIPTEN__)
        const float y=mouse.y*5/6;
#else
        const float y=mouse.y-40;
#endif
        if (y>=ControlY-6 && y<400 && mouse.x>=PreviewX-4 && mouse.x<632) {
            if (mouse.x<SourceX-4) preview=true;
            else {
                cycle=true;
                previous=mouse.x>=SourceX+26 && mouse.x<SourceX+42;
            }
        }
    }
    m_lastF4=f4;
    m_lastF5=f5;
    auto& g=CGame::GVar();
    if (cycle) {
        const int last=CPMDPlayer::AkyuAvailable()?3:2;
        if (previous) g.m_bgmMode=g.m_bgmMode<=1?last:g.m_bgmMode-1;
        else g.m_bgmMode=g.m_bgmMode==last?1:g.m_bgmMode+1;
        g.SaveConfig();
        StartTrackSwitch(m_selection==QuitRow?LastTrack:m_selection);
        return;
    }
    if (preview && m_selection!=QuitRow) {
        if (m_preview && m_selection==LastTrack) {
            CPMDPlayer::UnloadPMDData();
            m_preview=false;
        } else StartTrackSwitch(m_selection);
        return;
    }
    // ReC98 th02/op/m_music.cpp:857-1008: evaluate Up, Down, Confirm, Cancel sequentially.
    if (op::Input::UpKey(key)) {
        m_selection = m_selection == 0 ? QuitRow : m_selection == QuitRow ? MusicTrackCount - 1 : m_selection - 1;
    }
    if (op::Input::DownKey(key)) {
        m_selection = m_selection == QuitRow ? 0 : m_selection == MusicTrackCount - 1 ? QuitRow : m_selection + 1;
    }
    if (op::Confirm(key)) {
        if (m_selection == QuitRow) m_quit = true;
        else StartTrackSwitch(m_selection);
    }
    if (op::Cancel(key)) {
        m_quit = true;
    }
}

unsigned CMusicRoom::Random()
{
    // ReC98 libs/master.lib/random.asm:47: master.lib 15-bit LCG (0x015A4E35, +1).
    PersistentRandomState = PersistentRandomState * 0x015A4E35u + 1u;
    return (PersistentRandomState >> 16) & 0x7FFFu;
}

void CMusicRoom::ResetPolygon(Polygon& p, bool initial)
{
    p.x = int(Random() % 640);
    p.y16 = initial ? int(Random() % (400 * 16)) : -100 * 16;
    p.vx = initial ? 4 - int(Random() & 7) : 8 - int(Random() & 15);
    if (!p.vx) p.vx = 1;
    p.vy16 = 16 * (2 + int(Random() & 3));
    p.angle = int(Random() & 255);
    p.turn = 4 - int(Random() & 7);
    if (!p.turn) p.turn = 4;
}

int CMusicRoom::Step()
{
    const auto held = op::MenuKeys();
    // Native exit keeps animating until the exit key has been released.
    if (m_quit && (m_fade < 100 || !held)) {
        if (!m_exitFadeRequested) {
            // ReC98 th02/op/m_music.cpp:1020-1040: request KAJA_SONG_FADE(16) on exit after key release.
            m_exitFadeRequested = true;
            if (CGame::GVar().m_bgmMode) CPMDPlayer::FadeOut(16);
        }
        m_fade = (std::max)(0, m_fade - 6); // palette_black_out(1)
        if (m_fade) return 0;
        // SchemeSwitcher returns through Initialize(false, 5, true), which
        // restores OP once. Do not restart it a second time here.
        return 1;
    }
    if (!m_quit && m_commentFadeStep >= 8) Input(held);
    else if (m_commentFadeStep < 8) {
        ++m_commentFadeStep;
        if (m_commentFadeStep >= 8 && m_pendingTrack >= 0) {
            const int track = m_pendingTrack;
            m_pendingTrack = -1;
            Play(track);
        }
    }
    for (int i = 0; i < int(m_polygons.size()); ++i) {
        auto& p = m_polygons[i];
        p.x += p.vx;
        p.y16 += p.vy16;
        p.angle = (p.angle + p.turn) & 255;
        if (p.x <= 0 || p.x >= 639) p.vx = -p.vx;
        if (p.y16 >= 500 * 16) ResetPolygon(p, false);
        PersistentPolygons[i] = {p.x, p.y16, p.vx, p.vy16, p.angle, p.turn};
    }
    return 0;
}

void CMusicRoom::DrawPolygons()
{
    const int w = m_polygonBackground->m_width, h = m_polygonBackground->m_height;
    int tw = 1, th = 1;
    while (tw < w) tw *= 2;
    while (th < h) th *= 2;
    glEnable(GL_TEXTURE_2D);
    glBindTexture(GL_TEXTURE_2D, m_polygonBackground->GetTexID());
    glTexEnvf(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_MODULATE);
    glDisable(GL_DEPTH_TEST);
    glDisable(GL_BLEND);
    glMatrixMode(GL_PROJECTION);
    glPushMatrix();
    glLoadIdentity();
    glOrtho(0, 640, 480, 0, -1, 1);
    glMatrixMode(GL_MODELVIEW);
    glPushMatrix();
    glLoadIdentity();
    glEnable(GL_SCISSOR_TEST);
    glScissor(0, 40, 640, 400);
    glColor4f(1, 1, 1, 1);
    for (int i = 0; i < int(m_polygons.size()); ++i) {
        const auto& p = m_polygons[i];
        const int vertices = 3 + i / 4;
        const int radius = 64 + (i & 3) * 16;
        glBegin(GL_POLYGON);
        for (int j = 0; j < vertices; ++j) {
            const int angle = (j * 256 / vertices + p.angle) & 255;
            const float x = float(p.x + ((radius * op::Sine8(angle + 64)) >> 8));
            const float y = float((p.y16 >> 4) + ((radius * op::Sine8(angle)) >> 8));
            glTexCoord2f(x / tw, (h - y) / th);
            glVertex2f(x, y + op::ScreenY(0));
        }
        glEnd();
    }
    glDisable(GL_SCISSOR_TEST);
    glPopMatrix();
    glMatrixMode(GL_PROJECTION);
    glPopMatrix();
    glMatrixMode(GL_MODELVIEW);
}

void CMusicRoom::Draw()
{
    glClearColor(0, 0, 0, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    if (!m_background || !m_polygonBackground) return;
    m_background->Draw(0, op::ScreenY(0));
    DrawPolygons();
    glEnable(GL_SCISSOR_TEST);
    glScissor(0, 40, 640, 400);
    // Verified MUSIC.PI DAC colors: 3=#FFF, 5=#BBF, 7=#FCF. TH04
    // highlights the cursor selection, NOT the playing track, with no box,
    // shadow, yellow/green replacement, or reverse-video attribute.
    for (int i = 0; i < MusicTrackCount; ++i)
        if(auto* title=locale::Line("T"+std::to_string(i))){
            const auto* rgb=m_palette.data()+(i==m_selection?Selected:Unselected)*3;
            locale::Print("No."+std::to_string(i+1)+" "+title,16,op::ScreenY(TrackY(i)),rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f,2);
        }else op::BoldText(MusicTracks[i].title,16,TrackY(i),m_palette,i==m_selection?Selected:Unselected);
    op::BoldText(MusicQuit, 16, TrackY(QuitRow), m_palette, m_selection == QuitRow ? Selected : Unselected);
    // ReC98 th04/hardware/grppsafx.asm:214-251. Mask the bold glyph,
    // keeping lit pixels at the original palette intensity.
    if (m_commentFadeStep < 8) {
        static constexpr unsigned short masks[4][4] = {
            {0x8888,0,0x2222,0}, {0x8888,0x4444,0x2222,0x1111},
            {0xaaaa,0x4444,0xaaaa,0x1111}, {0xaaaa,0x5555,0xaaaa,0x5555}
        };
        GLubyte bits[128]{};
        for (int y=0; y<32; ++y)
            for (int x=0; x<32; ++x)
                if (masks[m_commentFadeStep/2][(439-y)&3] & (0x8000u >> (x&15)))
                    bits[y*4+x/8] |= 0x80u >> (x&7);
        glPolygonStipple(bits);
        glEnable(GL_POLYGON_STIPPLE);
    }
    if(auto* body=locale::Line("M"+std::to_string(LastTrack))){
        const auto* rgb=m_palette.data()+CommentColor*3;
        locale::Print(locale::Line("T"+std::to_string(LastTrack)),320,op::ScreenY(64),rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f,2);
        locale::Print(body,320,op::ScreenY(96),rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f);
    }else for (int i = 0; i < CommentLines; ++i)
        op::BoldText(m_comment[i], 320, 64 + 16 * i, m_palette, CommentColor);
    if (m_commentFadeStep < 8) glDisable(GL_POLYGON_STIPPLE);
    const char* sources[]={locale::Text(u8"\u5173\u95ed"),"FM26","FM86",locale::Text(u8"\u5e7a\u4e50\u56e2\u7684\u5386\u53f2")};
    const std::string source=std::string("< ")+sources[CGame::GVar().m_bgmMode]+" >";
    const bool stop=m_preview && !m_playFailed && m_selection==LastTrack;
    for(int x:{PreviewX,SourceX}){
        op::Box(x,ControlY,24,16,m_palette,Unselected);
        locale::Print(x==PreviewX?"F4":"F5",x+4,op::ScreenY(ControlY),0,0,0,2);
    }
    if(stop) op::Box(PreviewX+32,ControlY+4,9,9,m_palette,Selected);
    else for(int i=0;i<7;++i) op::Box(PreviewX+32+i,ControlY+2+i,1,13-2*i,m_palette,Selected);
    if(m_preview && !m_playFailed)
        locale::Print(std::to_string(LastTrack+1),PreviewX+50,op::ScreenY(ControlY),1,.8f,1);
    locale::Print(source,SourceX+30,op::ScreenY(ControlY),1,1,1);
    if (m_playFailed) {
        const auto* rgb=m_palette.data()+CommentColor*3;
        locale::Print(locale::Text(u8"\u97f3\u4e50\u64ad\u653e\u5931\u8d25"),320,op::ScreenY(48),rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f);
    }
    CCommonFunctionGraphic::ScreenFade(float(m_fade));
    glDisable(GL_SCISSOR_TEST);
}

}
