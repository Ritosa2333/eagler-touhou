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
void Native(int x,int y,int first,int count) {
    for(int i=0;i<count;++i) CTh5ExtFont::DrawExtChar(first+i,x+i*16,y,1,1,0);
}
}

void CStage::DrawEnemyInfo(const practice::BossBarData& bar,bool detailed) {
    if(!detailed && !bar.present && !m_pMidBoss) return;
    const auto timer=GetPhaseTimeout(true);
    const bool timed=timer.unit!=practice::PhaseTimeout::None;
    const std::string prefix=timer.estimated?"~":"";
    const auto seconds=timed?prefix+to_string(timer.value):"--";
    const Ink timeColor=timed&&timer.value<=10?red:white;
    if(!bar.present) {
        if(!detailed) {
            if(timed && m_pMidBoss) Right(576,168,seconds,timeColor);
            return;
        }
        const int stage=CGame::GVar().m_playStage;
        Row(144,Text(u8"\u5173\u5361"),stage==6?"Extra":to_string(stage+1),cyan);
        Row(168,Text(u8"\u5173\u5361\u5e27"),to_string(m_curFrame));
        Row(192,Text(u8"\u65f6\u95f4"),to_string(m_curFrame/56/60)+":"+
            (m_curFrame/56%60<10?"0":"")+to_string(m_curFrame/56%60));
        if(timed) Row(216,Text(u8"\u5269\u4f59\u65f6\u95f4"),seconds+"s",timeColor);
        return;
    }
    if(!detailed && !bar.drawn) return;
    const int y=detailed?132:168;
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
            CCommonFunctionGraphic::DrawRectangle(pos,y+19,pos,y+28,0,0,0);
            CCommonFunctionGraphic::DrawRectangle(pos,y+28,pos,y+30,i==bar.index?1:0,1,i==bar.index?0:1);
        }
        if(phase.enrage) {
            const int pos=mark(phase.enrage);
            CCommonFunctionGraphic::DrawRectangle(pos,y+27,pos,y+30,1,0,0);
        }
    }
    if(!detailed) return;
    Print(left,168,"HP",gold);
    Right(right,168,to_string(std::max(0,bar.hp))+"/"+to_string(bar.Full()),white,false);
    Row(188,bar.end?Text(u8"\u8f6c\u9636\u6bb5"):Text(u8"\u51fb\u7834"),
        bar.vulnerable?to_string(std::max(0,bar.hp-bar.end)):Text(u8"\u65e0\u654c"),bar.vulnerable?cyan:red);
    if(timer.frames>=0) Row(208,Text(u8"\u5269\u4f59\u5e27"),prefix+to_string(timer.frames));
    if(m_pBoss && CGame::GVar().m_playStage==3 && !static_cast<CBossStage4*>(m_pBoss)->m_reimu) {
        const int bits=static_cast<CBossStage4*>(m_pBoss)->m_bitsAlive;
        Row(228,Text(u8"\u50da\u673a"),to_string(bits)+"   DMG 1/"+to_string(bits+1));
    } else if(m_pBoss && CGame::GVar().m_playStage==5) {
        const auto& boss=*static_cast<CBossStage6*>(m_pBoss);
        int crosses=0;
        for(const auto& cross:boss.m_crosses) if(cross.hp>0 && cross.deathFrame<0) ++crosses;
        if(crosses) Row(228,Text(u8"\u5341\u5b57"),to_string(crosses));
        else if(boss.m_clone==2) Row(228,Text(u8"\u5206\u8eab"),Text(u8"\u5171\u4eab\u8840\u91cf"));
        else if(timer.cycles>=0) Row(228,Text(u8"\u5269\u4f59\u8f6e\u6b21"),to_string(timer.cycles));
    } else if(timer.cycles>=0) Row(228,Text(u8"\u5269\u4f59\u8f6e\u6b21"),to_string(timer.cycles));
}

void CStage::DrawPracticeInfo() {
    const auto& game=CGame::GVar();
    const bool reimu=game.m_playChara==0;
    const char* difficulty[]={"EASY","NORMAL","HARD","LUNATIC","EXTRA"};
    const char* character[]={Text(u8"\u7075\u68a6 A"),Text(u8"\u7075\u68a6 B"),Text(u8"\u9b54\u7406\u6c99 A"),Text(u8"\u9b54\u7406\u6c99 B")};
    Print(left,56,character[game.PlayStyleIndex()],gold);
    Right(right,56,difficulty[game.m_playDifficulty],cyan);
    Rule(76);
    Native(left,84,0xd6,4);
    Native(left,104,0xd7,3);
    Right(right,84,to_string(m_drawHighScore*10));
    Right(right,104,to_string(m_drawScore*10+m_nContinueUsed),white,false);
    Rule(124);
    DrawEnemyInfo(GetBossBarData(),true);
    Rule(250);
    Native(left,260,reimu?0xdc:0xe2,2);
    Right(504,260,to_string(m_nCurLife-1));
    Native(520,260,reimu?0xda:0xe0,2);
    Right(right,260,to_string(m_nCurBomb));
    Native(left,282,reimu?0xde:0xe4,2);
    Right(right,282,to_string(m_pChara->GetPower())+"/128",cyan);
    Native(left,304,0xe6,1);
    Right(right,304,to_string(m_curNPointItem));
    Native(left,326,0xe7,1);
    Right(right,326,to_string(m_dreamScore*10));
    Native(left,348,0xe8,1);
    Right(right,348,to_string(m_curNGraze));
    Rule(372);
    Print(left,388,"MISS",muted);
    Right(504,388,to_string(original::Stats().misses));
    Print(520,388,"BOMB",muted);
    Right(right,388,to_string(original::Stats().bombs));
}
}
