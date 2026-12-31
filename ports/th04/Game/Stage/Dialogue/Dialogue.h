#pragma once
#include <vector>
#include <string>

namespace th5w {
class CStage;
class C2DImage;

class CDialogue
{
	friend class CStage;
	struct Glyph { int x,y; unsigned char first,second; bool gaiji; };
	struct LayerOp {
		enum Kind { Face, Blit } kind;
		int side,x,y;
		C2DImage* image;
		unsigned erasedFaces=0;
	};
	CStage* m_pStage;
	unsigned char* m_pScript=nullptr;
	unsigned char* m_scriptBegin=nullptr;
	unsigned char* m_scriptEnd=nullptr;
	bool m_bRunning=false,m_inBox=false,m_waiting=false,m_exitAfterWait=false;
	unsigned m_confirmHeld=0;
	bool m_waitReleased=false;
	int m_dialogBGFadeTimer=0,m_activeChara=0,m_face[2]={-1,-1};
	int m_x=0,m_y=0,m_charDelay=0,m_refreshFrames=0,m_scene=0;
	int m_fadeTarget=-1,m_fadeInterval=1,m_fadeClock=0,m_shakeFrames=0;
	bool m_fadeAligned=false;
	C2DImage* m_boxImages[3]{};
	std::vector<Glyph> m_words[2];
    std::string m_scriptKey,m_boxKey[2];
    int m_boxIndex=0;
	int m_boxGlyphs=0;
	static int BoxGlyphCount(const unsigned char* p, const unsigned char* end);
	std::vector<LayerOp> m_layerOps;

	void LoadScript(bool badEnding);
	int StepScript(bool fast);
	int StepWithInput(unsigned short input);
	void FinishTraceReplay();
	void FinishScene();
	int Peek() const;
	int Take();
	int Number(int fallback=0);
	int NextNumber();
	void Filename(char (&name)[13]);
	void PutGlyph(unsigned char first,unsigned char second,bool gaiji);

public:
	void Initialize();
	int Step();
	void Draw();
	// Separate PC-98 graphics and TRAM layers for Stage's palette fade pass.
	void DrawGraphics();
	void DrawBoxBackground(int cel) const;
	void DrawText();
	int ShakeOffsetY() const;
	void Run();
	void SetDialogueScript(unsigned char* pScript);
	__forceinline bool IsRunning() {return m_bRunning;}

	CDialogue(CStage* pStage);
	~CDialogue(void);
};
}
