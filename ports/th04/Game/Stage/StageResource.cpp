#ifdef TH04_DETAIL_AUDIT
#include "DetailAudit.h"
#endif
#include "StageResource.h"
#include "CoopArt.inc"
#include "../Game.h"
#include "../Practice/Practice.h"
#include "Stage.h"
#include "TextOverlay/TextOverlay.h"
#include <algorithm>
#include <cstdint>
#include <cstring>
#include "../../gameLib/Graphic/Th5ExtFont.h"
#include "../../gameLib/Graphic/PC98Font.h"
#if defined(TH04_PORTABLE) || defined(__EMSCRIPTEN__)
#include "../../portable/Graphics.hpp"
#endif

#define SAFE_DELETE(x) {if (x) delete x;x=NULL;}
#define SAFE_DESTROY(x) {if (x) x->Destroy();x=NULL;}
#define SAFE_ARRAY_DESTROY(x,y) {for (int i=0;i<y;i++) if (x[i]) {x[i]->Destroy();x[i]=NULL;}}

namespace th5w{
namespace {
struct Member { unsigned char* data=nullptr; int size=0; };
Member ReadMember(const char* name)
{
	auto& pack=CGame::s_pCurGame->m_th5Dat2;
	const int index=pack.GetChildFileIndex(name);
	if (index<0) return {};
	return {pack.GetChildFileContentPointer(index),pack.GetChildFileLength(index)};
}
int Word(const unsigned char* p) { return p[0]+256*p[1]; }
int StageIndex() { return std::clamp(CGame::GVar().m_playStage,0,6); }
bool Marisa() { return CGame::GVar().m_playChara==1; }

bool ValidSTD(Member file)
{
	if (!file.data || file.size<8) return false;
	const int end=2+Word(file.data);
	if (end>file.size || end<8) return false;
	const auto* p=file.data;
	int pos=3+p[2];
	if (pos>=end) return false;
	pos+=1+p[pos];
	if (pos>=end) return false;
	const int scripts=p[pos++];
	if (scripts>32) return false;
	for (int i=0;i<scripts;i++) {
		if (pos>=end || !p[pos]) return false;
		pos+=1+p[pos];
	}
	for (++pos;pos+2<=end;) {
		if (!Word(p+pos)) return true;
		if (pos+3>end) return false;
		const int count=p[pos+2]?p[pos+2]:256;
		pos+=3;
		if (pos+8*count>end) return false;
		for (int i=0;i<count;i++,pos+=8) if (p[pos]>=scripts) return false;
	}
	return false;
}
}

void CStageImageArray::SetImage(int slot,C2DImage* image)
{
	while (NImage()<=slot) AddImage(nullptr);
	if (auto* old=LoadedImage(slot)) old->Destroy();
	m_vp2DImage[slot]=image;
}

C2DImage* CStageImageArray::TakeLastImage()
{
	auto* image=m_vp2DImage.back();
	m_vp2DImage.pop_back();
	return image;
}

CStageResource::CStageResource(CStage *pStage)
{
	m_pStage=pStage;

	m_pStageStd=NULL;
	m_stageMap=NULL;

	m_pImgDotBullet=NULL;
	m_pImgDotBulletShadow=NULL;
	for (int i=0;i<8;i++)
		m_pImgSpark[i]=NULL;
	for (int i=0;i<12;i++)
		m_pImgNumber[i]=NULL;
	m_pImgLogo=NULL;

	m_pStageBB=NULL;

	Initialize();
}

CStageResource::~CStageResource(void)
{
	for (auto& bank:m_seatImages)
		for (auto*& image:bank) SAFE_DESTROY(image);
#ifdef __EMSCRIPTEN__
 if(m_spriteAtlas)glDeleteTextures(1,&m_spriteAtlas);
	if (m_bombToneTable) glDeleteTextures(1,&m_bombToneTable);
#endif
	SAFE_DELETE(m_pStageStd);
	if (m_bombToneTexture) glDeleteTextures(1,&m_bombToneTexture);
	if (m_planeOrTexture) glDeleteTextures(1,&m_planeOrTexture);

	SAFE_DESTROY(m_pImgDotBullet);
	SAFE_DESTROY(m_pImgDotBulletShadow);
	SAFE_ARRAY_DESTROY(m_pImgSpark,8);
	SAFE_ARRAY_DESTROY(m_pImgNumber,12);
	SAFE_DESTROY(m_pImgLogo);

	for (auto*& mask:m_pCharaBombBB) { SAFE_DELETE(mask); }
	SAFE_DELETE(m_pStageBB);
	SAFE_DESTROY(m_backdropIndexZero);
	SAFE_DESTROY(m_extraBackdrop);
	SAFE_DELETE(m_gengetsuBB);
	ReleaseDialoguePatterns();
	SAFE_DESTROY(m_emptyImage);
}

void CStageResource::InitTranslation()
{
	strcpy(m_crossRow,"\x81\x40\x81\x40\x81\x7e\x81\x40\x81\x40");
	for (int i=0;i<7;i++) {
		strcpy(m_translatedStageName[i],CTextOverlay::StageTitle(i,Marisa()));
		strcpy(m_translatedStageBGMName[i],CTextOverlay::MusicTitle(i,Marisa(),false));
		strcpy(m_translatedStageBossBGMName[i],CTextOverlay::MusicTitle(i,Marisa(),true));
	}
	strcpy(m_stage4BossPart2BGMNames[0],m_translatedStageBossBGMName[3]);
	strcpy(m_stage4BossPart2BGMNames[1],m_translatedStageBossBGMName[3]);
	// These pointers remain non-null for Stage.cpp and legacy encounters;
	// the captions come from the overlay tables, not the STD payload.
	m_pStageStd->m_stageName=m_translatedStageName[StageIndex()];
	m_pStageStd->m_stageBGMName=m_translatedStageBGMName[StageIndex()];
	m_pStageStd->m_stageBossBGMName=m_translatedStageBossBGMName[StageIndex()];
	if (!CGame::GVar().m_bUseMod) return;
	auto& mod=CGame::s_pCurGame->m_modDat;
	const int index=mod.GetChildFileIndex("marks.txt");
	if (index<0) return;
	mod.Childfseek(index,0,SEEK_SET);
	mod.Childfgets(m_crossRow,sizeof(m_crossRow),index);
	m_crossRow[strcspn(m_crossRow,"\r\n")]=0;
}

void CStageResource::Initialize()
{
	LoadStageDataFiles(); // The MPN supplies the stage palette.
	int copies[2]{};
	for (int seat=0;seat<m_pStage->PlayerCount();++seat) {
		const int role=CGame::GVar().SeatStyle(seat)/2;
		m_skin[seat]=copies[role]++;
		m_skinSeat[role][m_skin[seat]]=seat;
	}
	InitTranslation();
	InitImages();
	const auto loadBB=[this](const char* name) {
		const auto file=ReadMember(name);
		return new CBBFile(file.data && file.size>=2048 ? file.data : m_emptyBB,2048);
	};
	for (int i=0;i<m_pStage->PlayerCount();++i) {
		const int role=CGame::GVar().SeatStyle(i)/2;
		if (!m_pCharaBombBB[role]) m_pCharaBombBB[role]=loadBB(role?"BB1.BB":"BB0.BB");
	}
	char stageBB[]="ST00.BB";
	stageBB[3]='0'+StageIndex();
	m_pStageBB=loadBB(stageBB);

}

void CStageResource::LoadStageDataFiles()
{
	const int stage=StageIndex();
	char mpnName[]="ST00.MPN",stdName[]="ST00.STD",mapName[]="ST00.MAP";
	mpnName[3]=stdName[3]=mapName[3]='0'+stage;
	if (stage==0 && Marisa()) mpnName[2]='1';
	m_holdDialoguePalette=false;
	memset(m_palette,0,sizeof(m_palette));
	memset(m_palette+45,255,3);
	m_stage5TileIndices.clear();
	m_baseMpnTileCount=0;
	m_customMapTiles.clear();
	m_stage5StarMask.fill(0);
	m_hasStage5StarMask=false;
	const auto mpn=ReadMember(mpnName);
	if (mpn.data && mpn.size>=54 && !memcmp(mpn.data,"MPTN",4)) {
		CMPNFile tiles(mpn.data,mpn.size);
		m_baseMpnTileCount=tiles.NImage();
		// Retain 4-bit tile indices for all stages so global Palettes[0] updates
		// (Orange, Kurumi, Elly, Yuuka) recolor index-0 map pixels immediately.
		m_stage5TileIndices.resize(tiles.NImage()*256);
		for (int i=0;i<tiles.NImage();i++) {
			auto* image=C2DImage::Create2DImage(16,16);
			tiles.ExtractImageAndPalette(image->GetDataPointer(),m_palette,i);
			const auto* planes=mpn.data+54+i*128;
			for (int y=0;y<16;y++) for (int x=0;x<16;x++) {
				unsigned char index=0;
				// Match CMPNFile: source MPN rows are top-down, GL rows bottom-up.
				for (int p=0;p<4;p++)
					index|=((planes[p*32+(15-y)*2+x/8]>>(7-x%8))&1)<<p;
				m_stage5TileIndices[i*256+y*16+x]=index;
			}
			image->UploadToTexture();
			m_mpnArray.AddImage(image);
		}
	}
	if (stage==4) {
		const auto cdg=ReadMember("ST04.CDG");
		const auto* data=cdg.data;
		if (data && cdg.size>=16 && data[10]>=1 && data[11]<=2) {
			const int plane=Word(data),layout=data[11];
			const int stride=plane*(layout==2?1:layout==1?5:4);
			if (Word(data+2)==96 && Word(data+4)==80 && plane==96*80/8 &&
				Word(data+6)==80*79 && Word(data+8)==3 && stride<=cdg.size-16) {
				// seg_colors skips the optional alpha plane; PL_B is color plane 0.
				memcpy(m_stage5StarMask.data(),data+16+(layout==1?plane:0),plane);
				m_hasStage5StarMask=true;
			}
		}
	}

	const auto stdFile=ReadMember(stdName);
	m_pStageStd=ValidSTD(stdFile) ? new CSTDFile(stdFile.data,stdFile.size)
		: new CSTDFile(m_emptySTD,sizeof(m_emptySTD));
	const int speeds=m_pStageStd->m_nBGScroolSpeed;
	memcpy(m_safeScrollSpeeds,m_pStageStd->m_pBGScrollSpeedArray,speeds);
	m_pStageStd->m_pBGScrollSpeedArray=m_safeScrollSpeeds;

	const auto map=ReadMember(mapName);
	const int blocks=m_pStageStd->m_nBGBlockIdx;
	const int mapPayload=(map.data && map.size>=8) ? Word(map.data) : 0;
	if (map.data && map.size>=328 && mapPayload>=320 && (mapPayload%320)==0 && mapPayload<=map.size-8 && blocks>=5 && m_mpnArray.NImage()) {
		const int sections=std::min(32, mapPayload/320);
		// Pad missing sections with the first tile. Preserve raw 16-bit VRAM
		// offsets verbatim (ReC98 th04/formats/map.hpp); ResolveMapTileVRAMOffset
		// resolves both aligned and non-standard VRAM source addresses.
		for (int offset=0;offset<int(sizeof(m_safeMap));offset+=2) {
			const int v=offset<sections*320 ? Word(map.data+8+offset) : 72;
			m_safeMap[offset]=static_cast<unsigned char>(v);
			m_safeMap[offset+1]=static_cast<unsigned char>(v>>8);
		}
		m_stageMap=m_safeMap;
		// Preserve the native speed stream, including its own zero terminator.
		// Background clamps renderer row access independently.
	} else {
		m_stageMap=nullptr;
		m_pStageStd->m_nBGScroolSpeed=0;
	}
}

void CStageResource::InitSpecificImages()
{
	//generate a dot bullet image and dot bullet shadow image
	//this image was obtained from screen shot of PC98 ver
	unsigned char img[]={0,0,1,1,1,1,0,0,
						 0,1,1,1,1,1,1,0,
						 1,1,1,1,1,1,1,1,
						 1,1,1,1,1,1,1,2,
						 1,1,1,1,1,1,1,2,
						 2,1,1,1,1,1,2,2,
						 0,2,2,2,2,2,2,0,
						 0,0,2,2,2,2,0,0};

	m_pImgDotBullet=C2DImage::Create2DImage(8,8);
	unsigned char *ptr=m_pImgDotBullet->GetDataPointer();
	for (int i=0;i<8;i++)
		for (int j=0;j<8;j++)
			if (img[(7-i)*8+j]>=1)
				ptr[i*8*4+j*4]=ptr[i*8*4+j*4+1]=ptr[i*8*4+j*4+2]=ptr[i*8*4+j*4+3]=255;
			else
				ptr[i*8*4+j*4]=ptr[i*8*4+j*4+1]=ptr[i*8*4+j*4+2]=ptr[i*8*4+j*4+3]=0;
	m_pImgDotBullet->UploadToTexture();

	m_pImgDotBulletShadow=C2DImage::Create2DImage(8,8);
	ptr=m_pImgDotBulletShadow->GetDataPointer();
	for (int i=0;i<8;i++)
		for (int j=0;j<8;j++)
			if (img[(7-i)*8+j]>=2)
				ptr[i*8*4+j*4]=ptr[i*8*4+j*4+1]=ptr[i*8*4+j*4+2]=ptr[i*8*4+j*4+3]=255;
			else
				ptr[i*8*4+j*4]=ptr[i*8*4+j*4+1]=ptr[i*8*4+j*4+2]=ptr[i*8*4+j*4+3]=0;
	m_pImgDotBulletShadow->UploadToTexture();

	//generate spark images
	//these bitmasks were obtained from data segment of main.exe
	unsigned char sparkImgBitmask[8][8]={0x10,0x10,0x10,0x1f,0xf8,0x8,0x8,0x8,
										 0x40,0x21,0x12,0x1c,0x38,0x48,0x84,0x2,
										 0,0x42,0x24,0x18,0x18,0x24,0x42,0,
										 0,0,0x24,0x18,0x18,0x24,0,0,
										 0x40,0x21,0x12,0x1c,0x38,0x48,0x84,0x2,
										 0,0x42,0x24,0x18,0x18,0x24,0x42,0,
										 0,0,0x24,0x18,0x18,0x24,0,0,
										 0x3c,0x42,0x81,0x99,0x99,0x81,0x42,0x3c};
	for (int i=0;i<8;i++)
	{
		m_pImgSpark[i]=C2DImage::Create2DImage(8,8);
		unsigned char *ptr=m_pImgSpark[i]->GetDataPointer();
		for (int j=0;j<8;j++)
			for (int k=0;k<8;k++)
			{
				if ((sparkImgBitmask[i][7-j]&(1<<(7-k)))!=0)
					ptr[0]=ptr[1]=ptr[2]=ptr[3]=255;
				else
					ptr[0]=ptr[1]=ptr[2]=ptr[3]=0;
				ptr+=4;
			}
		m_pImgSpark[i]->UploadToTexture();
	}

	//generate number images (0..9 plus TH04 POINTNUM_TIMES & POINTNUM_TIMES_2 from pointnum.bmp)
	unsigned char numberImgBitMask[12][8]={{0,0x38,0x44,0x82,0x82,0x82,0x44,0x38},
										   {0,0,0,0x6,0x7e,0,0,0},
										   {0,0x0c,0x3c,0,0,0x6,0x7e,0},
										   {0x6,0x7e,0,0x6,0x3c,0,0x3,0xff},
										   {0,0x7e,0x5a,0x7e,0x42,0x42,0x7e,0},
										   {0,0x7e,0x8,0x10,0x7c,0x24,0x44,0xff},
										   {0,0x18,0x7e,0,0,0x24,0x42,0},
										   {0,0x20,0x7e,0x20,0x20,0x3c,0,0},
										   {0,0x4,0x24,0x22,0x42,0x41,0,0},
										   {0,0x10,0x3e,0x24,0x26,0x4a,0x8e,0},
										   {0x81,0x42,0x24,0x18,0x18,0x24,0x42,0x81},
										   {0x3c,0x46,0x46,0x06,0x3c,0x60,0xc1,0xff}};
	for (int i=0;i<12;i++)
	{
		m_pImgNumber[i]=C2DImage::Create2DImage(8,8);
		unsigned char *ptr=m_pImgNumber[i]->GetDataPointer();
		for (int j=0;j<8;j++)
			for (int k=0;k<8;k++)
			{
				if ((numberImgBitMask[i][7-j]&(1<<(7-k)))!=0)
					ptr[0]=ptr[1]=ptr[2]=ptr[3]=255;
				else
					ptr[0]=ptr[1]=ptr[2]=ptr[3]=0;
				ptr+=4;
			}
		m_pImgNumber[i]->UploadToTexture();
	}

	//generate character fade out/in images from txtBB files.
	{
		unsigned char dataBuf[1024*3]{};
		const auto out=ReadMember("TXT.BB"),in=ReadMember("TXT2.BB");
		if (out.data && out.size>=2048) memcpy(dataBuf,out.data,2048);
		if (in.data && in.size>=1024) memcpy(dataBuf+2048,in.data,1024);
		for (int i=0;i<24;i++)
		{
			unsigned char *ptr=dataBuf+i*128;
			C2DImage *pImg=C2DImage::Create2DImage(32,32);
			unsigned char *outPtr=pImg->GetDataPointer();
			for (int j=0;j<32;j++)
				for (int k=0;k<32;k++)
				{
					unsigned char v=ptr[(31-j)*4+k/8]&(1<<(7-k%8));
					if (v!=0) v=255;
					outPtr[0]=outPtr[1]=outPtr[2]=outPtr[3]=v;
					outPtr+=4;
				}
			pImg->UploadToTexture();
			m_txtBBArray.AddImage(pImg);
		}
	}
}

void CStageResource::LoadPatterns(const char* name,int limit,bool applyPalette)
{
	const auto file=ReadMember(name);
	const auto* data=file.data;
	if (!data || file.size<32 || memcmp(data,"BFNT\x1a",5) || (data[5]&127)!=3) return;
	const int w=Word(data+8),h=Word(data+10),count=Word(data+14)-Word(data+12)+1;
	const int extSize=Word(data+28);
	const bool hasPalette=(data[5]&128)!=0;
	const int offset=32+extSize+(hasPalette?48:0);
	if (w<=0 || w>640 || w%2 || h<=0 || h>400 || count<=0 || offset>file.size) return;
	const int stride=w*h/2;
	if (count>(file.size-offset)/stride) return;

	// ReC98 libs/master.lib/bfnt_header_analysis.asm:82-100: parse extended
	// header chain for ID 0x10 (transparent color index, low nibble).
	int clearColor=0;
	if (extSize>0 && 32+extSize<=file.size) {
		const unsigned char* ext=data+32;
		int pos=0,rem=extSize,curLen=Word(data+30);
		while (rem>0 && pos<extSize) {
			const unsigned char id=ext[pos++];
			if (id==0x10) {
				if (pos+3<=extSize) clearColor=ext[pos+2]&0x0f;
				break;
			}
			if (curLen<3 || pos+curLen-3+2>extSize) break;
			pos+=curLen-3;
			const int nextLen=Word(ext+pos);
			pos+=2;
			if (nextLen==0 || rem<=curLen) break;
			rem-=curLen;
			curLen=nextLen;
		}
	}

	// ReC98 libs/master.lib/bfnt_palette_set.asm:61-76: when col bit 7 is set,
	// load the 48-byte B/R/G palette into global m_palette as R/G/B.
	if (applyPalette && hasPalette && 32+extSize+48<=file.size) {
		const unsigned char* pal=data+32+extSize;
		for (int i=0;i<16;i++) {
			m_palette[i*3+0]=pal[i*3+1];
			m_palette[i*3+1]=pal[i*3+2];
			m_palette[i*3+2]=pal[i*3+0];
		}
	}

	for (int cel=0;cel<count && m_patternArray.NImage()<limit;cel++) {
		auto* image=C2DImage::Create2DImage(w,h);
		auto* out=image->GetDataPointer();
		const auto* pixels=data+offset+cel*stride;
		// Slot 120 is the bomb star. Stage 6 shapes use mono masks through 127.
		const int slot=m_patternArray.NImage();
		const bool keepMask=(StageIndex()==3 || StageIndex()==5) && slot>=128;
		if (keepMask) image->m_planeBits.resize(w*h);
		const bool mono=slot==120 || (StageIndex()==5 && slot>=121 && slot<=127);
		auto& colors=m_patternColors[slot];
		colors.used=0;
		colors.indices.resize(mono ? 0 : w*h);
		m_patternsChanged=true;
		for (int y=0;y<h;y++) for (int x=0;x<w;x++) {
			const int packed=pixels[(y*w+x)/2];
			const int index=(x&1)?packed&15:packed>>4;
			auto* px=out+((h-1-y)*w+x)*4;
			if (mono) memset(px,255,3);
			else {
				memcpy(px,m_palette+index*3,3);
				colors.indices[(h-1-y)*w+x]=(index==clearColor) ? 0xff : index;
				if (index!=clearColor) colors.used|=1u<<index;
			}
			px[3]=(index==clearColor)?0:255;
			if (keepMask) image->m_planeBits[(h-1-y)*w+x]=px[3]&15;
		}
		image->UploadToTexture();
		m_patternArray.AddImage(image);
	}
}

C2DImage* CStageResource::LoadSprite(const char* name,int cel,bool noAlpha,unsigned char* palette)
{
	if (!palette) palette=m_palette;
	const auto file=ReadMember(name);
	const auto* data=file.data;
	if (!data || file.size<16 || cel<0 || cel>=data[10] || data[11]>2) return nullptr;
	const int w=Word(data+2),h=Word(data+4),plane=Word(data);
	if (!w || w>640 || w%32 || !h || h>400 || plane!=w*h/8 ||
		Word(data+6)!=80*(h-1) || Word(data+8)!=w/32) return nullptr;
	const int layout=data[11],stride=plane*(layout==2?1:layout==1?5:4);
	if (data[10]>(file.size-16)/stride) return nullptr;
	auto* image=C2DImage::Create2DImage(w,h);
	if (layout==1 && noAlpha) {
		// No-alpha puts ignore the mask but must skip it in the file.
		const auto* colors=data+16+cel*stride+plane;
		auto* px=image->GetDataPointer();
		for (int i=0;i<w*h;i++,px+=4) {
			int index=0;
			for (int p=0;p<4;p++) index|=((colors[p*plane+i/8]>>(7-i%8))&1)<<p;
			memcpy(px,palette+index*3,3);
			px[3]=255;
		}
	} else {
		CCD2CDGFile decoder(file.data,file.size);
		if (!decoder.ExtractImage(image->GetDataPointer(),cel,palette,&image->m_planeBits)) {
			image->Destroy();
			return nullptr;
		}
	}
	image->UploadToTexture();
	return image;
}

void CStageResource::LoadSpriteBank(const char* name,int first,int end)
{
	// ReC98 th04/formats/cdg_load.asm:129-144: load all image_count cels from
	// the CD2 header sequentially rather than capping at a hardcoded slot range.
	const auto file=ReadMember(name);
	const int count=(file.data && file.size>=16) ? int(file.data[10]) : 0;
	const int loadEnd=first+count;
	for (int slot=first;slot<std::max(loadEnd,end);++slot) {
		m_portraits.erase(m_spriteArray.LoadedImage(slot));
		auto* image=slot<loadEnd ? LoadSprite(name,slot-first,false) : nullptr;
		m_spriteArray.SetImage(slot,image);
		if (image) {
			auto& face=m_portraits[image];
			face.bank=name;
			face.cel=slot-first;
			memcpy(face.palette.data(),m_palette,sizeof(m_palette));
		}
	}
}

// TH04 dialog.cpp:41-56,131 and master.lib/bfnt_palette_set.asm. A new
// palette also changes previously loaded patterns, including player shots
// and bullets. Only update textures using the changed DAC entries. The
// monochrome bomb/shape masks are tinted by their callers and stay white.
C2DImage* CStageResource::SeatImage(int seat,int pattern)
{
	auto* image=m_seatImages[seat][pattern];
	return image ? image : m_patternArray.GetImagePtr(pattern);
}

const unsigned char* CStageResource::LaserColor(int seat,int phase) const
{
	const int skin=Skin(seat);
	return skin ? coop_art::lasers[skin-1][phase] : m_palette+(8+phase)*3;
}

void CStageResource::RefreshSeatImages(unsigned changed)
{
	if (m_pStage->PlayerCount()==1) return;
	unsigned char pixels[32*48*4];
	for (const auto& frame:coop_art::frames) {
		const int seat=m_skinSeat[frame.role][frame.skin];
		if (seat<0) continue;
		const bool ghost=frame.pattern==GhostPattern;
		auto*& image=m_seatImages[seat][frame.pattern];
		const auto& original=frame.pattern<3 && frame.role!=Marisa()
			? m_otherCharaColors[frame.pattern] : m_patternColors[frame.pattern];
		if (image && (ghost || !(changed&original.used))) continue;
		const int w=frame.pattern<3 || ghost ? 32 : 16;
		const int h=frame.pattern<3 ? 48 : w;
		for (int i=0;i<w*h;++i) {
			auto* pixel=pixels+i*4;
			const int code=frame.pixels[i]-'0';
			if (code) memcpy(pixel,coop_art::rgb[code],3);
			else if (ghost || original.indices[i]==0xff) {
				memset(pixel,0,4);
				continue;
			} else {
				for (int c=0;c<3;++c)
					pixel[c]=Palette4To8(m_patternPalette[original.indices[i]*3+c]>>4);
			}
			pixel[3]=255;
		}
		if (!image) {
			image=C2DImage::Create2DImage(w,h);
			memcpy(image->GetDataPointer(),pixels,w*h*4);
			image->UploadToTexture();
		} else {
			glBindTexture(GL_TEXTURE_2D,image->GetTexID());
			glTexSubImage2D(GL_TEXTURE_2D,0,0,0,w,h,GL_RGBA,GL_UNSIGNED_BYTE,pixels);
		}
	}
}

void CStageResource::RefreshPatternColors()
{
	if (m_tileColorsChanged) RefreshTileColors();
	const auto* palette=DisplayPalette();
	unsigned changed=0;
	for (int c=0;c<16;++c)
		if (memcmp(m_patternPalette.data()+c*3,palette+c*3,3)) changed|=1u<<c;
	if (m_patternsChanged) changed=0xffff;
	if (!changed) return;
	memcpy(m_patternPalette.data(),palette,m_patternPalette.size());
	m_patternsChanged=false;
	RefreshSeatImages(changed);

	std::vector<unsigned char> rgba;
	const auto refresh=[&](C2DImage* img,const PatternColors& colors) {
		if (!img || !img->GetTexID() || colors.indices.size()!=size_t(img->m_width)*img->m_height) return;
		rgba.resize(colors.indices.size()*4);
		for (size_t i=0;i<colors.indices.size();++i) {
			const int c=colors.indices[i];
			auto* out=rgba.data()+4*i;
			if (c==0xff) memset(out,0,4);
			else {
				for (int channel=0;channel<3;++channel)
					out[channel]=Palette4To8(palette[c*3+channel]>>4);
				out[3]=255;
			}
		}
		glBindTexture(GL_TEXTURE_2D,img->GetTexID());
		glTexSubImage2D(GL_TEXTURE_2D,0,0,0,img->m_width,img->m_height,GL_RGBA,GL_UNSIGNED_BYTE,rgba.data());
	};
	for (int slot=0;slot<m_patternArray.NImage();++slot) {
		const auto& colors=m_patternColors[slot];
		if (colors.used&changed) refresh(m_patternArray.LoadedImage(slot),colors);
	}
	if (m_duelBackdrop.used&changed) refresh(m_spriteArray.LoadedImage(16),m_duelBackdrop);
	const int other=m_skinSeat[!Marisa()][0];
	if (other>=0) for (int slot=0;slot<3;++slot) {
		const auto& colors=m_otherCharaColors[slot];
		if (colors.used&changed) refresh(m_seatImages[other][slot],colors);
	}
#ifdef __EMSCRIPTEN__
	if (!rgba.empty()) RefreshSpriteAtlas();
#endif
}

void CStageResource::AppendStagePatterns(const char* name)
{
	while (m_patternArray.NImage()<128) m_patternArray.AddImage(nullptr);
	LoadPatterns(name,256,true);
#ifdef __EMSCRIPTEN__
	RefreshSpriteAtlas();
#endif
}

void CStageResource::ClearStagePatterns()
{
	// Script blits already on the front page survive a bank reset.
	while (m_patternArray.NImage()>128) {
		if (auto* image=m_patternArray.TakeLastImage()) m_dialoguePatterns.push_back(image);
	}
#ifdef __EMSCRIPTEN__
	RefreshSpriteAtlas();
#endif
}

void CStageResource::ReleaseDialoguePatterns()
{
	for (auto* image:m_dialoguePatterns) {
		m_portraits.erase(image);
		image->Destroy();
	}
	m_dialoguePatterns.clear();
}

void CStageResource::ClearStageSprites()
{
	m_duelBackdrop={};
	// ReC98 th04/main/dialog/dialog.cpp:135-142 (\d): free CDG slots, keeping
	// already-displayed portrait textures alive until overwritten or FinishScene().
	while (m_spriteArray.NImage()>1) {
		if (auto* image=m_spriteArray.TakeLastImage()) m_dialoguePatterns.push_back(image);
	}
#ifdef __EMSCRIPTEN__
	RefreshSpriteAtlas();
#endif
}

void CStageResource::LoadBossFaces(int extraSet)
{
	const int stage=StageIndex();
	char face[]="BSS0.CD2";
	face[3]='0'+stage+(stage==6?std::clamp(extraSet,0,2):0);
	LoadSpriteBank(stage==3 ? (Marisa()?"KAO2.CD2":"KAO3.CD2") : face,8,12);
}

void CStageResource::ReloadBombBackdrop(bool marisa,const unsigned char* colors)
{
	if (colors && m_backdropCharacter==marisa && !memcmp(colors,m_backdropPalette,48)) return;
	if (!colors) colors=m_palette;
	m_backdropCharacter=marisa;
	memcpy(m_backdropPalette,colors,48);
	// ReC98 libs/master.lib/palette_show.asm:93-113 discards low nibbles
	// for every entry, not just the temporary pink in slot 14.
	unsigned char palette[48];
	for (int c=0;c<48;c++) palette[c]=Palette4To8(colors[c]>>4);
	m_spriteArray.SetImage(0,LoadSprite(marisa?"BB1.CDG":"BB0.CDG",0,true,palette));
#ifdef __EMSCRIPTEN__
	RefreshSpriteAtlas();
#endif
}

void CStageResource::ApplyBombPaletteTone(int tone)
{
	if (tone<=100) return;
	tone=std::min(tone,200);
	// ReC98 libs/master.lib/palette_show.asm:58-113: for tone>100,
	// output = 15 - floor((15 - (component >> 4)) * (200-tone) / 100).
	// The screen starts with black reverse spaces in TRAM (th04_main.asm:683).
	// Normal HUD gaiji replace those cells with transparent backgrounds;
	// their foreground remains TRAM, unaffected by the graphics palette.
	const int width=CGame::s_pCurGame->m_windowWidth;
	const int height=CGame::s_pCurGame->m_windowHeight;
	unsigned char ramp[256];
	const bool reduced=CGame::GVar().m_options.reduceFlashes;
	for (int c=0;c<256;c++) {
		const int flashed=Palette4To8(15-(15-(c>>4))*(200-tone)/100);
		// Blend after DAC quantization so the underlying art keeps its original colors.
		ramp[c]=reduced ? (c+flashed+1)/2 : flashed;
	}
	const auto hudCell=[](int x,int row) {
		// TRAM columns/rows and gaiji widths: th04_main.asm:4579-4678,
		// 4324-4355,4407-4438,24664-24732; th04/main/scoreupd.asm:60-82.
		// Empty HP cells: th04/main/hud/element_put.asm:56-69;
		// power bar: th04/main/hud/bar_put.asm:32-35,71-78.
		switch (row) {
		case 3: return x>=60 && x<68;
		case 4: case 6: case 9: case 22: return x>=56 && x<72;
		case 5: case 8: return x>=61 && x<67;
		case 11: case 13: return (x>=57 && x<61)||(x>=62 && x<72);
		case 15: case 17: case 19: return (x>=58 && x<60)||(x>=62 && x<72);
		case 21: return x>=62 && x<66;
		case 23: return x>=57 && x<71;
		default: return false;
		}
	};
	const auto region=[this,hudCell](int x,int top) {
		const bool playfield=x>=m_pStage->m_playAreaUpperLeftX && x<m_pStage->m_playAreaUpperLeftX+384 &&
			top>=m_pStage->m_playAreaUpperLeftY && top<m_pStage->m_playAreaUpperLeftY+368;
		const int nativeY=top-(m_pStage->m_playAreaUpperLeftY-16);
		const bool hud=nativeY>=0 && hudCell(x/8,nativeY/16);
		return playfield ? 255 : hud ? 128 : 0;
	};
#ifdef __EMSCRIPTEN__
	// Copy on the GPU: a synchronous full-screen readback stalls the room
	// clock. Row 0 holds the exact DAC ramp; each subsequent texel describes
	// an aligned 8x8 cell (playfield, black HUD background, or unchanged).
	web::graphics::Flush();
	glPushAttrib(GL_ALL_ATTRIB_BITS);
	glEnable(GL_TEXTURE_2D);
	if (!m_bombToneTexture) {
		glGenTextures(1,&m_bombToneTable);
		glBindTexture(GL_TEXTURE_2D,m_bombToneTable);
		unsigned char cells[64][256]{};
		for (int y=0;y<height;y+=8) for (int x=0;x<width;x+=8)
			cells[1+y/8][x/8]=region(x,y);
		glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,256,64,0,GL_LUMINANCE,GL_UNSIGNED_BYTE,cells);
		glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
		glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
		glGenTextures(1,&m_bombToneTexture);
		glBindTexture(GL_TEXTURE_2D,m_bombToneTexture);
		glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,width,height,0,GL_RGBA,GL_UNSIGNED_BYTE,nullptr);
		glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
		glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
	}
	glBindTexture(GL_TEXTURE_2D,m_bombToneTable);
	unsigned char row[256][4]{};
	for (int c=0;c<256;c++) row[c][0]=ramp[c];
	glTexSubImage2D(GL_TEXTURE_2D,0,0,0,256,1,GL_RGBA,GL_UNSIGNED_BYTE,row);
	glBindTexture(GL_TEXTURE_2D,m_bombToneTexture);
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
	glCopyTexSubImage2D(GL_TEXTURE_2D,0,0,0,0,0,width,height);
	web::graphics::BombToneTable(m_bombToneTable);
