// Ported from purple thprac thprac_igi_key_render.cpp.
// Source revision: 17780056107a014e88d35fceb3ad86c121d94287.
// APS recording uses the original CSV column order and a 56-frame window.
#include "KeyMonitor.h"
#include "PracticeHost.h"

#include <deque>

#include <cstdio>
namespace th5w { namespace practice {
bool g_record_key_aps=false;
std::vector<int> g_recorded_aps;
std::vector<uint16_t> g_recorded_keys;//has 10 keys
int g_aps_cur = 0;

namespace {
enum Key { Up, Down, Left, Right, Shot, Bomb, C, D, Ctrl, Shift };
constexpr uint32_t masks[]={1,2,4,8,32,16,0,0,128,64};
}
// TH02 practice HUD layout, centered over the TH05 score panel.
// Draw in the same pixel grid as the game, independent of the ImGui viewport.
void DrawKeys(unsigned short input)
{
    host::BeginKeys();
    const auto span=[](int x,int y,int w=1) {
        host::KeySpan(x,y,w);
    };
    const auto cap=[&](int x,int y,int w,bool down) {
        host::KeyColor(1,1,1);
        for(int row=0;row<16;++row) {
            const int cut=(row==0 || row==15)?2:(row==1 || row==14)?1:0;
            span(x+cut,y+row,w-2*cut);
            if(down && row>0 && row<15) {
                host::KeyColor(221/255.f,51/255.f,170/255.f);
                span(x+cut+1,y+row,w-2*cut-2);
                host::KeyColor(1,1,1);
            }
        }
        if(!down) host::KeyColor(68/255.f,0,51/255.f);
    };
    constexpr int left=428,top=47;
    const bool shift=(input&masks[Shift])!=0,shot=(input&masks[Shot])!=0,bomb=(input&masks[Bomb])!=0;
    cap(left,top+9,46,shift);
    cap(left+49,top+9,17,shot);
    cap(left+69,top+9,17,bomb);
    const auto arrow=[&](int x,int y,int dx,int dy,bool down) {
        cap(x,y,17,down);
        for(int row=0;row<7;++row) {
            const int half=row<4?row:1;
            for(int col=-half;col<=half;++col)
                span(x+8+dx*(3-row)-dy*col,y+7+dy*(3-row)+dx*col);
        }
    };
    arrow(left+112,top,0,-1,(input&masks[Up])!=0);
    arrow(left+92,top+19,-1,0,(input&masks[Left])!=0);
    arrow(left+112,top+19,0,1,(input&masks[Down])!=0);
    arrow(left+132,top+19,1,0,(input&masks[Right])!=0);
    host::EndKeys();
    // Key captions use the same runtime text renderer as the game.
    const auto caption=[](int x,char* text,bool down) {
        host::KeyCaption(x,top+9,text,down);
    };
    char shiftText[]="SHIFT",shotText[]="Z",bombText[]="X";
    caption(left+3,shiftText,shift);
    caption(left+54,shotText,shot);
    caption(left+74,bombText,bomb);
}

void RecordKey(int, uint32_t cur_key)
{
    // C and D are unbound in TH05.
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
 FILE* file=fopen(host::apsFile,"wb");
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
