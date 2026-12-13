#include "FloatingText.h"
#include "../Stage.h"
#include "../../../gameLib/Graphic/Th5ExtFont.h"
#include <algorithm>

namespace th5w {
namespace {
constexpr unsigned char POPUP_STRINGS[][8]={
	{0x40,0x41,0x42,0x43,0x44,0x45,0x46,0x47}, {0x48,0x49,0x4a,0x4b,0x4c},
	{0x58,0x59,0x5a,0x5b}, {0x50,0x51,0x52,0x53,0x54,0x55,0x56,0x57}
};
constexpr int POPUP_LENGTHS[]={8,5,4,8};
}

CFloatingText::CFloatingText(CStage* stage) : m_pStage(stage) {}

void CFloatingText::SetTextType(int type, int number)
{
	// TH04 has one pending ID. For example, a score extend supersedes
	// a high-score message from the same update (scoreupd.asm:152-166).
	if (type < FLOATING_TEXT_HISCORE || type > FLOATING_TEXT_FULLPOWER) return;
	m_nextPopup=type;
	m_nextPopupNumber=number;
}

void CFloatingText::Step()
{
	// ReC98 th04/main/hud/overlay.cpp:449-491. Keep the current
	// message for at least 64 frames. The same ID replaces any pending
	// change and updates bonus points without restarting the timer.
	if (m_popup>=0) {
		++m_popupFrame;
		if (m_nextPopup==m_popup) {
			m_popupNumber=m_nextPopupNumber;
			m_nextPopup=-1;
		}
		if (m_popupFrame>=128) m_popup=-1;
	}
	if (m_nextPopup>=0 && (m_popup<0 || m_popupFrame>=64)) {
		m_popup=m_nextPopup;
		m_popupNumber=m_nextPopupNumber;
		m_popupFrame=0;
		m_nextPopup=-1;
	}
}

void CFloatingText::Draw() const
{
	if (m_popup<0) return;
	const int len=POPUP_LENGTHS[m_popup];
	const int right=m_pStage->m_playAreaUpperLeftX+384;
	const int y=m_pStage->m_playAreaUpperLeftY+16;
	const int dest=right-192-(m_popup==FLOATING_TEXT_BONUS?96:len*8);
	const int n=std::min(len,m_popupFrame+1);
	const int x=std::max(dest,right-16*(m_popupFrame+1));
	CTh5ExtFont::DrawExtString(POPUP_STRINGS[m_popup],n,x,y,1,1,1);
	if (x==dest && m_popup==FLOATING_TEXT_BONUS)
		m_pStage->m_pStageRes->DrawNumber(right-192,y,m_popupNumber,8,false,true,1,1,1);
}

}