#else
	m_bombTonePixels.resize(width*height*4);
#if defined(TH04_PORTABLE) || defined(__EMSCRIPTEN__)
	web::graphics::Flush();
#endif
	glReadPixels(0,0,width,height,GL_RGBA,GL_UNSIGNED_BYTE,m_bombTonePixels.data());
	for (int y=0;y<height;y++) for (int x=0;x<width;x++) {
		auto* pixel=m_bombTonePixels.data()+(y*width+x)*4;
		const int area=region(x,height-1-y);
		if (area==255 || (area==128 && !(pixel[0]|pixel[1]|pixel[2])))
			for (int c=0;c<3;c++) pixel[c]=ramp[pixel[c]];
		pixel[3]=255;
	}
	if (!m_bombToneTexture) glGenTextures(1,&m_bombToneTexture);
	glPushAttrib(GL_ALL_ATTRIB_BITS);
	glEnable(GL_TEXTURE_2D);
	glBindTexture(GL_TEXTURE_2D,m_bombToneTexture);
	glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,width,height,0,GL_RGBA,GL_UNSIGNED_BYTE,m_bombTonePixels.data());
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
#endif
	glDisable(GL_BLEND);
	glDisable(GL_DEPTH_TEST);
	glDisable(GL_SCISSOR_TEST);
	glDisable(GL_POLYGON_STIPPLE);
	glColorMask(GL_TRUE,GL_TRUE,GL_TRUE,GL_TRUE);
	glTexEnvf(GL_TEXTURE_ENV,GL_TEXTURE_ENV_MODE,GL_REPLACE);
	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(0,width,0,height);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();
	glBegin(GL_QUADS);
	glTexCoord2f(0,0); glVertex2f(0,0);
	glTexCoord2f(1,0); glVertex2f(float(width),0);
	glTexCoord2f(1,1); glVertex2f(float(width),float(height));
	glTexCoord2f(0,1); glVertex2f(0,float(height));
	glEnd();
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();
	glMatrixMode(GL_MODELVIEW);
