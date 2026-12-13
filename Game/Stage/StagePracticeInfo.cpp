#include "Stage.h"
#include "../Game.h"
#include "../Practice/Practice.h"
#include "../../portable/GameText.hpp"
#include "../../gameLib/Graphic/Th5ExtFont.h"
#include "Chara/Chara.h"
#include "Boss/BossStage4.h"
#include "Boss/BossStage6.h"
#include <algorithm>
#include <string>

namespace th5w {
namespace {
struct Ink {float r,g,b;};
constexpr Ink gold{1,1,0}, white{1,1,1}, cyan{0,1,1}, red{1,.35f,.35f};
constexpr Ink muted{.72f,.82f,.85f};
constexpr int left=432,right=592;
using std::to_string;
using locale::Text;

void Print(int x,int y,const std::string& text,Ink color,bool small=true) {
    if(small) locale::PrintSmall(text,x,y,color.r,color.g,color.b);
    else locale::Print(text,x,y,color.r,color.g,color.b);
}
void Right(int x,int y,const std::string& text,Ink color=white,bool small=true) {
    const int advance=small?6:8;
    x-=locale::Pixels(text)/8*advance;
    // Reuse glyph textures as HP, score and frame counters change every tick.
    if(text.find_first_not_of("0123456789~:/") == std::string::npos) {
        for(char c:text) {
            Print(x,y,std::string(1,c),color,small);
            x+=advance;
        }
    } else Print(x,y,text,color,small);
}
void Row(int y,const char* label,const std::string& value,Ink color=white) {
    Print(left,y,label,muted);
    Right(right,y,value,color);
}
void Rule(int y) {
    CCommonFunctionGraphic::DrawRectangle(left,y,right-1,y,.12f,.31f,.35f);
}
void TargetBar(int x,int y,int width,int hp,int full,bool hit) {
    CCommonFunctionGraphic::DrawRectangle(x,y,x+width-1,y+2,.15f,.2f,.22f);
    if(hp<=0) return;
    const int filled=std::max(1,width*hp/full);
    CCommonFunctionGraphic::DrawRectangle(x,y,x+filled-1,y+2,hit?1.f:0.f,1,1);
}
void Native(int x,int y,int first,int count) {
    for(int i=0;i<count;++i) CTh5ExtFont::DrawExtChar(first+i,x+i*16,y,1,1,0);
}
}

// Return the height occupied by independent targets below the boss readout.
int CStage::DrawEnemyInfo(const practice::BossBarData& bar,bool detailed) {
    if(!detailed && !bar.present && !m_pMidBoss) return 0;
    const auto timer=GetPhaseTimeout(true);
    const bool timed=timer.unit!=practice::PhaseTimeout::None;
    const std::string prefix=timer.estimated?"~":"";
    const auto seconds=timed?prefix+to_string(timer.value):"--";
    const Ink timeColor=timed&&timer.value<=10?red:white;
    if(!bar.present) {
        if(!detailed) {
            if(timed && m_pMidBoss) Right(576,168,seconds,timeColor);
            return 0;
        }
        const int stage=CGame::GVar().m_playStage;
        Row(162,Text(u8"\u5173\u5361"),stage==6?"Extra":to_string(stage+1),cyan);
        Row(186,Text(u8"\u5173\u5361\u5e27"),to_string(m_curFrame));
        Row(210,Text(u8"\u65f6\u95f4"),to_string(m_curFrame/56/60)+":"+
            (m_curFrame/56%60<10?"0":"")+to_string(m_curFrame/56%60));
        if(timed) Row(234,Text(u8"\u5269\u4f59\u65f6\u95f4"),seconds+"s",timeColor);
        return 0;
    }
    if(!detailed && !bar.drawn) return 0;
    const int y=detailed?150:168;
    const int x=detailed?left:448;
    const int width=detailed?right-left:128;
    const int fill=detailed?std::clamp(bar.hp*width/bar.Full(),0,width):bar.drawn;
    if(detailed) Native(488,y,0xea,3);
    Print(x,y,to_string(bar.index+1)+"/"+to_string(bar.count),cyan);
    Right(x+width,y,seconds,timeColor,false);

    // Native gauges use the animated 128-cell fill. The detailed view tracks actual HP.
    const auto mark=[&](int hp){return x+hp*width/bar.Full();};
    if(detailed) {
        CCommonFunctionGraphic::DrawRectangle(x,y+21,x+width-1,y+26,0,.2f,.35f);
        if(fill>0) CCommonFunctionGraphic::DrawRectangle(x,y+21,x+fill-1,y+26,0,.7f,1);
        const int start=mark(bar.end);
        if(start<x+fill) CCommonFunctionGraphic::DrawRectangle(start,y+21,x+fill-1,y+26,0,1,1);
    }
    for(int i=0;i<bar.count;++i) {
        const auto& phase=bar.phases[i];
        if(phase.end) {
            const int pos=mark(phase.end);
            const int gap=practice::Options().hpPhaseMarkers?1:0;
            CCommonFunctionGraphic::DrawRectangle(pos-gap,y+19,pos,y+28,0,0,0);
            CCommonFunctionGraphic::DrawRectangle(pos,y+28,pos,y+30,i==bar.index?1:0,1,i==bar.index?0:1);
        }
        if(phase.enrage) {
            const int pos=mark(phase.enrage);
            if(practice::Options().hpPhaseMarkers)
                CCommonFunctionGraphic::DrawRectangle(pos,y+20,pos,y+26,0,0,0);
            CCommonFunctionGraphic::DrawRectangle(pos,y+27,pos,y+30,1,0,0);
        }
    }
    if(!detailed) return 0;
    Print(left,y+36,"HP",gold);
    Right(right,y+36,to_string(std::max(0,bar.hp))+"/"+to_string(bar.Full()),white,false);
    const bool marisa=m_pBoss && CGame::GVar().m_playStage==3 && !static_cast<CBossStage4*>(m_pBoss)->m_reimu;
    const char* next=marisa?Text(u8"\u4e0b\u6b21\u6d88\u5f39"):Text(u8"\u8f6c\u9636\u6bb5");
    Row(y+56,bar.end?next:Text(u8"\u51fb\u7834"),
        bar.vulnerable?to_string(std::max(0,bar.hp-bar.end)):Text(u8"\u65e0\u654c"),bar.vulnerable?cyan:red);
    if(timer.frames>=0) Row(y+76,Text(u8"\u5269\u4f59\u5e27"),prefix+to_string(timer.frames));
    if(marisa) {
        const auto& boss=*static_cast<const CBossStage4*>(m_pBoss);
        const int bits=boss.m_bitsAlive;
        Row(y+96,Text(u8"\u50da\u673a"),to_string(bits)+"   DMG 1/"+to_string(bits+1));
        // Preserve the four pattern slots across kills; they rotate and can reverse.
        if(!boss.m_bits[0].pat) return 0;
        for(int i=0;i<int(boss.m_bits.size());++i) {
            const auto& bit=boss.m_bits[i];
            const int full=boss.BitHP[i], hp=bit.active?bit.hp:0;
            const int bx=left+(i%2)*86, by=y+116+(i/2)*24;
            auto* icon=m_pStageRes->m_patternArray.LoadedImage(bit.pat);
            // Draw anchors the lower edge at the original, unscaled sprite height.
            icon->Draw(bx,by+16-icon->m_height,bit.active?1.f:.35f,16.f/icon->m_width);
            Right(bx+74,by,to_string(hp)+"/"+to_string(full),bit.active?white:muted);
            TargetBar(bx,by+16,74,hp,full,bit.hit);
        }
        return 48;
    } else if(m_pBoss && CGame::GVar().m_playStage==5) {
        const auto& boss=*static_cast<CBossStage6*>(m_pBoss);
        int crosses=0;
        for(const auto& cross:boss.m_crosses) if(cross.hp>0 && cross.deathFrame<0) ++crosses;
        if(crosses || boss.m_curPhase==14) {
            Row(y+96,Text(u8"\u5341\u5b57"),to_string(crosses));
            for(int i=0;i<int(boss.m_crosses.size());++i) {
                const auto& cross=boss.m_crosses[i];
                TargetBar(left+(i%8)*20,y+118+(i/8)*7,18,cross.hp,boss.CrossHP,cross.hit);
            }
            return 32;
        }
        else if(boss.m_clone==2) Row(y+96,Text(u8"\u5206\u8eab"),Text(u8"\u5171\u4eab\u8840\u91cf"));
        else if(timer.cycles>=0) Row(y+96,Text(u8"\u5269\u4f59\u8f6e\u6b21"),to_string(timer.cycles));
    } else if(timer.cycles>=0) Row(y+96,Text(u8"\u5269\u4f59\u8f6e\u6b21"),to_string(timer.cycles));
    return 0;
}

void CStage::DrawPracticeInfo() {
    const auto& game=CGame::GVar();
    const bool reimu=game.m_playChara==0;
    const char* difficulty[]={"EASY","NORMAL","HARD","LUNATIC","EXTRA"};
    const char* character[]={Text(u8"\u7075\u68a6 A"),Text(u8"\u7075\u68a6 B"),Text(u8"\u9b54\u7406\u6c99 A"),Text(u8"\u9b54\u7406\u6c99 B")};
    Print(left,88,character[game.PlayStyleIndex()],gold);
    Right(right,88,difficulty[game.m_playDifficulty],cyan);
    Rule(104);
    Native(left,108,0xd6,4);
    Native(left,126,0xd7,3);
    Right(right,108,to_string(m_drawHighScore*10));
    Right(right,126,to_string(m_drawScore*10+m_nContinueUsed),white,false);
    Rule(144);
    const int extra=DrawEnemyInfo(GetBossBarData(),true);
    const int y=extra?274+extra:278, pitch=extra?17:22;
    Rule(y-8);
    Native(left,y,reimu?0xdc:0xe2,2);
    Right(504,y,to_string(m_nCurLife-1));
    Native(520,y,reimu?0xda:0xe0,2);
    Right(right,y,to_string(m_nCurBomb));
    Native(left,y+pitch,reimu?0xde:0xe4,2);
    Right(right,y+pitch,to_string(m_pChara->GetPower())+"/128",cyan);
    Native(left,y+2*pitch,0xe6,1);
    Right(right,y+2*pitch,to_string(m_curNPointItem));
    Native(left,y+3*pitch,0xe7,1);
    Right(right,y+3*pitch,to_string(m_dreamScore*10));
    Native(left,y+4*pitch,0xe8,1);
    Right(right,y+4*pitch,to_string(m_curNGraze));
    const int stats=extra?y+94:406;
    Rule(extra?stats-6:390);
    Print(left,stats,"MISS",muted);
    Right(504,stats,to_string(original::Stats().misses));
    Print(520,stats,"BOMB",muted);
    Right(right,stats,to_string(original::Stats().bombs));
}
}
