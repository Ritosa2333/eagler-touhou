#pragma once
#include "../Scheme.h"
#include "OriginalFeatures.h"
#include "OriginalText.h"
#include "../../gameLib/Graphic/2DImage.h"
#include <string>
namespace th5w {
// TH04 MAINE verdict and congratulations; scripted endings/staff are CEnding.
class COriginalEnd : public CScheme {
 friend struct PracticeTests;
public:
 enum Mode {Staff,AllCast,VerdictOnly,Congratulations};
 explicit COriginalEnd(Mode mode);
 ~COriginalEnd();
 bool Initialize();
 int Step();
 void Draw();
private:
 Mode m_mode;
 original::RunStats m_stats;
 original::Verdict m_verdict;
 C2DImage* m_background=nullptr;
 unsigned char m_palette[48]{};
 std::string m_grade;
 int m_age=0,m_fadeOut=0;
 bool m_released=false,m_ready=false;
 unsigned short m_lastKey=0;
 void Text(const char* text,int x,int y,int color);
 void Number(const char* value,int x,int y,int color=14);
 void Fraction(unsigned int value,int x,int y,bool percent);
 void DrawVerdict();
};
}