#ifdef __EMSCRIPTEN__
	web::graphics::BombToneTable(0);
#endif
	glPopAttrib();
}

bool CStageResource::PlayMusic(const char* stem)
{
	char name[16]{};
	if (!stem || !*stem || strlen(stem)>=sizeof(name)) return false;
	strcpy(name,stem);
	CPMDPlayer::UnloadPMDData();
	if (!CCommonFunctionMusicSE::LoadMusicToPMDFromDat(&CGame::s_pCurGame->m_th5Dat2,name)) return false;
	CPMDPlayer::SetVolume(100);
	CPMDPlayer::Play();
	return true;
}

void CStageResource::StartStageMusic()
{
	char stem[]="ST00";
	stem[3]='0'+StageIndex();
	if (StageIndex()==0 && Marisa()) stem[2]='1';
	PlayMusic(stem);
}

void CStageResource::InitImages()
{
	m_emptyImage=C2DImage::Create2DImage(1,1);
	memset(m_emptyImage->GetDataPointer(),0,4);
	m_emptyImage->UploadToTexture();
	m_patternArray.m_emptyImage=m_spriteArray.m_emptyImage=m_emptyImage;

	// TH04 sub_AED0 loads the MPN after the initial BFNT set. Bake these
	// indexed sprites with the final palette; later dialogue loads still apply theirs.
	const bool useBfntPalette=(m_baseMpnTileCount==0);
	// The first three BFNT slots are role-specific. Keep the second bank's
	// palette indices for the coop tint pass without shifting native slots.
	const int other=m_skinSeat[!Marisa()][0];
	if (other>=0) {
		LoadPatterns(Marisa()?"MIKO.BFT":"MARI.BFT",3,false);
		while (m_patternArray.NImage()) {
			const int slot=m_patternArray.NImage()-1;
			m_seatImages[other][slot]=m_patternArray.TakeLastImage();
			m_otherCharaColors[slot]=std::move(m_patternColors[slot]);
		}
	}
	LoadPatterns(Marisa()?"MARI.BFT":"MIKO.BFT",3,useBfntPalette);
	while (m_patternArray.NImage()<3) m_patternArray.AddImage(nullptr);
	LoadPatterns("MIKOD.BFT",4,useBfntPalette);
	while (m_patternArray.NImage()<4) m_patternArray.AddImage(nullptr);
	LoadPatterns("MIKO32.BFT",28,useBfntPalette);
	while (m_patternArray.NImage()<28) m_patternArray.AddImage(nullptr);
	LoadPatterns("MIKO16.BFT",128,useBfntPalette);
	while (m_patternArray.NImage()<128) m_patternArray.AddImage(nullptr);

	char bft[]="ST00.BFT",bmt[]="ST00.BMT",backdrop[]="ST00BK.CDG";
	bft[3]=bmt[3]=backdrop[3]='0'+StageIndex();
	LoadPatterns(bft,256,useBfntPalette);
	LoadPatterns(bmt,256,useBfntPalette);

	m_duelBackdrop={};
	auto loadBackdropTransparent0=[this](const char* name) -> C2DImage* {
		// Emulate PC-98 hardware palette[0] background fill: make palette[0] pixels transparent
		// so each boss's ClearPlayArea(bgR,bgG,bgB) blends seamlessly behind ST0*BK.CDG / ST04.CDG.
		const auto file=ReadMember(name);
		const auto* data=file.data;
		if (data && file.size>=16 && data[10]>=1 && data[11]<=1) {
			const int w=Word(data+2),h=Word(data+4),plane=Word(data);
			const int layout=data[11],stride=plane*(layout==1?5:4);
			if (w>0 && w<=640 && h>0 && h<=400 && plane==w*h/8 && 16+stride<=file.size) {
				auto* img=C2DImage::Create2DImage(w,h);
				auto* out=img->GetDataPointer();
				const auto* colors=data+16+(layout==1?plane:0);
				// MAIN:8818-8847 blits CDG indices with the post-dialog
				// palette. BossStage4 supplies the animated index-zero mask.
				if (StageIndex()==3) m_duelBackdrop.indices.resize(w*h);
				// stage5_render can OR stars over the last boss backdrop.
				if (StageIndex()==4) img->m_planeBits.resize(w*h);
				for (int y=0;y<h;y++) for (int x=0;x<w;x++) {
					const int i=y*w+x;
					int index=0;
					for (int p=0;p<4;p++) index|=((colors[p*plane+i/8]>>(7-i%8))&1)<<p;
					auto* dst=out+i*4;
					memcpy(dst,m_palette+index*3,3);
					dst[3]=index?255:0;
					if (!img->m_planeBits.empty()) img->m_planeBits[i]=static_cast<unsigned char>(index);
					if (!m_duelBackdrop.indices.empty()) {
						m_duelBackdrop.indices[i]=index ? index : 0xff;
						if (index) m_duelBackdrop.used|=1u<<index;
					}
				}
				img->UploadToTexture();
				return img;
			}
		}
		return LoadSprite(name,0,true);
	};

	m_spriteArray.SetImage(0,LoadSprite(Marisa()?"BB1.CDG":"BB0.CDG",0,true));
	LoadSpriteBank(Marisa()?"KAO1.CD2":"KAO0.CD2",2,8);
	LoadBossFaces();
	m_spriteArray.SetImage(16,loadBackdropTransparent0(StageIndex()==3 && !Marisa()?"ST03BK2.CDG":backdrop));
	if (StageIndex()==5) m_spriteArray.SetImage(17,loadBackdropTransparent0("ST05BK2.CDG"));
	// ReC98 th04/main/ems.cpp:64-73: TH04 selects EYE0.CDG..EYE4.CDG by difficulty (Extra -> 4).
	const int eyeRank=(StageIndex()==6) ? 4 : std::clamp(int(CGame::GVar().m_playDifficulty),0,4);
	char eyeName[]="EYE0.CDG";
	eyeName[3]=static_cast<char>('0'+eyeRank);
	m_spriteArray.SetImage(31,LoadSprite(eyeName,0,true));
	m_pImgLogo=LoadSprite(eyeName,0,true);
	if (!m_pImgLogo) {
		m_pImgLogo=C2DImage::Create2DImage(1,1);
		memset(m_pImgLogo->GetDataPointer(),0,4);
		m_pImgLogo->UploadToTexture();
	}
	InitSpecificImages();
#ifdef __EMSCRIPTEN__
	RefreshSpriteAtlas();
#endif
}

