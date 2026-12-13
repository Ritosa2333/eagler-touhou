#pragma once

namespace th5w {

enum {
	FLOATING_TEXT_NONE = -1,
	FLOATING_TEXT_HISCORE,
	FLOATING_TEXT_EXTEND,
	FLOATING_TEXT_BONUS,
	FLOATING_TEXT_FULLPOWER
};

class CStage;

class CFloatingText
{
	friend struct PracticeTests;
	CStage* m_pStage;
	int m_popup=FLOATING_TEXT_NONE, m_popupFrame=0, m_popupNumber=0;
	int m_nextPopup=FLOATING_TEXT_NONE, m_nextPopupNumber=0;

public:
	explicit CFloatingText(CStage* stage);
	void SetTextType(int type, int number=0);
	void Step();
	void Draw() const;
};

}
