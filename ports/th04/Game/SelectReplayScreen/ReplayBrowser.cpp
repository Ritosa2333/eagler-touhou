#include "SelectReplayScreen.h"
#include "../OP/ScreenSupport.h"
#include "../Practice/Practice.h"
#include "../Practice/PracticePanel.h"
#include "../../gameLib/Graphic/Th5ExtFont.h"
#include <filesystem>
#include <ctime>
#include <cctype>

namespace th5w {
namespace {
constexpr int Rows=6, Left=32, Pitch=192, Top=125, Height=40;
constexpr int DetailTop=154, DetailHeight=30;
namespace fs=std::filesystem;
}

void CSelectReplayScreen::ReadCatalog()
{
    const auto& g=CGame::GVar();
    const fs::path root=fs::path(g.m_workingPath)/g.m_replaySubDir;
    std::error_code ec;
    for (fs::recursive_directory_iterator it(root,ec),end; it!=end; it.increment(ec)) {
        if (it.depth()==1) it.disable_recursion_pending();
        auto ext=it->path().extension().string();
        for (auto& ch:ext) ch=char(std::tolower(static_cast<unsigned char>(ch)));
        if (ext!=".rpy" || !it->is_regular_file()) continue;
        Entry entry;
        entry.path=it->path().string();
        CReplay replay;
        if (!replay.LoadFile(entry.path.c_str())) continue;
        for (int i=0; i<7; ++i)
            if (replay.m_stageFlag[i] && !replay.m_keyState[i].empty())
                entry.stages.push_back({i,replay.m_stageScore[i]});
        if (entry.stages.empty()) continue;

        entry.time=replay.m_saveTime;
        const std::time_t time=entry.time;
        char date[24];
        std::strftime(date,sizeof(date),"%Y/%m/%d %H:%M",std::localtime(&time));
        entry.date=date;
        const auto* name=replay.m_playerName;
        entry.name.assign(name,std::find(name,name+8,'\0'));
        if (entry.name.find_first_not_of(' ')==std::string::npos)
            entry.name=it->path().stem().string();
        for (auto& c:entry.name) if (c<' ' || c>'~') c='?';
        entry.style=replay.m_playChara&1 ? "Marisa " : "Reimu ";
        entry.style+=replay.m_playShotType&1 ? "B" : "A";
        constexpr const char* levels[]={"Easy","Normal","Hard","Lunatic","Extra"};
        entry.difficulty=levels[replay.m_playDifficulty];
        const int column=replay.m_bPracticeMode ? 2 : replay.m_playDifficulty==4 ? 1 : 0;
        m_columns[column].entries.push_back(std::move(entry));
    }
    for (auto& col:m_columns)
        std::sort(col.entries.begin(),col.entries.end(),[](const Entry& a,const Entry& b) {
            return a.time!=b.time ? a.time>b.time : a.path<b.path;
        });
    for (int i=0;i<3;++i)
        if (!m_columns[i].entries.empty()) { m_column=i; break; }
}

void CSelectReplayScreen::Back()
{
    op::Sound(1);
    m_statusError[0]=0;
    if (m_segment>=0) m_segment=-1;
    else {
        m_bQuit=true;
        m_quitCode=SELECTREPLAYSCREEN_END_BACK;
    }
}

void CSelectReplayScreen::ChooseReplay()
{
    const auto& col=m_columns[m_column];
    if (col.entries.empty()) return;
    op::Sound(11);
    if (m_segment<0) {
        m_segment=0;
        return;
    }
    const auto& entry=col.entries[col.cursor];
    const int stage=entry.stages[m_segment].stage;
    CReplay candidate;
    if (!candidate.LoadFile(entry.path.c_str()) || !candidate.m_stageFlag[stage] ||
        candidate.m_keyState[stage].empty()) {
        std::strcpy(m_statusError,"Could not load replay");
        return;
    }
    auto& g=CGame::GVar();
    g.m_replay=std::move(candidate);
    g.m_bReplayMode=true;
    g.m_playStage=stage;
    g.OnBeginGame();
    m_bQuit=true;
    m_quitCode=SELECTREPLAYSCREEN_END_SELECTED_REPLAY;
}

void CSelectReplayScreen::StepBrowser()
{
    const auto key=m_curKeyState, last=m_lastKeyState;
    using Input=op::Input;
    if (Input::ESCPressed(key,last) || Input::XPressed(key,last)) {
        Back();
        return;
    }
    const int dx=Input::RightPressed(key,last)-Input::LeftPressed(key,last);
    const int dy=Input::DownPressed(key,last)-Input::UpPressed(key,last);
    if (m_segment<0 && dx) {
        m_column=(m_column+dx+3)%3;
        op::Sound(1);
    }
    auto& col=m_columns[m_column];
    if (dy && !col.entries.empty()) {
        int& cursor=m_segment<0 ? col.cursor : m_segment;
        const int count=m_segment<0 ? int(col.entries.size()) : int(col.entries[col.cursor].stages.size());
        cursor=(cursor+dy+count)%count;
        op::Sound(1);
    }
    if (Input::ZPressed(key,last) || Input::EnterPressed(key,last)) ChooseReplay();
}

void CSelectReplayScreen::DrawBrowser()
{
    using namespace practice::panel;
    const bool ui=practice::UIReady();
    const bool ready=ui && m_curScrFade==100 && !m_bQuit && !blocked && !practice::AdvancedOpen();
    // Only the web UI projects the full 480 logical rows onto the 400-row play area.
    const auto logical=[](int y) {
#if defined(__EMSCRIPTEN__)
        return (y-40)*6/5;
#else
        return y;
#endif
    };
    if (ui) regions.push_back({Left,logical(50),576,logical(425)-logical(50)});
    auto hit=[&](int x,int y,int w,int h) {
        if (!ready) return false;
        auto p=ImGui::GetIO().MousePos;
        return Bounds{x,logical(y),w,logical(y+h)-logical(y)}.contains(p.x,p.y);
    };
    const bool click=ready && ImGui::IsMouseClicked(0);
    const auto label=[&](const char* key,const char* en){return ui ? locale::Text(key) : en;};
    auto print=[&](int x,int y,const std::string& value,ImU32 color,bool center=false) {
        if (ui) {
            if (center) x-=int(ImGui::CalcTextSize(value.c_str()).x)/2;
            auto* list=ImGui::GetForegroundDrawList();
            list->AddText({float(x),float(logical(y))},color & IM_COL32(255,255,255,(m_curScrFade*255/100)),value.c_str());
        } else {
            if (center) x-=int(value.size())*4;
            const auto rgb=ImGui::ColorConvertU32ToFloat4(color);
            CPC98Font::DrawString(const_cast<char*>(value.c_str()),int(value.size()),x,y,rgb.x,rgb.y,rgb.z);
        }
    };
    auto rect=[](int x,int y,int w,int h,ImU32 color) {
        const auto c=ImGui::ColorConvertU32ToFloat4(color);
        CCommonFunctionGraphic::DrawRectangle(x,y,x+w,y+h,c.x,c.y,c.z,c.w);
    };
    constexpr ImU32 shade=IM_COL32(0,0,0,184);
    rect(0,40,640,400,IM_COL32(0,0,0,48));
    rect(0,40,640,44,shade);
    unsigned char title[]={0xbb,0xae,0xb9,0xb5,0xaa,0xc2,0};
    CTh5ExtFont::DrawExtString(title,100,272,55,1,1,1);
    rect(0,84,640,36,shade);
    rect(0,400,640,40,shade);
    rect(32,84,576,2,gold);
    rect(32,398,576,2,gold);
    const bool back=hit(520,400,88,34);
    print(568,407,label(u8"\u8fd4\u56de","Back"),back?cyan:active,true);
    if (click && back) { Back(); return; }

    if (m_segment<0) {
        const char* headers[]={label(u8"\u672c\u7bc7","Main Game"),"Extra",label(u8"\u7ec3\u4e60","Practice")};
        for (int i=0;i<3;++i) {
            auto& col=m_columns[i];
            const int x=Left+i*Pitch;
            const int count=int(col.entries.size());
            if (click && hit(x,86,Pitch,34)) m_column=i;
            const bool focus=i==m_column;
            print(x+Pitch/2,94,headers[i],focus?cyan:gold,true);
            rect(x+8,116,Pitch-16,1,focus?cyan:dim);
            if (!count) {
                rect(x+44,Top,104,28,shade);
                print(x+Pitch/2,Top+6,label(u8"\u6682\u65e0\u5f55\u50cf","No replays"),active,true);
                continue;
            }
            if (count>Rows) {
                const int pages=(count+Rows-1)/Rows;
                const int page=col.cursor/Rows;
                rect(x+6,365,Pitch-12,30,shade);
                print(x+Pitch/2,372,"<  "+std::to_string(page+1)+" / "+std::to_string(pages)+"  >",focus?active:dim,true);
                if (click && hit(x,365,Pitch,33)) {
                    m_column=i;
                    const int step=hit(x,365,Pitch/2,33)?-1:1;
                    col.cursor=(page+step+pages)%pages*Rows;
                    op::Sound(1);
                }
            }
            const int first=col.cursor/Rows*Rows;
            for (int n=first;n<count && n<first+Rows;++n) {
                const auto& entry=col.entries[n];
                const int y=Top+(n-first)*Height;
                if (hit(x,y-2,Pitch,Height) && PointerMoved()) {
                    m_column=i;
                    col.cursor=n;
                    if (click) { ChooseReplay(); return; }
                }
                const bool selected=i==m_column && n==col.cursor;
                rect(x+6,y-2,Pitch-12,37,selected?shadow:shade);
                const auto name=entry.name.size()>9 ? entry.name.substr(entry.name.size()-9) : entry.name;
                print(x+14,y,name,selected?cyan:active);
                print(x+100,y,entry.style,selected?cyan:normal);
                print(x+14,y+17,entry.date.substr(2),selected?active:dim);
                const int stage=entry.stages.back().stage;
                print(x+146,y+17,stage==6?"EX":"S"+std::to_string(stage+1),selected?gold:dim);
            }
        }
        const auto& col=m_columns[m_column];
        if (!col.entries.empty()) {
            const auto& e=col.entries[col.cursor];
            print(40,407,e.difficulty+"   "+std::to_string(10LL*e.stages.back().score),active);
        }
        return;
    }
    const auto& col=m_columns[m_column];
    const auto& e=col.entries[col.cursor];
    rect(0,120,640,24,shade);
    print(320,94,e.name.substr(0,32)+"    "+e.date,gold,true);
    print(320,117,e.style+"    "+e.difficulty,active,true);
    rect(296,143,288,1,dim);
    for (int i=0;i<int(e.stages.size());++i) {
        const int y=DetailTop+i*DetailHeight;
        const auto& s=e.stages[i];
        if (hit(296,y-5,288,DetailHeight) && PointerMoved()) {
            m_segment=i;
            if (click) { ChooseReplay(); return; }
        }
        const bool selected=m_segment==i;
        rect(296,y-5,288,26,selected?shadow:shade);
        print(316,y,s.stage==6?"Extra":"Stage "+std::to_string(s.stage+1),selected?cyan:active);
        auto score=std::to_string(10LL*s.score);
        print(560-int(score.size())*8,y,score,selected?gold:active);
    }
    if (m_statusError[0]) {
        rect(112,365,416,30,shade);
        print(320,372,label(u8"\u65e0\u6cd5\u8f7d\u5165\u5f55\u50cf",m_statusError),normal,true);
    }
}
}