void CStageResource::DrawGauge(int curValue,int fullValue,int drawX,int drawY,float colorR,float colorG,float colorB)
{
	if (curValue<=0) return;
	if (curValue>fullValue) curValue=fullValue;
	unsigned char str[8];
	if (curValue==fullValue)
		for (int i=0;i<8;i++)
			str[i]=0x30+i;
	else
	{
		curValue=curValue*128/fullValue;
		// TH04 hud/bar_put.asm:40-62. Full cells in a partial bar use
		// g_BAR_16W (2F). Only a maxed bar uses the 30..37 sequence.
		for (int i=0;i<curValue/16;i++)
			str[i]=0x2f;
		for (int i=curValue/16;i<8;i++)
			str[i]=2;
		if (curValue%16)
			str[curValue/16]=curValue%16+0x20-1;
	}
	CTh5ExtFont::DrawExtString(str,8,drawX,drawY,colorR,colorG,colorB);
}

void CStageResource::DrawEnemyGauge(int drawn)
{
	if (drawn <= 0 || practice::Options().eosdBar || practice::Options().ringBar) return;
	// All actors supply the animated TRAM width, already in 0..128 units.
	constexpr float colors[][3] = {{1,0,0},{1,0,1},{0,1,1},{1,1,0},{1,1,1}};
	const auto& color = colors[drawn / 32];
	DrawGauge(drawn,128,448,184,color[0],color[1],color[2]);
	const unsigned char enemy[] = {0xea,0xeb,0xec};
	CTh5ExtFont::DrawExtString(enemy,3,488,168,1,1,0);
}

