#pragma once
#include <array>
#include <string>
#include <unordered_map>
#include <vector>
#include "../../gameLib/Graphic/2DImageArray.h"
#include "../../gameLib/CommonFunction/CommonFunctionGraphic.h"
#include "../../gameLib/CommonFunction/CommonFunctionMusicSE.h"
#include "../../gameLib/CommonFunction/CommonFunctionInput.h"
#include "../../gameLib/th5DatFile/bb/BBFile.h"
#include "../../gameLib/th5DatFile/mpn/MPNFile.h"
#include "../../gameLib/th5DatFile/std/STDFile.h"

namespace th5w{

class CStage;

// Legacy callers sometimes draw a slot directly. Keep empty native slots
// distinct from loaded cels while giving those callers a transparent image.
class CStageImageArray : public C2DImageArray
{
public:
	C2DImage* m_emptyImage=nullptr;
	C2DImage* LoadedImage(int slot) { return C2DImageArray::GetImagePtr(slot); }
	C2DImage* GetImagePtr(int slot) {
		auto* image=LoadedImage(slot);
		return image ? image : m_emptyImage;
	}
	void SetImage(int slot,C2DImage* image);
	C2DImage* TakeLastImage();
};

class CStageResource
{
public:
	CStage *m_pStage;
#ifdef __EMSCRIPTEN__
 GLuint m_spriteAtlas=0;
 void RefreshSpriteAtlas();
#endif

//images
public:
	CStageImageArray m_patternArray;
	static constexpr int GhostPattern=72;
	C2DImage* SeatImage(int seat,int pattern);
	int Skin(int seat) const { return m_skin[seat]; }
	const unsigned char* LaserColor(int seat,int phase) const;
	CStageImageArray m_spriteArray;
	C2DImage *m_pImgDotBullet;
	C2DImage *m_pImgDotBulletShadow;
	C2DImage *m_pImgSpark[8];
	C2DImage *m_pImgNumber[12];

	CBBFile *m_pCharaBombBB[2]{};
	CBBFile *m_pStageBB;
	C2DImage* m_backdropIndexZero=nullptr;
	std::vector<unsigned char> m_backdropIndices;
	C2DImage* m_extraBackdrop=nullptr;
	CBBFile* m_gengetsuBB=nullptr;
	C2DImage *m_pImgLogo;

