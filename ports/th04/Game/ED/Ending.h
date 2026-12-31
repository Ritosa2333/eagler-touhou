#pragma once
#include "../Scheme.h"
#include "../OP/ScreenSupport.h"
#include "../Original/OriginalText.h"
#include "../../gameLib/Graphic/2DImage.h"
#include <array>
#include <memory>
#include <vector>

namespace th5w {

class CEnding : public CScheme
{
	using Image=std::shared_ptr<C2DImage>;
	using Palette=std::array<unsigned char,48>;
	struct Picture { Image image; int quarter=-1; };
	struct Glyph { int x,y; unsigned char a,b,color,weight; bool gaiji; };
	enum class Scene { Done, Script, Staff };

	Scene m_scene=Scene::Done;
	const unsigned char* m_script=nullptr;
	const unsigned char* m_scriptEnd=nullptr;
	unsigned short m_lastKey=0;
	unsigned short m_lastWaitKey=0;
	bool m_fast=false;
	bool m_pictureFadeFast=false;
	bool m_textFadeFast=false;
	bool m_waitFast=false;
	bool m_shakeFast=false;
	std::string m_translation;
	int m_pageIndex=0;
	Palette m_palette{},m_picturePalette{};
	Image m_loadedImage,m_background,m_boxBgSnapshot;
	struct IndexedImage { Image image; op::IndexedPI indices; };
	std::vector<IndexedImage> m_indexedImages;
	Picture m_picture,m_previousPicture;
	std::vector<Glyph> m_text;
	int m_x=80,m_y=320,m_color=15,m_textInterval=1,m_weight=2;
	int m_displayPage=0; // ReC98 \vp dual VRAM display page (0 or 1).
	bool m_drawBoxBgSnapshot=false; // ReC98 \@ retains box_bg snapshot for later ClearText.
	std::size_t m_visibleText=0,m_revealText=0;
	int m_textFade=0,m_pictureFade=0,m_pictureFadeTotal=0;
	int m_wait=0,m_waitMeasure=-1,m_shake=0;
	bool m_waitKey=false,m_clearAfterWait=false,m_waitReleased=false;
	int m_tone=100,m_fadeTarget=100,m_fadeStart=100,m_fadeInterval=1,m_fadeClock=0;
	bool m_fadeActive=false,m_fadeAligned=false;
	int m_pendingTone=-1;
	bool m_musicLoaded=false;

	std::array<Image,2> m_staffBackgrounds;
	std::array<Palette,2> m_staffPalettes{};
	std::array<Image,9> m_staffCards;
	std::array<std::array<Image,4>,9> m_staffPlanes;
	int m_staffAngle=0;
	unsigned m_staffVisible=0;
	int m_staffPage=0,m_staffCue=0,m_staffAge=0,m_staffWait=0;

	int Peek() const;
	int Take();
	int ReadNumber(int fallback=0);
	int ReadNumberComma(int fallback=0);
	void ReadFilename(char (&name)[64]);
	void PlayMusic(char* stem);
	int CurrentMeasure() const;
	int Finish();
	int StepScript();
	void ClearText(bool restoreBoxBg=false);
	bool ShowText(int wait,bool key,bool clear,bool fade=true);
	void PutGlyph(int a,int b,bool gaiji);
	void StartFade(int from,int to,int interval);
	void PictureOp();
	void PruneUnusedImages();
	int StartStaff();
	void LoadStaffCard(int card);
	int StepStaff();
	void DrawStaff();
	void DrawStaffCard(int card,int distance,int effect,int angle);
	static std::array<Image,4> LoadPlanes(char* name);

	Image LoadPI(char* name,Palette& palette);
	void ApplyPalette();
	static Image LoadCard(char* name,Palette& palette);
	void DrawPicture(const Picture& picture,int dy,float alpha) const;
	void DrawBoxBgSnapshot(int dy) const;

public:
	void Initialize(int edType);
	int Step() override;
	void Draw() override;
	CEnding();
	~CEnding() override;
};

}