void CStageResource::DrawNumber(int numX,int numY,int number,int nDigit,bool leadingZero,bool rightAlign,float colorR,float colorG,float colorB)
{
	if (nDigit<=0 || nDigit>20) return;
	unsigned char digit[20];
	for (int i=0;i<nDigit;i++)
	{
		digit[i]=number%10;
		number/=10;
	}
	digit[nDigit-1]+=number*10;		//this is to simulate "score overflow to hex value" of PC98 ver
	int startDigit=nDigit-1;
	if (leadingZero==false)
	{
		startDigit=0;
		for (int i=0;i<nDigit;i++)
			if (digit[i]!=0)
				startDigit=i;
	}
	if (rightAlign)
		numX+=16*(nDigit-1-startDigit);
	for (int i=startDigit;i>=0;i--)
	{
		CTh5ExtFont::DrawExtChar(digit[i]+0xa0,numX,numY,colorR,colorG,colorB);
		numX+=16;
	}
}

void CStageResource::DrawCircle(float gameCoordX,float gameCoordY,float radius,float colorR,float colorG,float colorB,bool bSolid,float alpha)
{
	// TH04 MAIN:3204,3911,8137 uses master.lib/grcg_circle[fill].asm.
	// Work in screen pixels and emit inclusive horizontal spans, including
	// the poles. A GL polygon misses the endpoints and shifts the outline.
	const int cx=(int(gameCoordX)>>4)+m_pStage->m_playAreaUpperLeftX;
	const int cy=CGame::s_pCurGame->m_gameWindow.m_height-1-
		((int(gameCoordY)>>4)+m_pStage->m_playAreaUpperLeftY);
	const int r=int(radius)>>4;
	if (r<0) return;

	glDisable(GL_TEXTURE_2D);
	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(0,CGame::s_pCurGame->m_windowWidth,
			   0,CGame::s_pCurGame->m_windowHeight);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();

	glColor4f(colorR,colorG,colorB,alpha);
	glDisable(GL_DEPTH_TEST);
	glEnable(GL_BLEND);
	glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);
	glPolygonMode(GL_FRONT_AND_BACK,GL_FILL);
	glBegin(GL_QUADS);
	const auto span=[&](int left,int right,int dy) {
		// grcg_circle.asm:228-229 uses JAE for the lower half (including
		// the center row). The upper half and circlefill include ClipYH.
		if (!bSolid && dy<=0 && (int(gameCoordY)>>4)-dy>=367) return;
		const float x0=float(cx+left), x1=float(cx+right+1), y=float(cy+dy);
		glVertex2f(x0,y); glVertex2f(x1,y);
		glVertex2f(x1,y+1); glVertex2f(x0,y+1);
	};
	const auto rows=[&](int x,int y) {
		if (bSolid) {
			span(-x,x,y);
			if (y) span(-x,x,-y);
		} else {
			span(x,x,y);
			if (x) span(-x,-x,y);
			if (y) span(x,x,-y);
			if (x && y) span(-x,-x,-y);
		}
	};
	for (int x=r,y=0,error=r;x>=y;++y) {
		rows(x,y);
		error-=2*y+1;
		// A filled outer row is emitted only at its widest extent.
		if (x!=y && (!bSolid || error<0)) rows(y,x);
		if (error<0) {
			--x;
			error+=2*x;
		}
	}
	glEnd();
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();
}

