#include "../Stage/Stage.h"
#include "../Game.h"
// Ported from purple thprac thprac_igi_key_render.cpp.
// Source revision: 17780056107a014e88d35fceb3ad86c121d94287.
// APS recording uses the original CSV column order and a 56-frame window.
#include "KeyMonitor.h"

#include <deque>

#include <cstdio>
namespace th5w { namespace practice {
bool g_record_key_aps=false;
std::vector<int> g_recorded_aps;
std::vector<uint16_t> g_recorded_keys;//has 10 keys
int g_aps_cur = 0;

// TH02 practice HUD layout, centered over the TH04 score panel.
// Draw in the same pixel grid as the game, independent of the ImGui viewport.
void DrawKeys(unsigned short input)
{
    using Keys=CCommonFunctionInput;
    const auto& game=*CGame::s_pCurGame;
    glPushAttrib(GL_ALL_ATTRIB_BITS);
    glDisable(GL_TEXTURE_2D);
    glDisable(GL_DEPTH_TEST);
    glDisable(GL_BLEND);
    glMatrixMode(GL_PROJECTION);
    glPushMatrix();
    glLoadIdentity();
    gluOrtho2D(0,game.m_windowWidth,game.m_windowHeight,0);
    glMatrixMode(GL_MODELVIEW);
    glPushMatrix();
    glLoadIdentity();
    glBegin(GL_QUADS);
    const auto span=[](int x,int y,int w=1) {
        glVertex2f(x,y); glVertex2f(x+w,y);
        glVertex2f(x+w,y+1); glVertex2f(x,y+1);
    };
    const auto cap=[&](int x,int y,int w,bool down) {
        glColor3f(1,1,1);
        for(int row=0;row<16;++row) {
            const int cut=(row==0 || row==15)?2:(row==1 || row==14)?1:0;
            span(x+cut,y+row,w-2*cut);
            if(down && row>0 && row<15) {
                glColor3f(156/255.f,72/255.f,218/255.f);
                span(x+cut+1,y+row,w-2*cut-2);
                glColor3f(1,1,1);
            }
        }
        if(!down) glColor3f(66/255.f,32/255.f,88/255.f);
    };
    constexpr int left=447,top=47;
    const unsigned char labels[][5]={
        {7,4,7,1,7},{5,5,7,5,5},{7,2,2,2,7},{7,4,6,4,4},{7,2,2,2,2},
        {7,1,2,4,7},{5,5,2,5,5}
    };
    const auto action=[&](int x,int first,int count,bool down) {
        const int w=count==1?17:28;
        cap(x,top+9,w,down);
        const int start=x+(w-(4*count-1))/2;
        for(int n=0;n<count;++n) for(int y=0;y<5;++y) for(int col=0;col<3;++col)
            if(labels[first+n][y]&(4>>col)) span(start+4*n+col,top+14+y);
    };
    action(left,0,5,Keys::LShiftKey(input));
    action(left+31,5,1,Keys::ZKey(input));
    action(left+51,6,1,Keys::XKey(input));
    const auto arrow=[&](int x,int y,int dx,int dy,bool down) {
        cap(x,y,17,down);
        for(int row=0;row<7;++row) {
            const int half=row<4?row:1;
            for(int col=-half;col<=half;++col)
                span(x+8+dx*(3-row)-dy*col,y+7+dy*(3-row)+dx*col);
        }
    };
    arrow(left+94,top,0,-1,Keys::UpKey(input));
    arrow(left+74,top+19,-1,0,Keys::LeftKey(input));
    arrow(left+94,top+19,0,1,Keys::DownKey(input));
    arrow(left+114,top+19,1,0,Keys::RightKey(input));
    glEnd();
    glPopMatrix();
    glMatrixMode(GL_PROJECTION);
    glPopMatrix();
    glPopAttrib();
}

void RecordKey(uint32_t cur_key)
{
    // C and D are unbound in TH04.
    constexpr uint32_t masks[]={1,2,4,8,32,16,0,0,128,64};
    uint32_t key_cur=0;
    for(int i=0;i<10;++i) if(cur_key&masks[i]) key_cur|=1u<<i;
    static std::deque<uint32_t> keys_per_sec; // 56 native simulation updates

    uint32_t key_last = 0;
    while (keys_per_sec.size() >= 56) {
        key_last = keys_per_sec.front();
        keys_per_sec.pop_front();
    }
    keys_per_sec.push_back(key_cur);
    g_aps_cur = 0;
    for (auto key : keys_per_sec) {
        if (key != key_last) {
            uint32_t diff = key ^ key_last;
            uint32_t diff_cnt = 0;
            for (int i = 0; i < 10; i++) {
                if (diff & (1 << i))
                    diff_cnt++;
            }
            g_aps_cur += diff_cnt;
            key_last = key;
        }
    }
    if (g_record_key_aps){
        g_recorded_aps.push_back(g_aps_cur);
        g_recorded_keys.push_back((uint16_t)key_cur);
    }
}

bool SaveKeyRecorded(){
#if defined(__EMSCRIPTEN__)
 FILE* file=fopen("/savesth04/APS.csv","wb");
#else
 FILE* file=fopen("APS.csv","wb");
#endif
 if(!file)return false;
 bool ok=fputs("frame,aps,up,down,left,right,Z,X,C,D,Ctrl,Shift\n",file)>=0;
 for(size_t j=0;j<g_recorded_aps.size()&&ok;j++){
  ok=fprintf(file,"%u,%d",unsigned(j+1),g_recorded_aps[j])>=0;
  for(int i=0;i<10;i++)if(fprintf(file,",%c",(g_recorded_keys[j]&(1<<i))?'O':'-')<0)ok=false;
  if(fputc('\n',file)==EOF)ok=false;
 }
 if(fclose(file)!=0)ok=false;return ok;
}
std::vector<int>& GetKeyAPS(){return g_recorded_aps;}
void ClearKeyRecord(){g_recorded_aps.clear();g_recorded_keys.clear();}
int CurrentKeyAPS(){return g_aps_cur;}
} }
