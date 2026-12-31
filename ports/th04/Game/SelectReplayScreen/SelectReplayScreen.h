#pragma once
#include "../scheme.h"
#include "../../gameLib/Graphic/2DImageArray.h"
#include "../Replay.h"

#define SELECTREPLAYSCREEN_END_SELECTED_REPLAY 1
#define SELECTREPLAYSCREEN_END_BACK 2
#define SELECTREPLAYSCREEN_END_SAVE_REPLAY_END 3
#define SELECTREPLAYSCREEN_END_SAVE_REPLAY_SKIPPED 4

namespace th5w{

class CSelectReplayScreen : public CScheme
{
friend struct PracticeTests;
protected:
	bool m_bLoadMode;
	unsigned short m_lastKeyState,m_curKeyState;

protected:
	static constexpr int m_nFilePerPage=10;
	static constexpr int m_nPage=100/m_nFilePerPage;
	int m_curPage;
	int m_curCursorPos;
	int m_listUpperLeftX;
	int m_listUpperLeftY;
	bool m_bCurPageRepFileExist[m_nFilePerPage];
	REPLAY_BRIEF_INFO m_repInfo[m_nFilePerPage];

	struct Entry {
		std::string path, name, date, style, difficulty;
		unsigned int time;
		struct Segment { int stage, score; };
		std::vector<Segment> stages;
	};
	struct Column {
		std::vector<Entry> entries;
		int cursor=0;
	};
	Column m_columns[3];
	int m_column=0;
	int m_segment=-1;
	void ReadCatalog();
	void StepBrowser();
	void DrawBrowser();
	void ChooseReplay();
	void Back();

	C2DImage *m_pBGImage;

	bool m_bEnterNameMode;
	int m_curCharX;
	int m_curCharY;
	int m_nameCursorPos;
	int m_selectedSlot;
	int m_curRowY;
	char m_curEnterName[10];

	int m_curScrFade;
	bool m_bQuit;
	int m_quitCode;
	char m_statusError[128]{};

protected:
	void SwitchPage(int pageIdx);
	void StepEnterNameMode();
	void DrawEnterNameMode();

public:
	void Initialize(bool bLoadMode,bool bSwitchMusic);
	int Step();
	void Draw();

public:
	CSelectReplayScreen(void);
	~CSelectReplayScreen(void);
};

}