// MAIN:3163,10177 and grcg_vline.asm: one addressed pixel per row,
// including both endpoints. A GL line on an integer edge can land at x-1.
void CStageResource::DrawWarningColumn(int x,int top,const unsigned char* rgb)
{
	constexpr int bottom=367;
#ifdef TH04_DETAIL_AUDIT
	if (detail_audit::drawing)
		detail_audit::emit(11,detail_audit::layer,(x+m_pStage->m_playAreaUpperLeftX)*16,
			(top+m_pStage->m_playAreaUpperLeftY)*16,(bottom+m_pStage->m_playAreaUpperLeftY)*16,16);
#endif
	if (x<0 || x>=384 || top>bottom) return;
	top=std::max(0,top);
	DrawRectangle(float(x*16),float(top*16),16.f,float((bottom-top+1)*16),
		rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f,true);
}

// master.lib/cutline.asm clips x first, dividing toward zero relative to
// the opposite endpoint. Clipping after rasterization changes the slope.
void CStageResource::DrawGrcgLine(int x0, int y0, int x1, int y1, const unsigned char* rgb,
                                  const void* from,const void* to)
{
	const auto clip=[](int& x, int& y, int otherX, int otherY) {
		if (x<0 || x>383) {
			if (x==otherX) return false;
			const int edge=std::clamp(x,0,383);
			y=otherY+(edge-otherX)*(y-otherY)/(x-otherX);
			x=edge;
		}
		if (y<0 || y>367) {
			if (y==otherY) return false;
			const int edge=std::clamp(y,0,367);
			x=otherX+(edge-otherY)*(x-otherX)/(y-otherY);
			y=edge;
		}
		return x>=0 && x<=383;
	};
	if (std::max(x0,x1)<0 || std::min(x0,x1)>383 ||
	    std::max(y0,y1)<0 || std::min(y0,y1)>367) return;
	if (!clip(x0,y0,x1,y1) || !clip(x1,y1,x0,y0)) return;

	// grcg_line.asm:130-195,250-289. Walk left to right, accumulate a
	// truncated 16-bit fraction from 0x8000, and include both endpoints.
	if (x0>x1) {
		std::swap(from,to);
		std::swap(x0,x1);
		std::swap(y0,y1);
	}
	const int dx=x1-x0, dy=std::abs(y1-y0), sign=y1<y0 ? -1 : 1;
	const int length=std::max(dx,dy);
	const int step=length ? (std::min(dx,dy)<<16)/length : 0;
	const int left=m_pStage->m_playAreaUpperLeftX+x0;
	const int bottom=CGame::s_pCurGame->m_gameWindow.m_height-m_pStage->m_playAreaUpperLeftY-y0;

	glDisable(GL_TEXTURE_2D);
	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(0,CGame::s_pCurGame->m_windowWidth,0,CGame::s_pCurGame->m_windowHeight);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();
	glDisable(GL_DEPTH_TEST);
	glDisable(GL_BLEND);
	glColor3f(rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f);
	glBegin(GL_QUADS);
	const auto a=web::graphics::Follow(from), b=web::graphics::Follow(to);
	for (int i=0;i<=length;++i) {
		const float t=length ? float(i)/length : 0;
		web::graphics::Motion link(web::graphics::Offset{
			a.x0+(b.x0-a.x0)*t,a.y0+(b.y0-a.y0)*t,
			a.x1+(b.x1-a.x1)*t,a.y1+(b.y1-a.y1)*t});
		const int minor=(0x8000+i*step)>>16;
		const float x=float(left+(dx>=dy ? i : minor));
		const float y=float(bottom-sign*(dx>=dy ? minor : i));
		glVertex2f(x,y); glVertex2f(x,y-1);
		glVertex2f(x+1,y-1); glVertex2f(x+1,y);
	}
	glEnd();
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();
}

void CStageResource::DrawLine(float gameCoordSrcX,float gameCoordSrcY,float gameCoordTarX,float gameCoordTarY,
							  float colorR,float colorG,float colorB,float width,const void* tip)
{
	gameCoordSrcX=gameCoordSrcX/16.0f+m_pStage->m_playAreaUpperLeftX;
	gameCoordSrcY=gameCoordSrcY/16.0f+m_pStage->m_playAreaUpperLeftY;
	gameCoordSrcY=CGame::s_pCurGame->m_gameWindow.m_height-1-gameCoordSrcY;
	gameCoordTarX=gameCoordTarX/16.0f+m_pStage->m_playAreaUpperLeftX;
#ifdef TH04_DETAIL_AUDIT
	if (detail_audit::drawing && gameCoordSrcX==gameCoordTarX)
		detail_audit::emit(11,detail_audit::layer,std::lround(gameCoordSrcX*16),
			std::lround((CGame::s_pCurGame->m_gameWindow.m_height-1-gameCoordSrcY)*16),
			std::lround(gameCoordTarY+16*m_pStage->m_playAreaUpperLeftY),std::lround(width*16));
#endif
	gameCoordTarY=gameCoordTarY/16.0f+m_pStage->m_playAreaUpperLeftY;
	gameCoordTarY=CGame::s_pCurGame->m_gameWindow.m_height-1-gameCoordTarY;
	glDisable(GL_TEXTURE_2D);
	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(0,CGame::s_pCurGame->m_windowWidth,
			   0,CGame::s_pCurGame->m_windowHeight);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();

	glColor4f(colorR,colorG,colorB,1);
	glDisable(GL_DEPTH_TEST);
	glDisable(GL_BLEND);
#ifdef __EMSCRIPTEN__
 // WebGL implementations commonly expose only 1 px hardware lines. Submit the
 // laser body as filled geometry so its colored edge and white core keep width.
 if(width>1){
  const float dx=gameCoordTarX-gameCoordSrcX,dy=gameCoordTarY-gameCoordSrcY;
  const float length=sqrtf(dx*dx+dy*dy);
  if(length>0){const float nx=-dy/length*width*.5f,ny=dx/length*width*.5f;
   glBegin(GL_QUADS);
   glVertex2f(gameCoordSrcX+nx,gameCoordSrcY+ny);
   {
    web::graphics::Motion end(web::graphics::Follow(tip));
    glVertex2f(gameCoordTarX+nx,gameCoordTarY+ny);
    glVertex2f(gameCoordTarX-nx,gameCoordTarY-ny);
   }
   glVertex2f(gameCoordSrcX-nx,gameCoordSrcY-ny);
   glEnd();
  }
 }else
#endif
 {
	glLineWidth(width);
    glBegin(GL_LINES);
		glVertex2f(gameCoordSrcX,gameCoordSrcY);
		web::graphics::Motion end(web::graphics::Follow(tip));
		glVertex2f(gameCoordTarX,gameCoordTarY);
	glEnd();
	glLineWidth(1);
 }
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();
}

