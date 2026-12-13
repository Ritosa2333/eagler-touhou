#include ".\background.h"
#include "../Stage.h"
#include "../Boss/Boss.h"
#include "../../Game.h"
#include <algorithm>
#include <cstring>

namespace th5w{
namespace {
// stages.cpp:125-133,211-225: 8 cels x 4 bodies, two waves. The
// first mod4==0 advances empty cel 0 immediately, hence the minus 4.
constexpr int CARPET_LIGHTING_START=1664;
constexpr int CARPET_LIGHTING_END=CARPET_LIGHTING_START+2*8*4-4;
// ReC98 th04_main.asm: CARPET_TILE_IMAGE_VOS, converted from VRAM offsets
// with the same x*25+y mapping as the MAP loader below (25 tiles per column).
constexpr unsigned char CARPET_TILE_INDICES[3][24]={
	{ 0, 0, 0,48, 0,48, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,49, 0,49, 0, 0, 0},
	{36,35,34,50,34,50,34,34,34,34,34,34,34,34,34,34,34,34,51,34,51,34,35,36},
	{39,38,37,52,37,52,37,37,37,37,37,37,37,37,37,37,37,37,53,37,53,37,38,39}
};
// 2 = untouched, 1 = replace now, 0 = retain the earlier replacement.
// Preserve the original mask verbatim, including cel 5's column 2 value.
constexpr unsigned char CARPET_LIGHTING_ANIM[8][24]={
	{2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2},
	{2,2,2,2,2,2,2,2,2,2,2,1,1,2,2,2,2,2,2,2,2,2,2,2},
	{2,2,2,2,2,2,2,2,2,1,1,0,0,1,1,2,2,2,2,2,2,2,2,2},
	{2,2,2,2,2,2,2,1,1,0,0,0,0,0,0,1,1,2,2,2,2,2,2,2},
	{2,2,2,2,2,1,1,0,0,0,0,0,0,0,0,0,0,1,1,2,2,2,2,2},
	{2,2,0,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,2,2,2},
	{2,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,2},
	{1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1}
};
}

CBackground::CBackground(CStage *pStage)
{
	m_mapTileIdxArray=NULL;
	m_pStage=pStage;
	Initialize();
}

CBackground::~CBackground(void)
{
	if (m_stage5StarComposite) m_stage5StarComposite->Destroy();
#ifdef __EMSCRIPTEN__
 if(m_tileAtlas)m_tileAtlas->Destroy();
#endif
	if (m_mapTileIdxArray)
		delete[] m_mapTileIdxArray;
	m_mapTileIdxArray=NULL;
}

void CBackground::Initialize()
{
	delete[] m_mapTileIdxArray;
	m_mapTileIdxArray=NULL;
	if (m_pStage->m_pStageRes->m_stageMap!=NULL)
	{
		int nBlock=m_pStage->m_pStageRes->m_pStageStd->m_nBGBlockIdx;
		m_mapTileIdxArray=new unsigned short[nBlock*5*24];
		for (int i=0;i<nBlock;i++)
		{
			// TH04 STD section IDs are direct indices (not doubled as in TH05).
			int blockIdx=m_pStage->m_pStageRes->m_pStageStd->m_pBGBlockIdxArray[i];
			if (blockIdx<0||blockIdx>=32) blockIdx=0;
			unsigned char *ptr=m_pStage->m_pStageRes->m_stageMap+blockIdx*320;
			for (int j=0;j<5;j++)
			{
				for (int k=0;k<24;k++)
				{
					const unsigned short v=static_cast<unsigned short>(ptr[k*2]|(ptr[k*2+1]<<8));
					const int patternIdx=m_pStage->m_pStageRes->ResolveMapTileVRAMOffset(v);
					m_mapTileIdxArray[i*120+(4-j)*24+k]=static_cast<unsigned short>(patternIdx);
				}
				ptr+=64;
			}
		}
	}
#ifdef __EMSCRIPTEN__
	m_tileAtlasCount=-1;
#endif
	m_curPos=0;
	m_renderPos=0;
	m_renderFraction=0;
	{
		const auto* std=m_pStage->m_pStageRes->m_pStageStd;
		// std_load assigns the chunk's count byte, not its first speed.
		m_curSpeed=std->m_nBGScroolSpeed;
	}
	m_curDeltaPixel=0;
	m_scrollFraction=0;
	m_scrollLine=m_previousTileRow=m_tileRowInSection=0;
	m_speedCursor=4;
	m_bDraw=true;
	m_bForceDraw=false;
	for (int r=0;r<25;r++) for (int c=0;c<24;c++)
		m_tileRingOverride[r][c]=m_tileRingDrawOverride[r][c]=-1;
	ResetStage4Carpet();
	const int starY[3]={320,40,190}; // th04_main.asm's stage initialization.
	for (int i=0;i<3;i++) m_stage5StarY[i]=starY[i]<<4;
	if (CGame::GVar().m_playStage==4 && m_pStage->m_pStageRes->m_hasStage5StarMask) {
		m_stage5StarPixels.assign(384*368*4,0);
		if (!m_stage5StarComposite) {
			m_stage5StarComposite=C2DImage::Create2DImage(384,368);
			memset(m_stage5StarComposite->GetDataPointer(),0,384*368*4);
			// C2DImage allocates a 512x512 POT texture, retaining 384x368 UVs.
			m_stage5StarComposite->UploadToTexture();
		}
	}
}

void CBackground::ResetStage4Carpet()
{
	m_stage4CarpetLightLevel=m_stage4CarpetLightingCel=0;
	m_stage4CarpetLastFrame=-1;
	m_stage4CarpetPage=0;
	m_stage4CarpetPageScroll[0]=m_stage4CarpetPageScroll[1]=0;
	m_stage4CarpetPreviousDelta=0;
	m_stage4CarpetStepped=false;
	for (int y=0;y<25;y++) for (int x=0;x<24;x++) {
		m_stage4CarpetRing[y][x]=CARPET_TILE_INDICES[0][x];
		for (int p=0;p<2;p++) for (int dy=0;dy<16;dy++)
			m_stage4CarpetPages[p][y*16+dy][x]=CARPET_TILE_INDICES[0][x];
	}
	memset(m_stage4CarpetDirty,0,sizeof(m_stage4CarpetDirty));
}

void CBackground::UpdateStage4CarpetLighting()
{
	m_stage4CarpetStepped=false;
	if (CGame::GVar().m_playStage!=3) return;
	const int frame=m_pStage->GetCurFrameCount();
	if (frame==m_stage4CarpetLastFrame) return;
	if (frame!=m_stage4CarpetLastFrame+1) {
		// A seek resets/replays ONLY render state. Mirror the retail STD
		// scroll stream (sub_CCD6:1840-1855, sub_B835:1091-1111) locally;
		// never rewind gameplay scroll, actors, inputs, or RNG.
		ResetStage4Carpet();
		const auto* std=m_pStage->m_pStageRes->m_pStageStd;
		int pos=0,scroll=0,fraction=0,speed=std->m_nBGScroolSpeed;
		int previousRow=0,rowInSection=0,cursor=4;
		for (int f=0;f<frame && f<=CARPET_LIGHTING_END+2;f++) {
			RenderStage4CarpetFrame(f,pos,scroll);
			const int oldPos=pos;
			fraction=static_cast<unsigned char>(fraction+speed);
			int delta=0;
			if (fraction>=16) {
				delta=fraction>>4; fraction&=15;
				scroll=(scroll-delta+400)%400; pos+=delta*16;
			}
			if (delta && speed && scroll/16!=previousRow) {
				previousRow=scroll/16;
				if (--rowInSection<0) {
					rowInSection=4; ++cursor;
					speed=cursor<std->m_nBGScroolSpeed ? std->m_pBGScrollSpeedArray[cursor] : 0;
					if (!speed) scroll=0;
				}
			}
			ScrollStage4Carpet(oldPos,pos,scroll,delta);
		}
	}
	RenderStage4CarpetFrame(frame,m_renderPos,m_scrollLine);
	m_stage4CarpetStepped=true;
}

void CBackground::RenderStage4CarpetFrame(int frame, int pos, int scroll)
{
	(void)pos;
	m_stage4CarpetPage=frame&1;
	const int previousScroll=m_stage4CarpetPageScroll[m_stage4CarpetPage];
	m_stage4CarpetPageScroll[m_stage4CarpetPage]=scroll;
	// ReC98 th04_main.asm:367,386,427-429,1823-1834:
	// tiles_render consumes dirty bits onto _page_back BEFORE stage4_render
	// modifies tile_ring and sets dirty bits; graph_scrollup + graph_showpage
	// then display THIS completed _page_back with its pre-scroll scroll_line.
	for (int y=0;y<50;y++) for (int x=0;x<24;x++) {
		if (!m_stage4CarpetDirty[y][x]) continue;
		for (int dy=0;dy<8;dy++)
			m_stage4CarpetPages[m_stage4CarpetPage][y*8+dy][x]=m_stage4CarpetRing[y/2][x];
		m_stage4CarpetDirty[y][x]=false;
	}
	if (frame<=CARPET_LIGHTING_END+1) {
		// stages.cpp:184-203: only the incoming row and mask 2 are overridden.
		// Mask 0 intentionally retains fully lit MAP tiles.
		const int row=scroll/16;
		for (int x=0;x<24;x++) if (CARPET_LIGHTING_ANIM[m_stage4CarpetLightingCel][x]==2)
			m_stage4CarpetRing[row][x]=CARPET_TILE_INDICES[m_stage4CarpetLightLevel][x];
		// inv.asm:54-114 uses the previous scroll position on this page.
		// stage4_render invalidates a 384x2 box around local (192,0).
		for (int py=15;py<17;py++)
			std::fill_n(m_stage4CarpetDirty[((previousScroll+py)%400)/8],24,true);
		if (frame<=1) {
			for (auto& r:m_stage4CarpetRing) std::copy_n(CARPET_TILE_INDICES[0],24,r);
			memset(m_stage4CarpetDirty,1,sizeof(m_stage4CarpetDirty));
			m_stage4CarpetLightLevel=m_stage4CarpetLightingCel=0;
		} else if ((m_stage4CarpetLightLevel==0 && frame>=CARPET_LIGHTING_START) || m_stage4CarpetLightLevel==1) {
			// stages.cpp:47-127: change the ring and dirty bits AFTER drawing.
			for (int x=0;x<24;x++) if (CARPET_LIGHTING_ANIM[m_stage4CarpetLightingCel][x]==1) {
				for (auto& r:m_stage4CarpetRing) r[x]=CARPET_TILE_INDICES[m_stage4CarpetLightLevel+1][x];
				for (auto& r:m_stage4CarpetDirty) r[x]=true;
			}
			if (frame%4==0 && ++m_stage4CarpetLightingCel==8) {
				++m_stage4CarpetLightLevel;
				m_stage4CarpetLightingCel=0;
			}
		}
	}
	m_stage4CarpetLastFrame=frame;
}

void CBackground::ScrollStage4Carpet(int oldPos, int newPos, int scroll, int delta)
{
	// sub_B835:1091-1135 loads an unmodified MAP row on a tile boundary.
	if (newPos/256!=oldPos/256) {
		const int rows=m_pStage->m_pStageRes->m_pStageStd->m_nBGBlockIdx*5;
		const int row=std::clamp(newPos/256+24,0,rows-1);
		std::copy_n(m_mapTileIdxArray+row*24,24,m_stage4CarpetRing[scroll/16]);
	}
	// sub_BAEE:1284-1371 copies incoming lines on this page, including the
	// preceding frame's delta, AFTER stage_render.
	const int count=delta+m_stage4CarpetPreviousDelta;
	for (int i=0;i<count;i++) {
		const int y=(scroll+i)%400;
		std::copy_n(m_stage4CarpetRing[y/16],24,m_stage4CarpetPages[m_stage4CarpetPage][y]);
	}
	m_stage4CarpetPreviousDelta=delta;
}

void CBackground::DrawStage4Carpet()
{
	// Physical raster order for the current body's completed page and its
	// pre-scroll scroll register (ReC98 sub_CCD6:1826-1834, sub_AB88:429).
	// Paused/repeated Draws do not consume dirty flags or animation cels.
	const int page=m_stage4CarpetPage;
	const int scroll=m_stage4CarpetPageScroll[page];
	for (int top=0;top<400;) {
		const int y=(top+scroll)%400;
		int height=1;
		while (height<16-y%16 && top+height<400 &&
			memcmp(m_stage4CarpetPages[page][y],
				m_stage4CarpetPages[page][y+height],24)==0) ++height;
		for (int x=0;x<24;x++) {
			const int tile=m_stage4CarpetPages[page][y][x];
			float u0=0,u1=1,v0=float(16-y%16-height)/16,v1=float(16-y%16)/16;
#ifdef __EMSCRIPTEN__
			if (m_tileAtlas) {
				glBindTexture(GL_TEXTURE_2D,m_tileAtlas->GetTexID());
				u0=float(tile%16)/16; u1=u0+1.f/16;
				v0=(tile/16+v0)/16; v1=(tile/16+v1)/16;
			} else
#endif
			glBindTexture(GL_TEXTURE_2D,m_pStage->m_pStageRes->m_mpnArray.GetImagePtr(tile)->GetTexID());
			const float left=float(m_pStage->m_playAreaUpperLeftX+x*16);
			const float bottom=float(CGame::s_pCurGame->m_gameWindow.m_height-
				(m_pStage->m_playAreaUpperLeftY-16+top+height));
			glBegin(GL_QUADS);
			glTexCoord2f(u0,v0);glVertex2f(left,bottom);
			glTexCoord2f(u1,v0);glVertex2f(left+16,bottom);
			glTexCoord2f(u1,v1);glVertex2f(left+16,bottom+height);
			glTexCoord2f(u0,v1);glVertex2f(left,bottom+height);
			glEnd();
		}
		top+=height;
	}
}

void CBackground::Step()
{
	// sub_AB88 renders body f with the old scroll_line; sub_CCD6 then
	// advances gameplay scroll for body f+1. Draw may run after this Step.
	m_renderPos=m_curPos;
	m_renderFraction=m_scrollFraction;
	UpdateStage4CarpetLighting();
	if (CGame::GVar().m_playStage==4) {
		const bool bossBackdrop=m_pStage->m_pBoss!=NULL &&
			m_pStage->m_pBoss->GetCurPhase()>=1 && m_pStage->m_pBoss->GetCurPhase()<0xfe;
		if (!bossBackdrop) for (int s=0;s<3;s++) {
			// Native stage5_render increments before blitting, including frame 0.
			m_stage5StarY[s]+=4<<4;
			if (m_stage5StarY[s]>=(400<<4)) m_stage5StarY[s]-=400<<4;
		}
	}
	// sub_CCD6 runs at frame end; enemies consume this delta next frame.
	m_curDeltaPixel=0;
	m_scrollFraction=static_cast<unsigned char>(m_scrollFraction+m_curSpeed);
	if (m_scrollFraction>=16) {
		m_curDeltaPixel=m_scrollFraction>>4;
		m_scrollFraction&=15;
		m_scrollLine-=m_curDeltaPixel;
		if (m_scrollLine<0) m_scrollLine+=400;
		const int oldQ=m_curPos/256;
		m_curPos+=m_curDeltaPixel*16;
		const int newQ=m_curPos/256;
		for (int q=oldQ+1;q<=newQ;q++) {
			const int ringRow=((-q)%25+25)%25;
			for (int c=0;c<24;c++) m_tileRingOverride[ringRow][c]=-1;
		}
	}
	// sub_B835: the first changed row underflows 0 -> 4 and reads speed[5].
	if (m_curDeltaPixel && m_curSpeed && m_scrollLine/16!=m_previousTileRow) {
		m_previousTileRow=m_scrollLine/16;
		if (--m_tileRowInSection<0) {
			m_tileRowInSection=4;
			++m_speedCursor;
			const auto* std=m_pStage->m_pStageRes->m_pStageStd;
			m_curSpeed=m_speedCursor<std->m_nBGScroolSpeed
				? std->m_pBGScrollSpeedArray[m_speedCursor] : 0;
			if (!m_curSpeed) {
				// ReC98 th04_main.asm:1103-1113. The terminal speed byte
				// resets scroll_line without loading the next row. Keep
				// the last displayed position, but preserve scroll_last_delta.
				m_scrollLine=0;
				m_curPos=m_renderPos;
			}
		}
	}
	if (m_stage4CarpetStepped)
		ScrollStage4Carpet(m_renderPos,m_curPos,m_scrollLine,m_curDeltaPixel);
}

#ifdef __EMSCRIPTEN__
void CBackground::RefreshTileAtlas()
{
	auto& res=*m_pStage->m_pStageRes;
	const int count=res.m_mpnArray.NImage();
	if (count==m_tileAtlasCount && !memcmp(m_tileAtlasPalette,res.m_palette,48)) return;
	if (m_tileAtlas) {
		m_tileAtlas->Destroy();
		m_tileAtlas=nullptr;
	}
	m_tileAtlasCount=count;
	memcpy(m_tileAtlasPalette,res.m_palette,48);
	// Both drawing paths can fall back to individual textures if the atlas is full.
	if (count<=0 || count>256 || res.m_stage5TileIndices.size()<size_t(count)*256) return;
	m_tileAtlas=C2DImage::Create2DImage(256,256);
	auto* pixels=m_tileAtlas->GetDataPointer();
	memset(pixels,0,256*256*4);
	// Retained indices include dynamically synthesized tiles, already bottom-up.
	unsigned char rgba[16][4];
	for (int i=0;i<16;i++) {
		for (int c=0;c<3;c++) rgba[i][c]=CStageResource::Palette4To8(res.m_palette[i*3+c]>>4);
		rgba[i][3]=255;
	}
	for (int n=0;n<count;n++) {
		const auto* src=res.m_stage5TileIndices.data()+n*256;
		for (int row=0;row<16;row++) {
			auto* dst=pixels+(((n/16)*16+row)*256+(n%16)*16)*4;
			for (int x=0;x<16;x++) memcpy(dst+x*4,rgba[src[row*16+x]],4);
		}
	}
	m_tileAtlas->UploadToTexture();
}
#endif

void CBackground::Draw()
{
	if (m_bDraw==false || m_mapTileIdxArray==NULL)
		return;
#ifdef __EMSCRIPTEN__
	RefreshTileAtlas();
#endif

	glEnable(GL_TEXTURE_2D);
	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(0,CGame::s_pCurGame->m_windowWidth,
			   0,CGame::s_pCurGame->m_windowHeight);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();

	glTexEnvf(GL_TEXTURE_ENV,GL_TEXTURE_ENV_MODE,GL_REPLACE);

	glDisable(GL_DEPTH_TEST);
	glDisable(GL_BLEND);

	unsigned short *ptr=m_mapTileIdxArray;
	int baseRow=0,yOff=0;
	if (m_bForceDraw==false)
	{
		// Gameplay follows the unmodified speed stream. Clamp only the view.
		const int maxRow=m_pStage->m_pStageRes->m_pStageStd->m_nBGBlockIdx*5-25;
		baseRow=std::clamp(m_renderPos/256,0,std::max(0,maxRow));
		ptr+=baseRow*24;
		yOff=m_renderPos%256/16;
	}
	const bool carpet=CGame::GVar().m_playStage==3 && m_stage4CarpetLastFrame<=CARPET_LIGHTING_END+2 && !m_bForceDraw;
	// Track the continuous map position, not the wrapping tile or page offset.
	// Forced screens and the carpet-to-map switch start a fresh sample.
	const auto scroll=m_bForceDraw ? web::graphics::Offset{} :
		web::graphics::Track(carpet ? &m_stage4CarpetPage : &m_renderPos,0,m_renderPos+m_renderFraction);
	const bool filter=scroll.y0!=0 || scroll.y1!=0;
	if (filter) web::graphics::BeginTerrain();
	if (carpet)
		DrawStage4Carpet();
	else {
#ifdef __EMSCRIPTEN__
 if(m_tileAtlas){
  glBindTexture(GL_TEXTURE_2D,m_tileAtlas->GetTexID());glBegin(GL_QUADS);
  const int drawQ=m_bForceDraw?0:(m_renderPos/256);
  for(int i=0;i<25;i++){
   const int ringRow=((24-i-drawQ)%25+25)%25;
   for(int j=0;j<24;j++){
    const int ov=m_tileRingDrawOverride[ringRow][j];
    const int tile=(ov>=0)?ov:*ptr;
    ++ptr;const float u=(tile%16)/16.f,v=(tile/16)/16.f;
    const float x=float(m_pStage->m_playAreaUpperLeftX+j*16);
    const float top=float(m_pStage->m_playAreaUpperLeftY-16+(24-i)*16+yOff);
    const float y=CGame::s_pCurGame->m_gameWindow.m_height-1-top-15;
    glTexCoord2f(u,v);glVertex2f(x,y);glTexCoord2f(u+1/16.f,v);glVertex2f(x+16,y);
    glTexCoord2f(u+1/16.f,v+1/16.f);glVertex2f(x+16,y+16);glTexCoord2f(u,v+1/16.f);glVertex2f(x,y+16);
   }
  }
  glEnd();
 } else
#endif
	{
	const int drawQ=m_bForceDraw?0:(m_renderPos/256);
	for (int i=0;i<25;i++)
	{
		const int ringRow=((24-i-drawQ)%25+25)%25;
		for (int j=0;j<24;j++)
		{
			const int ov=m_tileRingDrawOverride[ringRow][j];
			const int tile=(ov>=0)?ov:*ptr;
			GLuint texID=m_pStage->m_pStageRes->m_mpnArray.GetImagePtr(tile)->GetTexID();
			float drawX=(float)m_pStage->m_playAreaUpperLeftX+j*16;
			float drawY=(float)m_pStage->m_playAreaUpperLeftY-16+(24-i)*16+yOff;
			drawY=CGame::s_pCurGame->m_gameWindow.m_height-1-drawY-(16-1);
			glBindTexture(GL_TEXTURE_2D,texID);
			glBegin(GL_QUADS);
				glTexCoord2d(0,0);
				glVertex2f(drawX,drawY);
				glTexCoord2d(1,0);
				glVertex2f(drawX+16,drawY);
				glTexCoord2d(1,1);
				glVertex2f(drawX+16,drawY+16);
				glTexCoord2d(0,1);
				glVertex2f(drawX,drawY+16);
			glEnd();

			ptr++;
		}
	}
	}
	}
	if (filter) {
		const int top=m_pStage->m_playAreaUpperLeftY-16+(carpet?0:yOff);
		web::graphics::EndTerrain(m_pStage->m_playAreaUpperLeftX,
			CGame::s_pCurGame->m_gameWindow.m_height-top-400,scroll);
	}
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();

	if (CGame::GVar().m_playStage==4) DrawStage5Stars(nullptr,baseRow,yOff);
}

// MAIN:365-387 selects the backdrop before boss_update, but stage5_render
// checks the live phase afterwards. PL_B is ORed into plane E in both cases.
void CBackground::DrawStage5Stars(const C2DImage* backdrop, int baseRow, int yOff)
{
	auto* boss=m_pStage->m_pBoss;
	if (boss && boss->GetCurPhase()>=1 && boss->GetCurPhase()<0xfe) return;
	const auto& res=*m_pStage->m_pStageRes;
	if (!m_stage5StarComposite || !res.m_hasStage5StarMask) return;
	if (backdrop ? backdrop->m_planeBits.empty() : res.m_stage5TileIndices.empty()) return;
	constexpr int starW=96,starH=80,playW=384,playH=368;
	constexpr int margin=(playW-starW*3)/6,stride=margin*2+starW;
	std::fill(m_stage5StarPixels.begin(),m_stage5StarPixels.end(),0);
	for (int s=0;s<3;s++) {
		// scroll_subpixel_y_to_vram_seg1 adds scroll_line for VRAM;
		// the displayed raster subtracts it again. Work in screen space.
		int top=(m_stage5StarY[s]>>4)+16-starH/2;
		if (top<0) top+=400;
		const int left=margin+s*stride;
		for (int wrapOffset : {0,-400}) {
			const int localTop=top-16+wrapOffset;
			for (int sy=0;sy<starH;sy++) {
				const int py=localTop+sy;
				if (py<0 || py>=playH) continue;
				// Invert the tile quads using the same pre-scroll baseRow/yOff.
				const int tileY=py+16-yOff;
				const int mapRow=baseRow+24-tileY/16;
				const int pixelY=15-tileY%16; // CMPNFile's bottom-up rows.
				for (int sx=0;sx<starW;sx++) {
					// CDG row 0 is at top+79; row 79 is at top (no 1px shift).
					const int bit=(starH-1-sy)*starW+sx;
					if (!(res.m_stage5StarMask[bit/8]&(0x80>>(bit%8)))) continue;
					const int px=left+sx;
					if (px<0 || px>=playW) continue;
					int idx=0;
					if (backdrop) {
						// yuuka5_backdrop_colorfill leaves index 0 above and left of the CDG.
						const int x=px-96, y=py-112;
						if (x>=0 && y>=0 && x<backdrop->m_width && y<backdrop->m_height)
							idx=backdrop->m_planeBits[(backdrop->m_height-1-y)*backdrop->m_width+x];
					} else {
						const int tile=m_mapTileIdxArray[mapRow*24+px/16];
						idx=res.m_stage5TileIndices[tile*256+pixelY*16+px%16];
					}
					auto* out=m_stage5StarPixels.data()+((playH-1-py)*playW+px)*4;
					memcpy(out,res.m_palette+((idx|8)*3),3);
					out[3]=255;
				}
			}
		}
	}
	glBindTexture(GL_TEXTURE_2D,m_stage5StarComposite->GetTexID());
	// Packed rows are 384 pixels, not the backing texture's POT width 512.
	glTexSubImage2D(GL_TEXTURE_2D,0,0,0,playW,playH,GL_RGBA,GL_UNSIGNED_BYTE,
		m_stage5StarPixels.data());
	m_stage5StarComposite->Draw(float(m_pStage->m_playAreaUpperLeftX),
		float(m_pStage->m_playAreaUpperLeftY));
}

void CBackground::SnapshotPreActor()
{
	memcpy(m_tileRingDrawOverride, m_tileRingOverride, sizeof(m_tileRingDrawOverride));
}

void CBackground::SetTileAtPlayfield(int localX, int localY, unsigned char tileIdx)
{
	if (!m_mapTileIdxArray || !m_pStage || !m_pStage->m_pStageRes || !m_pStage->m_pStageRes->m_pStageStd)
		return;
	const int col = localX / 16;
	if (col < 0 || col >= 24) return;
	// ReC98 tile/set.cpp: write into the 25x24 scroll ring; visible next frame
	// because SnapshotPreActor() already captured the pre-actor ring state.
	const int yOff = m_bForceDraw ? 0 : ((m_curPos % 256) / 16);
	const int numer = localY + 16 - yOff;
	const int rowFromTop = numer >= 0 ? (numer / 16) : -((-numer + 15) / 16);
	const int q = m_bForceDraw ? 0 : (m_curPos / 256);
	const int ringRow = ((rowFromTop - q) % 25 + 25) % 25;
	m_tileRingOverride[ringRow][col] = tileIdx;
}

void CBackground::SetTileRingVO(int localX, int localY, unsigned short imageVO)
{
	// ReC98 th04_main.asm:13162-13167 & tile/set.cpp:21: resolve arbitrary
	// PC-98 VRAM offset (aligned or sub-tile) into a tile index.
	if (!m_mapTileIdxArray || !m_pStage || !m_pStage->m_pStageRes || !m_pStage->m_pStageRes->m_pStageStd)
		return;
	const int tileIdx = m_pStage->m_pStageRes->ResolveMapTileVRAMOffset(imageVO);
	const int col = localX / 16;
	if (col < 0 || col >= 24) return;
	const int yOff = m_bForceDraw ? 0 : ((m_curPos % 256) / 16);
	const int numer = localY + 16 - yOff;
	const int rowFromTop = numer >= 0 ? (numer / 16) : -((-numer + 15) / 16);
	const int q = m_bForceDraw ? 0 : (m_curPos / 256);
	const int ringRow = ((rowFromTop - q) % 25 + 25) % 25;
	m_tileRingOverride[ringRow][col] = static_cast<short>(tileIdx);
}

}










