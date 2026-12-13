#pragma once
#include <vector>

namespace th5w{

class CStage;
class C2DImage;

class CBackground
{
friend class CStage;
friend struct PracticeTests;

protected:
	CStage *m_pStage;
#ifdef __EMSCRIPTEN__
	C2DImage* m_tileAtlas=nullptr;
	int m_tileAtlasCount=-1;
	unsigned char m_tileAtlasPalette[48]{};
	void RefreshTileAtlas();
#endif

protected:
	unsigned short *m_mapTileIdxArray;
	int m_curPos;
	// Position displayed for the current body, before its end-of-frame scroll.
	int m_renderPos;
	int m_renderFraction;
	int m_curSpeed;
	int m_curDeltaPixel;
	unsigned char m_scrollFraction;
	int m_scrollLine;
	int m_previousTileRow;
	int m_tileRowInSection;
	int m_speedCursor;
	bool m_bDraw;
	bool m_bForceDraw;
	// ReC98 tile.hpp: 25x24 scroll-ring override; Snapshotted pre-actor so
	// midboss/enemy tile mutations become visible on the following frame
	// and are overwritten when scrolling advances past that ring row.
	short m_tileRingOverride[25][24];
	short m_tileRingDrawOverride[25][24];
	// stage4_render() state belongs to simulation, never to Draw().
	int m_stage4CarpetLightLevel;
	int m_stage4CarpetLightingCel;
	int m_stage4CarpetLastFrame;
	// The ring and dirty flags are shared, but the rendered scanlines are not.
	// ReC98 tile.hpp:21-43; redraw.asm:19-36; sub_AB88 page flip.
	unsigned char m_stage4CarpetRing[25][24];
	unsigned char m_stage4CarpetPages[2][400][24];
	bool m_stage4CarpetDirty[50][24];
	int m_stage4CarpetPage;
	int m_stage4CarpetPageScroll[2];
	int m_stage4CarpetPreviousDelta;
	bool m_stage4CarpetStepped;
	void ResetStage4Carpet();
	void UpdateStage4CarpetLighting();
	void RenderStage4CarpetFrame(int frame, int pos, int scroll);
	void ScrollStage4Carpet(int oldPos, int newPos, int scroll, int delta);
	void DrawStage4Carpet();
	// stage5_render()'s Q12.4 centers, advanced once per simulation frame.
	int m_stage5StarY[3];
	C2DImage* m_stage5StarComposite=nullptr;
	// UploadToTexture consumes its CPU buffer, so retain a separate tightly
	// packed 384x368 buffer for subsequent glTexSubImage2D updates.
	std::vector<unsigned char> m_stage5StarPixels;
public:
	__forceinline int GetLastScrollDeltaPixel() {return m_curDeltaPixel;}
	__forceinline int GetCurScrollSpeed() {return m_curSpeed;}
	__forceinline int GetScrollSubpixelLine() const {return m_scrollFraction;}
	__forceinline void SetDraw(bool enable) {m_bDraw=enable;}
	__forceinline void ForceDrawFirstScreen(bool enable) {m_bForceDraw=enable;}
	__forceinline void SetCurScrollSpeed(int speed) {m_curSpeed=speed;}
	void SetTileAtPlayfield(int localX, int localY, unsigned char tileIdx);
	void SetTileRingVO(int localX, int localY, unsigned short imageVO);
	void SnapshotPreActor();
	void DrawStage5Stars(const C2DImage* backdrop, int baseRow=0, int yOff=0);
public:
	void Initialize();
	void Step();
	void Draw();
public:
	CBackground(CStage *pStage);
	~CBackground(void);
};

}
