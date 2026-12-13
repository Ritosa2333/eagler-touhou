#include "OriginalScenes.h"
#include "OriginalText.h"
#include "../Game.h"
#include "../OP/ScreenSupport.h"
#include "../../gameLib/CommonFunction/CommonFunctionGraphic.h"
#include "../../gameLib/CommonFunction/CommonFunctionInput.h"
#include "../../gameLib/Graphic/PC98Font.h"
#include "../../gameLib/Graphic/Th5ExtFont.h"
#include <algorithm>
#include <cstdio>
#include <cstring>

namespace th5w {
COriginalEnd::COriginalEnd(Mode mode):m_mode(mode),m_stats(original::Stats()),m_verdict(original::Evaluate(m_stats)){}
COriginalEnd::~COriginalEnd(){if(m_background)m_background->Destroy();}
bool COriginalEnd::Initialize(){
 // Keep the legacy enum ABI, but never request TH05 STF/EXED resources.
 if(m_mode!=VerdictOnly&&m_mode!=Congratulations)return false;
 char name[16]="UDE.PI";
 if(m_mode==Congratulations){
  const int rank=(CGame::GVar().m_playStage==6||m_stats.stage==6)?4:std::clamp(CGame::GVar().m_playDifficulty,0,3);
  std::snprintf(name,sizeof(name),"CONG%d%d.PI",CGame::GVar().m_playChara&1,rank);
 }
 auto* pack=CGame::s_pCurGame->FindResource(name);
 op::IndexedPI picture;op::Palette palette{};
 m_ready=pack&&picture.Load(*pack,name,palette);
 if(m_ready){std::copy(palette.begin(),palette.end(),m_palette);m_background=picture.Image(palette);m_ready=m_background!=nullptr;}
 if(m_mode==VerdictOnly){
  // sub_BB81 reads exactly one 30-byte record. No TH05 second comment.
  auto* data=CGame::s_pCurGame->FindResource("_UDE.TXT");
  if(data){
   const int id=data->GetChildFileIndex("_UDE.TXT"),offset=std::clamp(m_verdict.row,0,25)*30;
   if(id>=0&&data->GetChildFileLength(id)>=offset+30){
    const auto* text=data->GetChildFileContentPointer(id)+offset;
    m_grade.assign(reinterpret_cast<const char*>(text),30);
    const auto end=m_grade.find_first_of("\r\n\0",0,3);
    if(end!=std::string::npos)m_grade.resize(end);
    // _UDE records are padded to 28 bytes before CRLF; translations omit right padding.
    while(!m_grade.empty()){
     if(m_grade.back()==' ')m_grade.pop_back();
     else if(m_grade.size()>=2 && m_grade.compare(m_grade.size()-2,2,"\x81\x40")==0)m_grade.resize(m_grade.size()-2);
     else break;
    }
   }
  }
 }
 m_lastKey=CCommonFunctionInput::GetAllKeyState()&static_cast<unsigned short>(~0xC0);
 return m_ready;
}
int COriginalEnd::Step(){
 CGame::s_pCurGame->m_fpsLimit=56;CGame::s_pCurGame->SetVSYNC(false);
 if(!m_ready)return 1;
 ++m_age;
 // ReC98 th04/hardware/input_w.cpp & input_s.asm: key_det excludes Shift (0x40) and Ctrl (0x80).
 const unsigned short det=CCommonFunctionInput::GetAllKeyState()&static_cast<unsigned short>(~0xC0);
 // palette_black_in(4): 17 six-percent steps; then grade delay of 64.
 // Congratulations instead uses black_in(1) and has no minimum key wait.
 const int ready=m_mode==Congratulations?17:68+(m_verdict.valid?64:0);
 if(m_age>=ready){
  if(!det)m_released=true;
  if(!m_fadeOut&&m_released&&(det&~m_lastKey))m_fadeOut=1;
 }
 m_lastKey=det;
 if(m_fadeOut&&++m_fadeOut>(m_mode==Congratulations?68:34))return 1;
 return 0;
}
void COriginalEnd::Text(const char* text,int x,int y,int color){
 const auto* rgb=m_palette+color*3;
 if(auto* tr=locale::Line(text)) locale::Print(tr,x,y+40,rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f,2);
 else locale::Original(text,x,y+40,rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f,2);
}
void COriginalEnd::Number(const char* value,int x,int y,int color){
 const auto* rgb=m_palette+color*3;
 for(int i=0;value[i];++i)if(value[i]>='0'&&value[i]<='9')
  CTh5ExtFont::DrawExtChar(0xa0+value[i]-'0',x+i*16,y+40,rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f);
}
void COriginalEnd::Fraction(unsigned int value,int x,int y,bool percent){
 char digits[16];std::snprintf(digits,sizeof(digits),"%3u",value/10000);Number(digits,x,y);
 std::snprintf(digits,sizeof(digits),"%02u",(value%10000)/100);Number(digits,x+64,y);
 Text(original::VerdictDecimal,x+48,y,14);
 if(percent)Text(original::VerdictPercent,x+96,y,14);
}
void COriginalEnd::DrawVerdict(){
 using namespace original;
 const int tops[]={48,72,96,120,144,168,192,216,240,264,288,336};
 const auto centered=[&](const char* key,int y,int originalX){
  const auto* tr=locale::Line(key);
  Text(key,tr?160-locale::Pixels(tr)/2:originalX,y,15);
 };
 centered(VerdictLabels[0],tops[0],16);
 for(int i=1;i<12;++i)Text(VerdictLabels[i],16,tops[i],15);
 const int rank=m_stats.stage==6?4:std::clamp(m_stats.difficulty,0,3);
 const auto* rgb=m_palette+14*3;
 if(locale::LanguageIndex(locale::GameLanguage())>=2){
  const char* levels[]={u8"\u7b80\u5355",u8"\u666e\u901a",u8"\u56f0\u96be",u8"\u75af\u72c2",u8"\u989d\u5916"};
  const auto* name=locale::Text(levels[rank]);
  locale::Print(name,288-locale::Pixels(name),112,rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f,2);
 }else CTh5ExtFont::DrawExtString(VerdictDifficulties[rank],7,176,72+40,rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f);
 // sub_B81D uses exactly eight cells (and suppresses even the units zero).
 // Its top BCD digit is binary on overflow, just like the resident score.
 unsigned char score[8];unsigned points=(std::max)(0,m_stats.finalScore);
 for(int i=7;i>0;--i){score[i]=static_cast<unsigned char>(points%10);points/=10;}
 score[0]=static_cast<unsigned char>(points);
 bool nonzero=false;
 for(auto& digit:score){nonzero=nonzero||digit;digit=nonzero?static_cast<unsigned char>(0xa0+digit):2;}
 CTh5ExtFont::DrawExtString(score,8,160,96+40,rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f);
 char value[32];Text(VerdictPoint,288,96,14);
 std::snprintf(value,sizeof(value),"%3u",m_stats.misses);Number(value,240,120);Text(VerdictTimes,288,120,14);
 std::snprintf(value,sizeof(value),"%3u",m_stats.bombs);Number(value,240,144);Text(VerdictTimes,288,144,14);
 for(int i=0;i<6;++i)Fraction(m_verdict.fractions[i],192,168+24*i,true);
 if(m_verdict.valid){
  Fraction(m_verdict.skill,192,336,false);Text(VerdictPoint,288,336,14);
  if(m_age>=132)centered(m_grade.c_str(),360,64);
 }else{
  Text(VerdictInvalid,192,336,14);centered(VerdictLabels[12],360,64);
 }
}
void COriginalEnd::Draw(){
 glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);
 if(!m_ready)return;
 m_background->Draw(0,40);
 // UDE's fade completes before any foreground text is drawn.
 if(m_mode==VerdictOnly&&m_age>=68)DrawVerdict();
 const int speed=m_mode==Congratulations?1:4;
 const int tone=(std::min)(100,(m_age/speed)*6);
 CCommonFunctionGraphic::ScreenFade(float(tone));
 if(m_fadeOut){const int speedOut=m_mode==Congratulations?4:2;
  CCommonFunctionGraphic::ScreenFade(float((std::max)(0,100-(m_fadeOut/speedOut)*6)));}
}
}