void CStageResource::DrawPoint(float gameCoordX,float gameCoordY,float colorR,float colorG,float colorB)
{
	gameCoordX=gameCoordX/16.0f+m_pStage->m_playAreaUpperLeftX;
	gameCoordY=gameCoordY/16.0f+m_pStage->m_playAreaUpperLeftY;
	gameCoordY=CGame::s_pCurGame->m_gameWindow.m_height-1-gameCoordY;

	glDisable(GL_TEXTURE_2D);
	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(0,CGame::s_pCurGame->m_windowWidth,
			   0,CGame::s_pCurGame->m_windowHeight);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();

	glColor4f(colorR,colorG,colorB,1);
	glDisable(GL_DEPTH_TEST);
	glDisable(GL_BLEND);
    glBegin(GL_POINTS);
		// Address the center of the exact pixel selected by item_splash_dot_render.
		glVertex2f(gameCoordX+0.5f,gameCoordY+0.5f);
	glEnd();
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();
}

void CStageResource::DrawRectangle(float gameCoordX,float gameCoordY,float width,float height,
						   float colorR,float colorG,float colorB,bool bSolid,float alpha)
{
	gameCoordX=gameCoordX/16.0f+m_pStage->m_playAreaUpperLeftX;
	gameCoordY=gameCoordY/16.0f+m_pStage->m_playAreaUpperLeftY;
	width/=16.0f;
	height/=16.0f;
	CCommonFunctionGraphic::DrawRectangle(gameCoordX,gameCoordY,gameCoordX+width-1,gameCoordY+height-1,
										  colorR,colorG,colorB,alpha,bSolid);
}

void CStageResource::DrawPlayAreaMask(unsigned char *pMask,float colorR,float colorG,float colorB)
{
	if (!pMask) return;
	const float opacity=CGame::GVar().m_options.reduceFlashes ? .5f : 1.f;
	for (int i=0;i<23;i++)
		for (int j=0;j<24;j++)
			if ((pMask[i*4+j/8]&(1<<(7-j%8)))!=0)
			{
				float x,y;
				x=(float)(m_pStage->m_playAreaUpperLeftX+j*16);
				y=(float)(m_pStage->m_playAreaUpperLeftY+i*16);
				CCommonFunctionGraphic::DrawRectangle(x,y,x+15,y+15,colorR,colorG,colorB,opacity);
			}
}

void CStageResource::DrawStageObjectImage(C2DImage *pImage,float gameCoordX,float gameCoordY)
{
	pImage->Draw(gameCoordX/16-pImage->m_width/2+m_pStage->m_playAreaUpperLeftX,
				 gameCoordY/16-pImage->m_height/2+m_pStage->m_playAreaUpperLeftY);
}
void CStageResource::DrawStageObjectImageColorScaled(C2DImage *pImage,float gameCoordX,float gameCoordY,
												   float colorR,float colorG,float colorB,float opacity)
{
	pImage->DrawColorScaled(gameCoordX/16-pImage->m_width/2+m_pStage->m_playAreaUpperLeftX,
							gameCoordY/16-pImage->m_height/2+m_pStage->m_playAreaUpperLeftY,
							colorR,colorG,colorB,true,opacity);
}
int CStageResource::ResolveMapTileVRAMOffset(unsigned short imageVO)
{
	if (m_baseMpnTileCount<=0) return 0;
	const int xByte=imageVO%80;
	const int yLine=imageVO/80;
	if (xByte>=72 && ((xByte-72)&1)==0 && (yLine&15)==0) {
		const int idx=((xByte-72)/2)*25+(yLine/16);
		if (idx>=0 && idx<m_baseMpnTileCount) return idx;
	}
	const auto it=m_customMapTiles.find(imageVO);
	if (it!=m_customMapTiles.end()) return it->second;
	// Synthesize a 16x16 tile sampled from the 640x400 VRAM page where MPN
	// tiles occupy x=576..639 (byte columns 72..79, 4x25 tiles).
	auto* image=C2DImage::Create2DImage(16,16);
	auto* out=image->GetDataPointer();
	const int newIdx=m_mpnArray.NImage();
	const size_t baseOffset=m_stage5TileIndices.size();
	m_stage5TileIndices.resize(baseOffset+256,0);
	const int srcBaseX=xByte*8;
	for (int dy=0;dy<16;dy++) {
		const int vy=(yLine+dy)%400;
		const int ty=vy/16;
		const int localY=vy%16;
		const int glRow=15-dy;
		for (int dx=0;dx<16;dx++) {
			const int vx=(srcBaseX+dx)%640;
			unsigned char cidx=0;
			if (vx>=576 && vx<640) {
				const int tx=(vx-576)/16;
				const int tile=tx*25+ty;
				if (tile>=0 && tile<m_baseMpnTileCount &&
					size_t(tile*256+(15-localY)*16+(vx%16))<baseOffset)
					cidx=m_stage5TileIndices[tile*256+(15-localY)*16+(vx%16)];
			}
			m_stage5TileIndices[baseOffset+glRow*16+dx]=cidx;
			auto* dst=out+(glRow*16+dx)*4;
			dst[0]=Palette4To8(m_palette[cidx*3+0]>>4);
			dst[1]=Palette4To8(m_palette[cidx*3+1]>>4);
			dst[2]=Palette4To8(m_palette[cidx*3+2]>>4);
			dst[3]=255;
		}
	}
	image->UploadToTexture();
	m_mpnArray.AddImage(image);
	m_customMapTiles[imageVO]=newIdx;
	return newIdx;
}

void CStageResource::SetGlobalPalette0(unsigned char r,unsigned char g,unsigned char b)
{
	// The caller submits the entire palette even if entry zero is unchanged.
	m_holdDialoguePalette=false;
	if (m_palette[0]==r && m_palette[1]==g && m_palette[2]==b) return;
	m_palette[0]=r;
	m_palette[1]=g;
	m_palette[2]=b;
	m_tileColorsChanged=true;
}

void CStageResource::RefreshTileColors()
{
	m_tileColorsChanged=false;
	const int nTiles=m_mpnArray.NImage();
	if (nTiles<=0 || int(m_stage5TileIndices.size())<nTiles*256) return;
	unsigned char rgba[16*16*4];
	for (int i=0;i<nTiles;i++) {
		const unsigned char* idx=&m_stage5TileIndices[i*256];
		bool hasZero=false;
		for (int k=0;k<256;k++) if (idx[k]==0) { hasZero=true; break; }
		if (!hasZero) continue;
		auto* img=m_mpnArray.GetImagePtr(i);
		if (!img || !img->GetTexID()) continue;
		for (int k=0;k<256;k++) {
			const int c=idx[k]*3;
			rgba[k*4+0]=Palette4To8(m_palette[c+0]>>4);
			rgba[k*4+1]=Palette4To8(m_palette[c+1]>>4);
			rgba[k*4+2]=Palette4To8(m_palette[c+2]>>4);
			rgba[k*4+3]=255;
		}
		glBindTexture(GL_TEXTURE_2D,img->GetTexID());
		glTexSubImage2D(GL_TEXTURE_2D,0,0,0,16,16,GL_RGBA,GL_UNSIGNED_BYTE,rgba);
	}
}

void CStageResource::DrawEnemyHitAt(C2DImage *image,float left,float top,bool pureWhite)
{
	if (CGame::GVar().m_options.reduceFlashes)
		image->DrawColorScaled(left,top,1.f,.82f,.82f);
	else if (pureWhite)
		image->DrawWhiteMask(left,top);
	else
		image->DrawColorMask(left,top,m_palette[45]/255.f,m_palette[46]/255.f,m_palette[47]/255.f);
}

void CStageResource::DrawEnemyHit(C2DImage *image,float gameCoordX,float gameCoordY)
{
	DrawEnemyHitAt(image,gameCoordX/16-image->m_width/2+m_pStage->m_playAreaUpperLeftX,
	                     gameCoordY/16-image->m_height/2+m_pStage->m_playAreaUpperLeftY);
}

