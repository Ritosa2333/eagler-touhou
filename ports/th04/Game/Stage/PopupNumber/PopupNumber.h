#pragma once

namespace th5w{

#define POPUP_NUMBER_MAX_DIGIT 6
#define POPUP_NUMBER_WHITE_COUNT 200
#define POPUP_NUMBER_YELLOW_COUNT 200
#define POPUP_NUMBER_N_RECORD (POPUP_NUMBER_WHITE_COUNT+POPUP_NUMBER_YELLOW_COUNT)
typedef struct strPOPUP_NUMBER{
	unsigned char flag;
	unsigned char age;
	float curX;
	float curY;
	float lastY;
	unsigned char nDigit;
	unsigned char digits[POPUP_NUMBER_MAX_DIGIT];
	bool times2;
}POPUP_NUMBER;

class CStage;

class CPopupNumber
{
friend class CStage;

protected:
	CStage *m_pStage;
	POPUP_NUMBER m_numbers[POPUP_NUMBER_N_RECORD];
	int m_visibleSlots[POPUP_NUMBER_N_RECORD];
	int m_visibleCount;
	unsigned char m_whiteCursor;
	unsigned char m_yellowCursor;

public:
	enum class Color { White, Yellow };
	void AddNumber(float origX,float origY,int number,Color color,bool times2=false);
	void Initialize();
	void Step();
	void Draw();

public:
	CPopupNumber(CStage *pStage);
	~CPopupNumber(void);
};

}
