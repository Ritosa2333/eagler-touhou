#pragma once
#include "../../portable/Localization.hpp"
namespace th5w { namespace practice {
struct Section {int phase,variant,startHP,endHP,rageCount,continuous;const char* name;};
inline const Section* Sections(int stage,int warp,int& count){
 // TH04 Boss phases & HP gates (verified against BossStage1..6 & BossStageEx)
 static const Section b0[]={
  {2,0,3050,1950,0,0,th5w::locale::Text(u8"1 \u00b7 \u73af\u5f39\u4e0e\u767d\u5f39")},
  {3,0,1950,450,0,0,th5w::locale::Text(u8"2 \u00b7 \u6a2a\u79fb\u6563\u5c04")},
  {4,0,450,0,0,0,th5w::locale::Text(u8"3 \u00b7 \u87ba\u65cb\u73af\u5f39")},
 };
 static const Section b1[]={
  {2,0,4800,3300,0,0,th5w::locale::Text(u8"\u9636\u6bb5 1")},
  {3,0,3300,2050,0,0,th5w::locale::Text(u8"2 \u00b7 \u65cb\u8f6c\u73af\u5f39")},
  {4,0,2050,550,0,0,th5w::locale::Text(u8"\u9636\u6bb5 3")},
  {5,0,550,0,0,0,th5w::locale::Text(u8"4 \u00b7 \u6700\u7ec8\u73af\u5f39")},
 };
 static const Section b2[]={
  {3,0,6000,0,0,1,th5w::locale::Text(u8"\u57c3\u8389 \u00b7 \u5168\u9636\u6bb5")},
 };
 static const Section b3[]={
  {2,0,6000,0,0,1,th5w::locale::Text(u8"\u9b54\u7406\u6c99 \u00b7 \u5168\u9636\u6bb5")},
  {2,1,9100,7900,0,0,th5w::locale::Text(u8"\u7075\u68a6 \u00b7 \u9636\u6bb5 1")},
  {4,1,7900,6300,0,0,th5w::locale::Text(u8"\u7075\u68a6 \u00b7 \u9636\u6bb5 2")},
  {6,1,6300,4500,0,0,th5w::locale::Text(u8"\u7075\u68a6 \u00b7 \u9636\u6bb5 3")},
  {8,1,4500,2700,0,0,th5w::locale::Text(u8"\u7075\u68a6 \u00b7 \u9636\u6bb5 4")},
  {9,1,2700,900,0,0,th5w::locale::Text(u8"\u7075\u68a6 \u00b7 \u9636\u6bb5 5")},
  {11,1,900,0,0,0,th5w::locale::Text(u8"\u7075\u68a6 \u00b7 \u6700\u7ec8\u9636\u6bb5")},
 };
 static const Section b4[]={
  {2,0,9000,7900,0,0,th5w::locale::Text(u8"\u9636\u6bb5 1")},
  {4,0,7900,7100,0,0,th5w::locale::Text(u8"2 \u00b7 \u53cd\u5f39\u5341\u5b57\u5f39 1")},
  {5,0,7100,6000,0,0,th5w::locale::Text(u8"\u9636\u6bb5 3")},
  {7,0,6000,5200,0,0,th5w::locale::Text(u8"4 \u00b7 \u53cd\u5f39\u5341\u5b57\u5f39 2")},
  {8,0,5200,4100,0,0,th5w::locale::Text(u8"\u9636\u6bb5 5")},
  {10,0,4100,3300,0,0,th5w::locale::Text(u8"6 \u00b7 \u53cd\u5f39\u5341\u5b57\u5f39 3")},
  {11,0,3300,2100,0,0,th5w::locale::Text(u8"\u9636\u6bb5 7")},
  {13,0,2100,2100,0,0,th5w::locale::Text(u8"8 \u00b7 \u53cc\u91cd\u9b54\u70ae 1")},
  {14,0,2100,900,0,0,th5w::locale::Text(u8"\u9636\u6bb5 9")},
  {16,0,900,900,0,0,th5w::locale::Text(u8"10 \u00b7 \u53cc\u91cd\u9b54\u70ae 2")},
  {17,0,900,0,0,0,th5w::locale::Text(u8"11 \u00b7 \u6700\u7ec8\u6563\u5f39")},
 };
 static const Section b5[]={
  {2,0,13300,10600,0,0,th5w::locale::Text(u8"1 \u00b7 \u5f00\u573a\u653b\u51fb")},
  {4,0,10600,7600,0,0,th5w::locale::Text(u8"2 \u00b7 \u5b89\u5168\u5708")},
  {6,0,7600,7600,0,0,th5w::locale::Text(u8"3 \u00b7 \u9b54\u7403\u653b\u51fb 1")},
  {8,0,7600,5400,0,0,th5w::locale::Text(u8"4 \u00b7 \u5206\u8eab\u653b\u51fb 1")},
  {10,0,5400,5400,0,0,th5w::locale::Text(u8"5 \u00b7 \u9b54\u7403\u653b\u51fb 2")},
  {12,0,5400,3400,0,0,th5w::locale::Text(u8"6 \u00b7 \u5206\u8eab\u653b\u51fb 2")},
  {14,0,3400,1200,0,0,th5w::locale::Text(u8"7 \u00b7 \u62a4\u76fe\u5f39\u5e55")},
  {16,0,1200,0,0,0,th5w::locale::Text(u8"8 \u00b7 \u6700\u7ec8\u73af\u5f39")},
 };
 static const Section b6[]={
  {2,0,9400,3700,0,0,th5w::locale::Text(u8"\u68a6\u6708 \u00b7 \u9636\u6bb5 1")},
  {6,0,3700,0,0,0,th5w::locale::Text(u8"\u68a6\u6708 \u00b7 \u6700\u7ec8\u9636\u6bb5")},
  {2,1,18700,14700,0,0,th5w::locale::Text(u8"\u5e7b\u6708 \u00b7 \u9636\u6bb5 1")},
  {3,1,14700,12700,0,0,th5w::locale::Text(u8"\u5e7b\u6708 \u00b7 \u9636\u6bb5 2")},
  {4,1,12700,8900,0,0,th5w::locale::Text(u8"\u5e7b\u6708 \u00b7 \u9636\u6bb5 3")},
  {5,1,8900,5500,0,0,th5w::locale::Text(u8"\u5e7b\u6708 \u00b7 \u9636\u6bb5 4")},
  {7,1,5500,3000,0,0,th5w::locale::Text(u8"\u5e7b\u6708 \u00b7 \u9636\u6bb5 5")},
  {8,1,3000,0,0,0,th5w::locale::Text(u8"\u5e7b\u6708 \u00b7 \u6700\u7ec8\u53d1\u72c2")},
 };
 // TH04 MidBosses: Stages 1..4 and Extra (Stages 5 & 6 have no midboss)
 static const Section m0[]={
  {2,0,800,0,0,0,th5w::locale::Text(u8"\u9636\u6bb5 1")},
 };
 static const Section m1[]={
  {1,0,750,0,0,0,th5w::locale::Text(u8"\u9636\u6bb5 1")},
 };
 static const Section m2[]={
  {1,0,850,0,0,0,th5w::locale::Text(u8"\u9636\u6bb5 1")},
 };
 static const Section m3[]={
  {1,0,1200,0,0,0,th5w::locale::Text(u8"\u9636\u6bb5 1")},
 };
 static const Section m6[]={
  {0,0,-1,0,0,0,th5w::locale::Text(u8"\u9636\u6bb5 1 \u00b7 \u8f68\u9053\u73af\u5f39")},
  {3,0,-1,0,0,0,th5w::locale::Text(u8"\u9636\u6bb5 4 \u00b7 \u53cd\u5f39\u5341\u5b57")},
  {5,0,-1,0,0,0,th5w::locale::Text(u8"\u9636\u6bb5 6 \u00b7 \u9053\u5177\u8865\u7ed9")},
 };
 count=0;const Section* result=0;
 if(warp==1){switch(stage){
 case 0:result=m0;count=sizeof(m0)/sizeof(*m0);break;
 case 1:result=m1;count=sizeof(m1)/sizeof(*m1);break;
 case 2:result=m2;count=sizeof(m2)/sizeof(*m2);break;
 case 3:result=m3;count=sizeof(m3)/sizeof(*m3);break;
 case 6:result=m6;count=sizeof(m6)/sizeof(*m6);break;
 }}else if(warp==2){switch(stage){
 case 0:result=b0;count=sizeof(b0)/sizeof(*b0);break;
 case 1:result=b1;count=sizeof(b1)/sizeof(*b1);break;
 case 2:result=b2;count=sizeof(b2)/sizeof(*b2);break;
 case 3:result=b3;count=sizeof(b3)/sizeof(*b3);break;
 case 4:result=b4;count=sizeof(b4)/sizeof(*b4);break;
 case 5:result=b5;count=sizeof(b5)/sizeof(*b5);break;
 case 6:result=b6;count=sizeof(b6)/sizeof(*b6);break;
 }}return result;
}
inline const Section* SelectedSection(int stage,int warp,int section){int n=0;const Section* list=Sections(stage,warp,n);return section>0&&section<=n?list+section-1:0;}

struct SectionHint {const char* text=nullptr;int values[4]={};};
inline SectionHint AttackHint(int stage,int warp,const Section& section){
 if(warp!=2)return {};
 if(stage==0&&section.phase==3)return {th5w::locale::Text(u8"HP \u2264 %d \u65f6\u53d1\u5f39\u5bc6\u5ea6\u63d0\u5347\u3002"),{700}};
 if(stage==3&&section.variant==0)return {th5w::locale::Text(u8"\u7075\u68a6\u8def\u7ebf Boss\uff08\u9b54\u7406\u6c99\uff09\u3002")};
 if(stage==3&&section.variant==1)return {th5w::locale::Text(u8"\u9b54\u7406\u6c99\u8def\u7ebf Boss\uff08\u7075\u68a6\uff09\u3002")};
 return {};
}
inline const char* BombHint(int stage,int warp,int phase){
 (void)stage;(void)warp;(void)phase;
 return nullptr;
}
inline const char* SectionGlyphs(){return th5w::locale::Text(u8"\u6b63\u5e38\u5f00\u59cb\u9636\u6bb5\u72b6\u6001\u53d1\u72c2\u8fdb\u5165\u65b9\u5f0f\u51fb\u7834\u8d85\u65f6\u89e6\u53d1\u8840\u91cf\u8d77\u59cb\u57c3\u8389\u68a6\u6708\u5e7b\u6708\u7075\u68a6\u9b54\u7406\u6c99");}
} }