void CStageResource::DrawStageObjectImageWhiteMask(C2DImage *pImage,float gameCoordX,float gameCoordY)
{
	pImage->DrawColorMask(gameCoordX/16-pImage->m_width/2+m_pStage->m_playAreaUpperLeftX,
						  gameCoordY/16-pImage->m_height/2+m_pStage->m_playAreaUpperLeftY,
						  m_palette[45]/255.0f,m_palette[46]/255.0f,m_palette[47]/255.0f);
}
void CStageResource::DrawStageObjectImageRedMask(C2DImage *pImage,float gameCoordX,float gameCoordY)
{
	pImage->DrawRedPlaneMask(gameCoordX/16-pImage->m_width/2+m_pStage->m_playAreaUpperLeftX,
							 gameCoordY/16-pImage->m_height/2+m_pStage->m_playAreaUpperLeftY);
}
void CStageResource::DrawDialogueFace(C2DImage* image,int x,int y)
{
	// CD2 stores bitplanes, not RGB. A dialogue fade can commit a new DAC
	// after the bank was loaded (notably Yuuka's clothing in stages 5 and 6).
	// Re-decode only a visible cel whose displayed palette has changed.
	const auto it=m_portraits.find(image);
	const auto* palette=DisplayPalette();
	if (it!=m_portraits.end() && memcmp(it->second.palette.data(),palette,sizeof(m_palette))) {
		auto& face=it->second;
		const auto file=ReadMember(face.bank.c_str());
		if (!file.data || file.size<16 || Word(file.data+2)!=image->m_width ||
		    Word(file.data+4)!=image->m_height) return;
		CCD2CDGFile decoder(file.data,file.size);
		unsigned char rgb[48];
		for (int i=0;i<48;++i) rgb[i]=Palette4To8(palette[i]>>4);
		std::vector<unsigned char> rgba(size_t(image->m_width)*image->m_height*4);
		if (decoder.ExtractImage(rgba.data(),face.cel,rgb,&image->m_planeBits)) {
			glBindTexture(GL_TEXTURE_2D,image->GetTexID());
			glTexSubImage2D(GL_TEXTURE_2D,0,0,0,image->m_width,image->m_height,GL_RGBA,GL_UNSIGNED_BYTE,rgba.data());
			memcpy(face.palette.data(),palette,sizeof(m_palette));
		}
	}
	image->Draw(float(x),float(y));
	if (image->m_planeBits.empty()) return;
	DrawStageObjectImagePlaneOR(image,
		float((x+image->m_width/2-m_pStage->m_playAreaUpperLeftX)*16),
		float((y+image->m_height/2-m_pStage->m_playAreaUpperLeftY)*16),
		0x0f);
}
void CStageResource::DrawStageObjectImagePlaneOR(C2DImage *pImage,float gameCoordX,float gameCoordY,
	unsigned char planeOrMask,const unsigned char* backdropIndices)
{
	// ReC98 libs/master.lib/super_put_1plane.asm:54-91 (PLANE_PUT | GC_BI):
	// ORs the selected PC-98 bitplanes onto underlying VRAM pixels wherever the sprite is opaque.
	if (!pImage || pImage->m_planeBits.empty()) return;
	const int winW=CGame::s_pCurGame->m_windowWidth;
	const int winH=CGame::s_pCurGame->m_gameWindow.m_height;
	const int drawX=(int)(gameCoordX/16.0f)-pImage->m_width/2+m_pStage->m_playAreaUpperLeftX;
	const int drawY=(int)(gameCoordY/16.0f)-pImage->m_height/2+m_pStage->m_playAreaUpperLeftY;
#ifdef TH04_DETAIL_AUDIT
	detail_audit::image(pImage,float(drawX),float(drawY),3,planeOrMask);
#endif
	const int x0=(std::max)(0,drawX);
	const int y0=(std::max)(0,drawY);
	const int x1=(std::min)(winW,drawX+pImage->m_width);
	const int y1=(std::min)(winH,drawY+pImage->m_height);
	const int rw=x1-x0, rh=y1-y0;
	if (rw<=0 || rh<=0) return;
	const int glY=winH-y1;
#if defined(TH04_PORTABLE) || defined(__EMSCRIPTEN__)
	web::graphics::Flush();
#endif
	m_planeOrPixels.resize(size_t(rw)*size_t(rh)*4);
	glReadPixels(x0,glY,rw,rh,GL_RGBA,GL_UNSIGNED_BYTE,m_planeOrPixels.data());
	const auto* palette=DisplayPalette();
	unsigned char pal[16][3];
	for (int i=0;i<16;i++) {
		pal[i][0]=Palette4To8(palette[i*3+0]>>4);
		pal[i][1]=Palette4To8(palette[i*3+1]>>4);
		pal[i][2]=Palette4To8(palette[i*3+2]>>4);
	}
	for (int py=0;py<rh;py++) {
		// OpenGL readback & C2DImage data are both bottom-up.
		const int screenTopY=(y1-1)-py;
		const int imgTopY=screenTopY-drawY;
		const int imgRow=pImage->m_height-1-imgTopY;
		for (int px=0;px<rw;px++) {
			const int imgCol=(x0+px)-drawX;
			unsigned char* dp=m_planeOrPixels.data()+(py*rw+px)*4;
			const unsigned char bits=pImage->m_planeBits[imgRow*pImage->m_width+imgCol]&planeOrMask;
			if (!bits) {
				dp[3]=0;
				continue;
			}
			// Prefer the exact background index if several DAC colors match.
			// Foreground pixels can still override it (Bomb, other sprites).
			const int bx=x0+px-m_pStage->m_playAreaUpperLeftX;
			const int by=screenTopY-m_pStage->m_playAreaUpperLeftY;
			const int base=(backdropIndices && unsigned(bx)<384 && unsigned(by)<368)
				? backdropIndices[by*384+bx] : 0;
			int bestIdx=base, bestDist=0x7fffffff;
			for (int n=0;n<16;n++) {
				const int i=(base+n)&15;
				const int dr=int(dp[0])-int(pal[i][0]);
				const int dg=int(dp[1])-int(pal[i][1]);
				const int db=int(dp[2])-int(pal[i][2]);
				const int d=dr*dr+dg*dg+db*db;
				if (d<bestDist) { bestDist=d; bestIdx=i; if (d==0) break; }
			}
			const int outIdx=(bestIdx | bits) & 15;
			dp[0]=pal[outIdx][0];
			dp[1]=pal[outIdx][1];
			dp[2]=pal[outIdx][2];
			dp[3]=255;
		}
	}
	if (!m_planeOrTexture) glGenTextures(1,&m_planeOrTexture);
	glPushAttrib(GL_ALL_ATTRIB_BITS);
	glEnable(GL_TEXTURE_2D);
	glBindTexture(GL_TEXTURE_2D,m_planeOrTexture);
	glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,rw,rh,0,GL_RGBA,GL_UNSIGNED_BYTE,m_planeOrPixels.data());
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
	glEnable(GL_BLEND);
	glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);
	glDisable(GL_DEPTH_TEST);
	glTexEnvf(GL_TEXTURE_ENV,GL_TEXTURE_ENV_MODE,GL_REPLACE);
	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(0,CGame::s_pCurGame->m_windowWidth,0,CGame::s_pCurGame->m_windowHeight);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();
	glBegin(GL_QUADS);
	glTexCoord2f(0,0); glVertex2f(float(x0),float(glY));
	glTexCoord2f(1,0); glVertex2f(float(x1),float(glY));
	glTexCoord2f(1,1); glVertex2f(float(x1),float(glY+rh));
	glTexCoord2f(0,1); glVertex2f(float(x0),float(glY+rh));
	glEnd();
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();
	glMatrixMode(GL_MODELVIEW);
	glPopAttrib();
}
void CStageResource::ClearPlayArea(float colorR,float colorG,float colorB)
{
	CCommonFunctionGraphic::DrawRectangle((float)(m_pStage->m_playAreaUpperLeftX),
										  (float)(m_pStage->m_playAreaUpperLeftY),
										  (float)(m_pStage->m_playAreaUpperLeftX+384),
										  (float)(m_pStage->m_playAreaUpperLeftY+368),
										  colorR,colorG,colorB);
}

}

#ifdef __EMSCRIPTEN__
void th5w::CStageResource::RefreshSpriteAtlas(){
 if(m_spriteAtlas){glDeleteTextures(1,&m_spriteAtlas);m_spriteAtlas=0;}
 std::vector<GLuint> sprites;
 for(auto* images:{&m_patternArray,&m_spriteArray})for(int i=0;i<images->NImage();i++)if(auto* image=images->GetImagePtr(i))sprites.push_back(image->GetTexID());
 sprites.push_back(m_pImgDotBullet->GetTexID());sprites.push_back(m_pImgDotBulletShadow->GetTexID());
 for(auto* image:m_pImgSpark)sprites.push_back(image->GetTexID());for(auto* image:m_pImgNumber)sprites.push_back(image->GetTexID());
 m_spriteAtlas=web::graphics::MakeSpriteAtlas(sprites.data(),int(sprites.size()));
}
#endif
