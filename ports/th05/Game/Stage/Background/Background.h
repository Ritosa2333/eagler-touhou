#pragma once

namespace th5w{

class CStage;
class C2DImage;

class CBackground
{
friend class CStage;
friend struct PracticeTests;

protected:
	CStage *m_pStage;
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
 C2DImage* m_tileAtlas=nullptr;
#endif

protected:
	unsigned char *m_mapTileIdxArray;
	int m_curPos;
	int m_curSpeed;
	int m_curDeltaPixel;
	bool m_bDraw;
	bool m_bForceDraw;
public:
	__forceinline int GetLastScrollDeltaPixel() {return m_curDeltaPixel;}
	__forceinline int GetCurScrollSpeed() {return m_curSpeed;}
	__forceinline void SetDraw(bool enable) {m_bDraw=enable;}
	__forceinline void ForceDrawFirstScreen(bool enable) {m_bForceDraw=enable;}
public:
	void Initialize();
	void Step();
	void Draw();
public:
	CBackground(CStage *pStage);
	~CBackground(void);
};

}