	char m_translatedStageName[7][1000];
	char m_translatedStageBGMName[7][1000];
	char m_translatedStageBossBGMName[7][1000];
	char m_stage4BossPart2BGMNames[2][1000];
	char m_crossRow[1000];

public:
	unsigned char m_palette[48];
	// BFNT loads can replace the software table without calling palette_show.
	unsigned char m_dialoguePalette[48]{};
	bool m_holdDialoguePalette=false;
	const unsigned char* DisplayPalette() const {
		return m_holdDialoguePalette ? m_dialoguePalette : m_palette;
	}

public:
	C2DImageArray m_mpnArray;
	CSTDFile *m_pStageStd;
	unsigned char *m_stageMap;
	// Stage 5 Plane-E compositing needs indices, including equal-RGB entries.
	// Tiles have the same bottom-up row order as CMPNFile's RGBA output;
	// the CDG mask is kept packed in its native bottom-up PL_B order.
	std::vector<unsigned char> m_stage5TileIndices;
	std::array<unsigned char,96*80/8> m_stage5StarMask{};
	bool m_hasStage5StarMask=false;
public:
	void InitImages();
	void InitSpecificImages();
	void LoadStageDataFiles();

public:
	void Initialize();
	void InitTranslation();
	void AppendStagePatterns(const char* name);
	void RefreshPatternColors();
	void ClearStagePatterns();
	void ReleaseDialoguePatterns();
	void ClearStageSprites();
	void LoadBossFaces(int extraSet=0);
	void ReloadBombBackdrop(bool marisa,const unsigned char* colors=nullptr);
	void ApplyBombPaletteTone(int tone);
	void SetGlobalPalette0(unsigned char r,unsigned char g,unsigned char b);
	int ResolveMapTileVRAMOffset(unsigned short imageVO);
	static unsigned char Palette4To8(unsigned int component) {
		// PC-98 DAC: 4 bits -> 6 bits -> RGB8 (bit replication).
		const unsigned int dac=(component<<2)|(component>>2);
		return static_cast<unsigned char>((dac<<2)|(dac>>4));
	}
	bool PlayMusic(const char* stem);
	void StartStageMusic();

private:
	int m_backdropCharacter=-1;
	unsigned char m_backdropPalette[48]{};
	bool m_tileColorsChanged=false;
	void RefreshTileColors();
	GLuint m_bombToneTexture=0;
	GLuint m_planeOrTexture=0;
#ifdef __EMSCRIPTEN__
	GLuint m_bombToneTable=0;
#else
	std::vector<unsigned char> m_bombTonePixels;
#endif
	std::vector<unsigned char> m_planeOrPixels;
	C2DImage* m_emptyImage=nullptr;
	int m_baseMpnTileCount=0;
	std::unordered_map<unsigned short,int> m_customMapTiles;
	std::vector<C2DImage*> m_dialoguePatterns;
	// A portrait may outlive its CD2 slot after the dialogue's clear command.
	struct Portrait {
		std::string bank;
		int cel;
		std::array<unsigned char,48> palette;
	};
	std::unordered_map<C2DImage*,Portrait> m_portraits;
	// Preserve the original BFNT indices. 0xff denotes a transparent pixel.
	struct PatternColors {
		std::vector<unsigned char> indices;
		unsigned used = 0;
	};
	std::array<PatternColors,256> m_patternColors;
	std::array<PatternColors,3> m_otherCharaColors;
	int m_skin[3]{};
	int m_skinSeat[2][3]{{-1,-1,-1},{-1,-1,-1}};
	C2DImage* m_seatImages[3][GhostPattern+1]{};
	void RefreshSeatImages(unsigned changed);
	PatternColors m_duelBackdrop;
	std::array<unsigned char,48> m_patternPalette{};
	bool m_patternsChanged = true;
	unsigned char m_emptyBB[2048]{};
	unsigned char m_emptySTD[8]{};
	unsigned char m_safeScrollSpeeds[256]{};
	unsigned char m_safeMap[32*320]{};
	void LoadPatterns(const char* name,int limit,bool applyPalette);
	C2DImage* LoadSprite(const char* name,int cel,bool noAlpha,unsigned char* palette=nullptr);
	void LoadSpriteBank(const char* name,int first,int end);

public:
	void DrawGauge(int curValue,int fullValue,int drawX,int drawY,float colorR,float colorG,float colorB);
	void DrawEnemyGauge(int drawn);
	void DrawNumber(int numX,int numY,int number,int nDigit,bool leadingZero,bool rightAlign,
					float colorR,float colorG,float colorB);
	void DrawStageObjectImage(C2DImage *pImage,float gameCoordX,float gameCoordY);
	void DrawStageObjectImageColorScaled(C2DImage *pImage,float gameCoordX,float gameCoordY,
										 float colorR,float colorG,float colorB,float opacity=1.f);
	void DrawEnemyHitAt(C2DImage *image,float left,float top,bool pureWhite=false);
	void DrawEnemyHit(C2DImage *image,float gameCoordX,float gameCoordY);
	void DrawStageObjectImageWhiteMask(C2DImage *pImage,float gameCoordX,float gameCoordY);
	void DrawStageObjectImageRedMask(C2DImage *pImage,float gameCoordX,float gameCoordY);
	void DrawDialogueFace(C2DImage* image,int x,int y);
	void DrawStageObjectImagePlaneOR(C2DImage *pImage,float gameCoordX,float gameCoordY,unsigned char planeOrMask,
		const unsigned char* backdropIndices=nullptr);
	void ClearPlayArea(float colorR,float colorG,float colorB);
	void DrawCircle(float gameCoordX,float gameCoordY,float radius,
					float colorR,float colorG,float colorB,bool bSolid,float alpha=1.0f);
	void DrawWarningColumn(int x,int top,const unsigned char* rgb);
	void DrawGrcgLine(int x0, int y0, int x1, int y1, const unsigned char* rgb,
	                  const void* from=nullptr,const void* to=nullptr);
	void DrawLine(float gameCoordSrcX,float gameCoordSrcY,float gameCoordTarX,float gameCoordTarY,
				  float colorR,float colorG,float colorB,float width,const void* tip=nullptr);
	void DrawRectangle(float gameCoordX,float gameCoordY,float width,float height,
					   float colorR,float colorG,float colorB,bool bSolid,float alpha=1.0f);
	void DrawPoint(float gameCoordX,float gameCoordY,float colorR,float colorG,float colorB);
	void DrawPlayAreaMask(unsigned char *pMask,float colorR,float colorG,float colorB);


public:
	C2DImageArray m_txtBBArray;

public:
	CStageResource(CStage *pStage);
	~CStageResource(void);
};

}
