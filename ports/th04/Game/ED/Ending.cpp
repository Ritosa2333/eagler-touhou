#include "Ending.h"
#include "../Game.h"
#include "../Original/OriginalMath.h"
#include "../../gameLib/CommonFunction/CommonFunctionGraphic.h"
#include "../../gameLib/CommonFunction/CommonFunctionInput.h"
#include "../../gameLib/CommonFunction/CommonFunctionMusicSE.h"
#include "../../portable/GameText.hpp"
#include <sstream>
#include "../../gameLib/Graphic/Th5ExtFont.h"
#include "../../gameLib/PMDPlayer/PMDPlayer.h"
#if defined(TH04_PORTABLE) || defined(__EMSCRIPTEN__)
#include "../../portable/Graphics.hpp"
#endif
#include <algorithm>
#include <cstdio>
#include <cstdlib>

namespace th5w {
namespace {
constexpr int ScreenTop=40;
constexpr int BoxLeft=80, BoxTop=320, BoxRight=560, BoxBottom=384;
constexpr int PicX=160, PicY=64, PicW=320, PicH=200;
constexpr int DissolveFrames=126; // th04_maine.asm: 63 distance steps, two VSYNCs each.
struct Card { int file,x,y,page; };
constexpr Card Cards[]={
	{1,352,160,0},{2,192,128,0},{3,288,200,0},
	{4,32,112,1},{5,32,184,1},{8,64,184,1},{9,64,184,1},{6,32,184,1},{7,32,336,1}
};
constexpr unsigned Bit(int i) { return 1u<<i; }
struct StaffCue { int measure,fallback; unsigned out; int in; bool pageChange; };
constexpr StaffCue Cues[]={
	{3,64,0,0,false},{7,160,Bit(0),1,false},{11,160,0,2,false},
	{19,160,Bit(1)|Bit(2),-1,true},{23,160,0,3,false},{27,160,0,4,false},
	{31,160,Bit(4),5,false},{35,160,Bit(5),6,false},{39,160,Bit(6),7,false},
	{43,160,Bit(3)|Bit(7),8,false},{48,160,0,-1,false}
};
constexpr int FadeFrames=69; // palette_*_(4): 1 alignment VSync + 17*4 = 69 frames.
// EGC masks are indexed by absolute VRAM scanline, not glyph-local rows.
void Mask(const unsigned short* rows)
{
 GLubyte bits[128]={};
 for(int y=0;y<32;++y)for(int x=0;x<32;++x)
  if(rows[(439-y)&3]&(0x8000>>(x&15)))bits[y*4+x/8]|=0x80>>(x&7);
 glPolygonStipple(bits);glEnable(GL_POLYGON_STIPPLE);
}
constexpr unsigned short PicMasks[4][4]={{0,0x1111,0,0x4444},{0x8888,0x1111,0x2222,0x4444},
 {0xaaaa,0x5555,0xaaaa,0x5555},{0xeeee,0x7777,0xbbbb,0xdddd}};
constexpr unsigned short BoxMasks[4][4]={{0x8888,0,0x2222,0},{0x8888,0x4444,0x2222,0x1111},
 {0xaaaa,0x4444,0xaaaa,0x1111},{0xaaaa,0x4444,0xaaaa,0x5555}};
int Lower(int c) { return c>='A' && c<='Z'?c+'a'-'A':c; }
int Pow2(int n) { int p=1; while (p<n) p*=2; return p; }
bool Separator(int c) { return (c>=0 && c<=32) || c==127; }

struct Member { unsigned char* data=nullptr; int size=0; };
Member ReadMember(const char* name)
{
	auto& pack=CGame::s_pCurGame->m_th5Dat1;
	const int idx=pack.GetChildFileIndex(name);
	if (idx<0) return {};
	const int bytes=pack.GetChildFileLength(idx);
	return bytes>0?Member{pack.GetChildFileContentPointer(idx),bytes}:Member{};
}

bool HasPIHeader(const Member& file)
{
	// The shared PI decoder expects a complete header. Reject empty or short
	// archive entries before passing them on to it.
	if (!file.data || file.size<20 || file.data[0]!='P' || file.data[1]!='i') return false;
	int i=2;
	while (i<file.size && file.data[i]!=0x1a) ++i;
	while (i<file.size && file.data[i]!=0) ++i;
	if (file.size-i<11 || file.data[i+4]!=4) return false;
	const bool hasPalette=(file.data[i+1]&128)==0;
	const int ext=i+9;
	const int dims=ext+2+(file.data[ext]<<8)+file.data[ext+1];
	if (file.size-dims<=4+(hasPalette?48:0)) return false;
	const int w=(file.data[dims]<<8)+file.data[dims+1];
	const int h=(file.data[dims+2]<<8)+file.data[dims+3];
	return w>=2 && w<=640 && !(w&1) && h>0 && h<=400;
}
}

CEnding::CEnding() = default;
CEnding::~CEnding() = default;

void CEnding::Initialize(int edType)
{
	// ReC98 end_animate(): _ED<character><shot><result>.TXT. TH04's result
	// digit is 0 for good and 1 for bad, unlike the caller's edType.
	Finish();
	CPMDPlayer::Pause(); CPMDPlayer::SetVolume(100);
	m_indexedImages.clear();
	m_loadedImage.reset(); m_background.reset(); m_boxBgSnapshot.reset();
	m_picture={}; m_previousPicture={};
	m_staffBackgrounds={}; m_staffCards={}; m_staffPlanes={}; m_staffAngle=0;
	m_palette.fill(0); m_palette[45]=m_palette[46]=m_palette[47]=255;
	m_picturePalette=m_palette;
	m_script=m_scriptEnd=nullptr;
	m_displayPage=0; m_drawBoxBgSnapshot=false;
	ClearText(false);
	m_color=15; m_textInterval=1; m_weight=2;
	m_tone=m_fadeTarget=m_fadeStart=100; m_fadeInterval=1; m_fadeClock=0;
	m_fadeActive=m_fadeAligned=false; m_pendingTone=-1;
	m_wait=m_shake=m_textFade=m_pictureFade=0;
	m_pictureFadeFast=m_textFadeFast=m_waitFast=m_shakeFast=false;
	m_waitMeasure=-1; m_waitKey=m_clearAfterWait=false;
	m_lastKey=CCommonFunctionInput::GetAllKeyState();
	m_lastWaitKey=m_lastKey&static_cast<unsigned short>(~0xc0);
	if (edType!=0 && edType!=1) return; // Extra has no TH04 scripted ending.
	const auto& gv=CGame::GVar();
	const int character=gv.m_playChara&1, shot=gv.m_playShotType&1;
	const bool good=edType==1 && gv.m_playDifficulty!=0;
	m_pageIndex=0;
	m_translation="E"+std::to_string(character)+std::to_string(shot)+(good?"0-":"1-");
	char name[16];
	std::snprintf(name,sizeof(name),"_ED%d%d%d.TXT",character,shot,good?0:1);
	auto file=ReadMember(name);
	if (!file.data) {
		// Also accept packs with the six scripts in a flat ED00..ED05 bank.
		const int flat=good?2+character*2+shot:character;
		std::snprintf(name,sizeof(name),"ED%02d.TXT",flat);
		file=ReadMember(name);
		if (!file.data) {
			std::snprintf(name,sizeof(name),"_ED%02d.TXT",flat);
			file=ReadMember(name);
		}
	}
	if (!file.data) return;
	m_script=file.data;
	m_scriptEnd=file.data+file.size;
	m_scene=Scene::Script;
}

int CEnding::Peek() const { return m_script && m_script<m_scriptEnd?*m_script:-1; }
int CEnding::Take() { const int c=Peek(); if (c>=0) ++m_script; return c; }

int CEnding::ReadNumber(int fallback)
{
	int n=0,count=0;
	while (count<3 && Peek()>='0' && Peek()<='9') { n=n*10+Take()-'0'; ++count; }
	return count?n:fallback;
}

int CEnding::ReadNumberComma(int fallback)
{
	if (Peek()!=',') return fallback;
	Take();
	return ReadNumber(fallback);
}

void CEnding::ReadFilename(char (&name)[64])
{
	int n=0;
	// TH03/formats/script.hpp script_param_read_fn: consume a separator or 12 bytes.
	while (n<12 && Peek()>=0) {
		const int c=Take();
		if (Separator(c)) break;
		name[n++]=static_cast<char>(c);
	}
	name[n]=0;
}

CEnding::Image CEnding::LoadPI(char* name,Palette& palette)
{
	if (!HasPIHeader(ReadMember(name))) return {};
	op::IndexedPI indices;
	if (!indices.Load(CGame::s_pCurGame->m_th5Dat1,name,palette)) return {};
	auto* image=indices.Image(m_palette); if (!image) return {};
	Image owned(image,[](C2DImage* img) { img->Destroy(); });
	m_indexedImages.push_back({owned,std::move(indices)});
	return owned;
}

void CEnding::ApplyPalette()
{
 for(auto& image:m_indexedImages)image.indices.Recolor(*image.image,m_palette);
}

void CEnding::PruneUnusedImages()
{
	// ReC98 cutscene.cpp:54,811-845 & th04_maine.asm:710-754:
	// Drop decoded PI buffers no longer referenced by any active picture/background layer.
	m_indexedImages.erase(std::remove_if(m_indexedImages.begin(),m_indexedImages.end(),
		[](const IndexedImage& entry){ return entry.image.use_count()<=1; }),
		m_indexedImages.end());
}

CEnding::Image CEnding::LoadCard(char* name,Palette& palette)
{
	const auto file=ReadMember(name);
	if (!file.data || file.size<16 || file.data[10]<1 || file.data[11]>1) return {};
	const auto word=[&file](int i) { return file.data[i]+(file.data[i+1]<<8); };
	const int w=word(2),h=word(4),plane=word(0);
	if (w<=0 || w>640 || h<=0 || h>400 || plane!=w*h/8 || file.size-16<plane*(file.data[11]?5:4)) return {};
	C2DImage* image=nullptr;
	if (!CCommonFunctionGraphic::LoadCD2CDGFromDat(&image,&CGame::s_pCurGame->m_th5Dat1,name,0,palette.data())) return {};
	return Image(image,[](C2DImage* img) { img->Destroy(); });
}

std::array<CEnding::Image,4> CEnding::LoadPlanes(char* name)
{
 std::array<Image,4> result{};
 const auto file=ReadMember(name);
 if (!file.data||file.size<16||file.data[11]>1) return result;
 const auto word=[&file](int i){return file.data[i]+(file.data[i+1]<<8);};
 const int plane=word(0),w=word(2),h=word(4);
 const int alpha=file.data[11]?plane:0;
 if(w<=0||w>640||h<=0||h>400||plane!=w*h/8||file.size-16<alpha+plane*4)return result;
 for(int p=0;p<4;++p){
  auto* image=C2DImage::Create2DImage(w,h);if(!image)continue;
  auto* pixels=image->GetDataPointer();
  const auto* bits=file.data+16+alpha+p*plane;
  for(int i=0;i<w*h;++i){
   pixels[4*i]=pixels[4*i+1]=pixels[4*i+2]=255;
   pixels[4*i+3]=(bits[i/8]&(0x80>>(i&7)))?255:0;
  }
  if(image->UploadToTexture())result[p]=Image(image,[](C2DImage* img){img->Destroy();});
  else image->Destroy();
 }
 return result;
}

void CEnding::PlayMusic(char* stem)
{
	CPMDPlayer::Pause();
	CPMDPlayer::UnloadPMDData();
	m_musicLoaded=*stem && CGame::GVar().m_bgmMode!=0 &&
		CCommonFunctionMusicSE::LoadMusicToPMDFromDat(&CGame::s_pCurGame->m_th5Dat1,stem);
	if (m_musicLoaded) {
		CPMDPlayer::SetVolume(100);
		CPMDPlayer::FillSoftwareBuffer(10000);
		CPMDPlayer::Play();
	}
}

int CEnding::Finish()
{
	// STAFF continues through UDE/CONG; MAINE stops it only at name entry.
	m_musicLoaded=false;
	m_scene=Scene::Done;
	return 1;
}

void CEnding::ClearText(bool restoreBoxBg)
{
	if (restoreBoxBg) ++m_pageIndex;
	m_text.clear(); m_visibleText=m_revealText=0;
	m_x=BoxLeft; m_y=BoxTop;
	// ReC98 cutscene.cpp:619,796-802: clearing the textbox copies box_bg back
	// even if \@ cleared the main background, restoring the retained snapshot.
	if (restoreBoxBg && !m_background && m_boxBgSnapshot)
		m_drawBoxBgSnapshot=true;
}

bool CEnding::ShowText(int wait,bool key,bool clear,bool fade)
{
	// ReC98 cutscene.cpp:486-501,594-623,652-703,777-794,1014-1040:
	// Snapshot fast_forward at command entry. If already fast-forwarding, complete
	// reveal/clear immediately and continue interpreting without yielding a frame.
	if (m_fast) {
		if (fade) {
			m_displayPage=0;
			m_revealText=m_text.size();
			m_visibleText=m_revealText;
			m_textFade=0;
			m_textFadeFast=false;
		}
		if (clear) ClearText(true);
		m_wait=0; m_waitMeasure=-1; m_waitKey=false; m_waitReleased=false;
		m_waitFast=false; m_clearAfterWait=false;
		return false;
	}
	m_wait=wait;
	m_waitKey=key; m_waitReleased=false;
	m_waitFast=false;
	m_clearAfterWait=clear;
	if (fade) {
		m_displayPage=0;
		m_revealText=m_text.size();
		m_textFadeFast=false;
		// ReC98 cutscene.cpp:486-494,657-658: box_1_to_0_animate always runs 4
		// mask passes (waiting text_interval each) when not fast-forwarding,
		// even if no new text was written since the last reveal.
		m_textFade=4*m_textInterval;
		if (!m_textFade) m_visibleText=m_revealText;
	}
	return true;
}

void CEnding::PutGlyph(int a,int b,bool gaiji)
{
	m_text.push_back({m_x,m_y,static_cast<unsigned char>(a),static_cast<unsigned char>(b),
	                  static_cast<unsigned char>(m_color),static_cast<unsigned char>(m_weight),gaiji});
	m_x+=16;
	if (m_x>=BoxRight) {
		m_x=BoxLeft+64;
		m_y+=16;
		if (m_y>=BoxBottom) ShowText(0,true,true);
	}
}

void CEnding::StartFade(int from,int to,int interval)
{
	// ReC98 master.lib palette_{black,white}_{in,out}.asm:
	// Wait 1 alignment VSync before committing `from`, then step ±6 every `interval` VSyncs.
	m_fadeActive=true;
	m_fadeAligned=false;
	m_fadeStart=from;
	m_fadeTarget=to;
	m_fadeInterval=(std::max)(0,interval);
	m_fadeClock=0;
}

void CEnding::PictureOp()
{
	const int sub=Peek();
	if (sub==',') {
		Take();
		char name[64]; ReadFilename(name);
		m_picturePalette=m_palette;
		m_loadedImage.reset();
		PruneUnusedImages();
		m_loadedImage=LoadPI(name,m_picturePalette); // The script supplies the exact END*.PI name.
	} else if (sub=='=' || sub=='@') {
		Take();
		if (sub=='=') { m_palette=m_picturePalette; ApplyPalette(); }
		m_background=m_loadedImage;
		m_boxBgSnapshot=m_loadedImage;
		m_drawBoxBgSnapshot=false;
		m_picture={}; m_previousPicture={};
		PruneUnusedImages();
		ClearText(false);
	} else if (sub=='p') {
		Take(); m_palette=m_picturePalette; ApplyPalette();
	} else if (sub=='-') {
		Take(); m_loadedImage.reset();
		PruneUnusedImages();
	}
}

int CEnding::StepScript()
{
	// Each iteration consumes input, even for unknown commands. Length and
	// opcode checks are independent of how the archive member is terminated.
	for (int budget=0;budget<512;++budget) {
		const int c=Take();
		if (c<0 || c==0x1a || c==0) return StartStaff();
		if (Separator(c)) continue;
		if (c!='\\') {
			// The native interpreter consumes pairs, including paired ASCII.
			const int b=Take();
			if (b<0 || b==0x1a) return StartStaff();
			PutGlyph(c,b,false);
			if (m_clearAfterWait) return 0;
			continue;
		}
		const int op=Lower(Take());
		const int sub=op=='w'?Lower(Peek()):Peek();
		switch (op) {
		case '$': case -1: return StartStaff();
		case '@':
			// ReC98 cutscene.cpp:619: \@ clears both pages but retains box_bg snapshot.
			m_background.reset(); m_drawBoxBgSnapshot=false;
			m_picture={}; m_previousPicture={};
			PruneUnusedImages();
			ClearText(false);
			break;
		case 'n':
			m_x=BoxLeft; m_y+=16;
			if (m_y<BoxBottom) break;
			[[fallthrough]];
		case 's':
			if (sub=='-') { Take(); if (ShowText(0,false,true)) return 0; }
			else if (ShowText(ReadNumber(),true,true)) return 0;
			break;
		case 'k':
			if (ShowText(ReadNumber(),true,false,false)) return 0;
			break;
		case 'c': m_color=std::clamp(ReadNumber(15),0,15); break;
		case 'b': m_weight=std::clamp(ReadNumber(2),0,3); break;
		case 'v':
			if (sub=='p') { Take(); m_displayPage=(ReadNumber(0)!=0)?1:0; }
			else m_textInterval=ReadNumber(1);
			break;
		case 't': {
			// ReC98 cutscene.cpp:716-722: wait 1 VSync before applying palette_settone
			// when not fast-forwarding, then continue immediately to the next command.
			const int tone=std::clamp(ReadNumber(100),0,200);
			if (m_fast) {
				m_tone=m_fadeTarget=tone;
				break;
			}
			m_pendingTone=tone;
			return 0;
		}
		case 'f': case 'w':
			if (sub=='i' || sub=='o') {
				Take();
				const int end=op=='f'?0:200;
				StartFade(sub=='i'?end:100,sub=='i'?100:end,ReadNumber(1));
				return 0;
			}
			if (op=='f') {
				if (sub=='m') {
					Take(); const int speed=ReadNumber(1);
					// ReC98 cutscene.cpp:734-737: KAJA_SONG_FADE is invoked via
					// (KAJA_SONG_FADE << 8) + p1 without masking p1; only 1..255 fades.
					if (speed>=1 && speed<=255) {
						CPMDPlayer::FadeOut(speed);
					}
				}
				break;
			}
			if (sub=='m') {
				Take(); if (Peek()=='k') Take();
				const int measure=ReadNumber(64);
				const int fallback=ReadNumberComma(64);
				m_waitMeasure=measure;
				if (ShowText(fallback,false,false,true)) return 0;
			} else {
				if (sub=='k') Take();
				if (ShowText(ReadNumber(64),false,false,true)) return 0;
			}
			break;
		case 'g':
			if (sub=='a') { Take(); PutGlyph(ReadNumber(),0,true); if (m_clearAfterWait) return 0; }
			else {
				m_shakeFast=m_fast;
				const int count=ReadNumber(8);
				if (m_shakeFast) break;
				m_shake=1+count;
				return 0;
			}
			break;
		case 'e': {
			const int se=ReadNumber(64);
			if (se>0 && se<16) CGame::s_pCurGame->m_soundEffect.PlaySound(se);
			break;
		}
		case 'p': PictureOp(); break;
		case '=': {
			const bool dissolve=sub=='=';
			if (dissolve) Take();
			const int rawQ=ReadNumber(4);
			// ReC98 cutscene.cpp:849,894-907,910-934:
			// Immediate \= with default/q>=4 fills 320x200 with palette index 0;
			// Dissolve \== maps default/q>=4 (everything except 1..3) to quadrant 0.
			const int q=dissolve ? ((rawQ>=1 && rawQ<=3)?rawQ:0) : std::clamp(rawQ,0,4);
			m_displayPage=0;
			m_previousPicture=m_picture;
			m_picture={m_loadedImage,q};
			// ReC98 cutscene.cpp:913-918,1017: fast_forward is sampled before \==
			// and is not re-sampled during the 4-mask dissolve loop.
			m_pictureFadeFast=m_fast;
			const int maskDelay=dissolve?ReadNumberComma(1):0;
			m_pictureFade=m_pictureFadeTotal=(dissolve && !m_pictureFadeFast)?4*maskDelay:0;
			if (m_pictureFade) return 0;
			m_previousPicture={};
			break;
		}
		case 'm':
			if (sub==',') { Take(); char stem[64]; ReadFilename(stem); PlayMusic(stem); } // END1 / END2
			else if (sub=='$') { Take(); CPMDPlayer::Pause(); }
			else if (sub=='*') { Take(); if (m_musicLoaded) CPMDPlayer::Play(); }
			break;
		}
	}
	return 0;
}

void CEnding::LoadStaffCard(int card)
{
	if (card<0 || card>=9 || m_staffCards[card]) return;
	char name[16];
	std::snprintf(name,sizeof(name),"SFF%d.CDG",Cards[card].file);
	m_staffCards[card]=LoadCard(name,m_staffPalettes[Cards[card].page]);
	std::snprintf(name,sizeof(name),"SFF%dB.CDG",Cards[card].file);
	m_staffPlanes[card]=LoadPlanes(name);
}

int CEnding::StartStaff()
{
	// ReC98 th04_maine.asm:710-756: load only SFF1.PI before starting STAFF music
	// and black-in; load SFF*.CDG cards lazily after black-in / between cues, and
	// load SFF2.PI at measure 19 after black-out completes.
	m_script=m_scriptEnd=nullptr;
	ClearText();
	m_loadedImage.reset(); m_background.reset(); m_boxBgSnapshot.reset();
	m_picture={}; m_previousPicture={};
	m_staffBackgrounds={}; m_staffCards={}; m_staffPlanes={};
	PruneUnusedImages();
	char first[]="SFF1.PI";
	m_staffPalettes[0]=m_staffPalettes[1]=m_palette;
	m_staffBackgrounds[0]=LoadPI(first,m_staffPalettes[0]);
	if (!m_staffBackgrounds[0]) return Finish();
	m_palette=m_staffPalettes[0]; ApplyPalette();
	char staff[]="STAFF";
	PlayMusic(staff);
	m_staffAge=-205; // palette_black_in(12): 1 alignment VSync + 17*12 = 205 frames.
	m_staffCue=m_staffWait=m_staffPage=0;
	m_staffVisible=0;
	m_scene=Scene::Staff;
	return 0;
}

// A failed song load or unavailable device has no advancing measure.
// Use the script's no-BGM delay in that case (th03/snd/delaymea.cpp).
int CEnding::CurrentMeasure() const
{
	return (m_musicLoaded && CGame::GVar().m_bgmMode!=0) ? CPMDPlayer::Measure() : -1;
}

int CEnding::StepStaff()
{
	if (m_staffAge<0) {
		if (++m_staffAge<0) return 0;
		// After palette_black_in(12) completes, load first card (th04_maine.asm:722-723).
		LoadStaffCard(Cues[0].in);
	}
	for (;;) {
		const auto& cue=Cues[m_staffCue];
		const int out=cue.out?DissolveFrames:0;
		const int in=cue.in>=0?DissolveFrames:0;
		const bool last=cue.measure==48;
		const int transition=cue.pageChange?2*FadeFrames:last?FadeFrames:0;
		if (m_staffAge==0) {
			if (cue.in>=0) LoadStaffCard(cue.in);
			// A host without a music clock uses the original BGM-off cue timing.
			const int measure=CurrentMeasure();
			if (measure<0 ? ++m_staffWait<cue.fallback : measure<cue.measure) return 0;
		}
		++m_staffAge;
		if (cue.pageChange && m_staffAge==out+FadeFrames) {
			// ReC98 th04_maine.asm:747-756: cdg_free_all(), then load SFF2.PI before black-in.
			for (int i=0;i<3;++i) { m_staffCards[i].reset(); m_staffPlanes[i]={}; }
			m_staffBackgrounds[0].reset();
			PruneUnusedImages();
			char second[]="SFF2.PI";
			m_staffPalettes[1]=m_palette;
			m_staffBackgrounds[1]=LoadPI(second,m_staffPalettes[1]);
			m_staffPage=1; m_palette=m_staffPalettes[1]; ApplyPalette();
		}
		if (m_staffAge<=out+in+transition) return 0;
		// ReC98 th04_maine.asm:598-603,666-671: single/dual exit loops update
		// _radial_angle 64 times (+/-512 = 0 mod 256); entry updates 63 times (+504).
		if (cue.out) m_staffAngle+=(cue.out&(cue.out-1))?-512:512;
		if (cue.in>=0) m_staffAngle+=504;
		m_staffAngle&=255;
		m_staffVisible&=~cue.out;
		if (cue.in>=0) m_staffVisible|=Bit(cue.in);
		if (last) return Finish();
		++m_staffCue;
		m_staffWait=m_staffAge=0;
		if (Cues[m_staffCue].in>=0) LoadStaffCard(Cues[m_staffCue].in);
	}
}

int CEnding::Step()
{
	if (m_scene==Scene::Done) return 1;
	const auto keys=CCommonFunctionInput::GetAllKeyState();
	// ReC98 cutscene.cpp:158,600,785 & input_s.asm:142-146:
	// Shift and Ctrl are outside key_det and cannot confirm or block release.
	const unsigned short waitKeys=keys&static_cast<unsigned short>(~0xc0);
	const bool confirm=(waitKeys&~m_lastWaitKey)!=0;
	// INPUT_CANCEL fast-forwards the script; it does not skip the staffroll.
	m_fast=CCommonFunctionInput::ESCKey(keys);
	m_lastKey=keys;
	m_lastWaitKey=waitKeys;
	if (m_scene==Scene::Staff) return StepStaff();
	if (m_pendingTone>=0) {
		m_tone=m_fadeTarget=m_pendingTone;
		m_pendingTone=-1;
	}
	if (m_fadeActive) {
		// script_op_fade() does not consult fast_forward in GAME=4.
		if (!m_fadeAligned) {
			m_fadeAligned=true;
			m_tone=m_fadeStart;
			if (m_fadeInterval==0) {
				m_tone=m_fadeTarget;
				m_fadeActive=false;
			} else {
				return 0;
			}
		} else {
			if (++m_fadeClock<m_fadeInterval) return 0;
			m_fadeClock=0;
			m_tone+=std::clamp(m_fadeTarget-m_tone,-6,6);
			if (m_tone!=m_fadeTarget) return 0;
			m_fadeActive=false;
		}
	}
	if (m_shake>0) { if (!m_shakeFast) { --m_shake; return 0; } m_shake=0; m_shakeFast=false; }
	if (m_pictureFade>0) {
		// ReC98 cutscene.cpp:913-942,1017: once \== starts, new Esc presses do not
		// cancel remaining mask steps; finish the 4th mask then continue immediately.
		if (!m_pictureFadeFast && --m_pictureFade>0) return 0;
		m_previousPicture={}; m_pictureFade=0; m_pictureFadeFast=false;
	}
	if (m_textFade>0) {
		if (!m_textFadeFast && --m_textFade>0) return 0;
		m_textFade=0; m_textFadeFast=false; m_visibleText=m_revealText;
	}
	if (!m_waitFast && m_waitMeasure>=0) {
		const int measure=CurrentMeasure();
		if (measure>=0) {
			if (measure<m_waitMeasure) return 0;
			m_wait=0;
		}
	}
	// ReC98 th04/hardware/input_w.cpp:6-34: key-release sampling waits 1 VSync before
	// the timed key/timeout loop begins decrementing m_wait.
	if (!m_waitFast) {
		if (m_waitKey && !m_waitReleased) {
			if (!waitKeys) m_waitReleased=true;
			return 0;
		}
		if (!(m_waitKey && m_waitReleased && confirm)) {
			if (m_wait>0) {
				if (--m_wait>0) return 0;
			} else if (m_waitKey) return 0;
		}
	}
	m_wait=0; m_waitMeasure=-1; m_waitKey=false; m_waitFast=false;
	if (m_clearAfterWait) { ClearText(true); m_clearAfterWait=false; }
	return StepScript();
}

void CEnding::DrawBoxBgSnapshot(int dy) const
{
	if (!m_drawBoxBgSnapshot || !m_boxBgSnapshot) return;
	const auto& image=m_boxBgSnapshot;
	const int sx=BoxLeft, sy=BoxTop, sw=BoxRight-BoxLeft, sh=BoxBottom-BoxTop;
	if (sx+sw>image->m_width || sy+sh>image->m_height) return;
	const float tw=float(Pow2(image->m_width)), th=float(Pow2(image->m_height));
	const float u0=sx/tw, u1=(sx+sw)/tw;
	const float v1=(image->m_height-sy)/th, v0=v1-sh/th;
	const auto* game=CGame::s_pCurGame;
	const float y1=float(game->m_gameWindow.m_height-sy-dy), y0=y1-sh;
	glMatrixMode(GL_PROJECTION); glPushMatrix(); glLoadIdentity();
	gluOrtho2D(0,game->m_windowWidth,0,game->m_windowHeight);
	glMatrixMode(GL_MODELVIEW); glPushMatrix(); glLoadIdentity();
	glEnable(GL_TEXTURE_2D); glBindTexture(GL_TEXTURE_2D,image->GetTexID());
	glTexEnvf(GL_TEXTURE_ENV,GL_TEXTURE_ENV_MODE,GL_REPLACE);
	glDisable(GL_BLEND); glDisable(GL_DEPTH_TEST);
	glBegin(GL_QUADS);
	glTexCoord2f(u0,v0); glVertex2f(float(sx),y0);
	glTexCoord2f(u1,v0); glVertex2f(float(sx+sw),y0);
	glTexCoord2f(u1,v1); glVertex2f(float(sx+sw),y1);
	glTexCoord2f(u0,v1); glVertex2f(float(sx),y1);
	glEnd();
	glPopMatrix(); glMatrixMode(GL_PROJECTION); glPopMatrix();
}

void CEnding::DrawPicture(const Picture& picture,int dy,float alpha) const
{
	if (picture.quarter<0 || alpha<=0) return;
	if (picture.quarter>=4) {
		// ReC98 cutscene.cpp:899-906: \= with default/q>=4 fills with palette[0].
		CCommonFunctionGraphic::DrawRectangle(PicX,PicY+dy,PicX+PicW-1,PicY+PicH+dy-1,
			m_palette[0]/255.f,m_palette[1]/255.f,m_palette[2]/255.f,alpha);
		return;
	}
	const auto& image=picture.image;
	if (!image) return;
	const int sx=(picture.quarter&1)*PicW, sy=(picture.quarter/2)*PicH;
	if (sx+PicW>image->m_width || sy+PicH>image->m_height) return;
	const float tw=float(Pow2(image->m_width)),th=float(Pow2(image->m_height));
	const float u0=sx/tw,u1=(sx+PicW)/tw;
	const float v1=(image->m_height-sy)/th,v0=v1-PicH/th;
	const auto* game=CGame::s_pCurGame;
	const float y1=float(game->m_gameWindow.m_height-PicY-dy),y0=y1-PicH;
	glMatrixMode(GL_PROJECTION); glPushMatrix(); glLoadIdentity();
	gluOrtho2D(0,game->m_windowWidth,0,game->m_windowHeight);
	glMatrixMode(GL_MODELVIEW); glPushMatrix(); glLoadIdentity();
	glEnable(GL_TEXTURE_2D); glBindTexture(GL_TEXTURE_2D,image->GetTexID());
	glTexEnvf(GL_TEXTURE_ENV,GL_TEXTURE_ENV_MODE,GL_MODULATE);
	glEnable(GL_BLEND); glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);
	glDisable(GL_DEPTH_TEST); glColor4f(1,1,1,alpha);
	glBegin(GL_QUADS);
	glTexCoord2f(u0,v0); glVertex2f(PicX,y0);
	glTexCoord2f(u1,v0); glVertex2f(PicX+PicW,y0);
	glTexCoord2f(u1,v1); glVertex2f(PicX+PicW,y1);
	glTexCoord2f(u0,v1); glVertex2f(PicX,y1);
	glEnd();
	glPopMatrix(); glMatrixMode(GL_PROJECTION); glPopMatrix();
}

void CEnding::DrawStaffCard(int card,int distance,int effect,int angle)
{
 const int x=Cards[card].x,y=Cards[card].y+ScreenTop;
 if(!distance){m_staffCards[card]->Draw(float(x),float(y));return;}
 // ReC98 sub_AED0 / sub_B02D / sub_B144: four white GRCG plane
 // silhouettes from SFF?B.CDG, not an opacity dissolve of SFF?.CDG.
 const auto polar=[](int radius,int a){return original::math::X(a,radius);};
 for(int p=0;p<4;++p){
  if(!m_staffPlanes[card][p])continue;
  int dx=0,dy=0;
  if(effect==0){dx=polar(distance/4,angle+p*64);dy=polar(distance/4,angle+p*64-64);}
  else if(effect==1){
   const int radius=(p&1)?distance/2:distance/4;
   const int a[4]={96,64,224,192},b[4]={32,0,160,128};
   dx=polar(radius,a[p]);dy=polar(radius,b[p]);
  }else{
   // ReC98 th04_maine.asm:339-443 (sub_B144): horizontal-only spread (+1/4, +1/2, -1/4, -1/2; dy=0).
   const int radius=(p&1)?distance/2:distance/4;
   dx=polar(radius,(p>=2)?128:0);dy=0;
  }
  const auto* white=m_staffPalettes[Cards[card].page].data()+45;
  // ReC98 th04/formats/cdg_p_pl.asm:36-89: cdg_put_plane preserves full pixel X (no &~7 snap).
  m_staffPlanes[card][p]->DrawColorScaled(float(x+dx),float(y+dy),white[0]/255.f,white[1]/255.f,white[2]/255.f);
 }
}

void CEnding::DrawStaff()
{
	const auto& cue=Cues[m_staffCue];
	const int out=cue.out?DissolveFrames:0;
	float tone=1;
	if (m_staffAge<0) {
		// 1 alignment VSync at m_staffAge==-205, then 17 steps of 12 frames.
		const int elapsed=(std::max)(0,204+m_staffAge);
		tone=(std::min)(1.f,(elapsed/12)*0.06f);
	} else if (m_staffAge>0 && cue.pageChange && m_staffAge>=out) {
		const int t=m_staffAge-out;
		if (t<FadeFrames) {
			const int s=(std::max)(0,t-1)/4;
			tone=std::clamp(1.f-s*0.06f,0.f,1.f);
		} else {
			const int s=(std::max)(0,t-FadeFrames-1)/4;
			tone=std::clamp(s*0.06f,0.f,1.f);
		}
	} else if (m_staffAge>0 && cue.measure==48) {
		const int s=(std::max)(0,m_staffAge-1)/4;
		tone=(std::max)(0.f,1.f-s*0.06f);
	}
	if (const auto& bg=m_staffBackgrounds[m_staffPage]) bg->Draw(0,ScreenTop);
	for (int i=0;i<9;++i) {
		if (!m_staffCards[i] || Cards[i].page!=m_staffPage) continue;
		bool visible=(m_staffVisible&Bit(i))!=0;
		int distance=0,effect=0,angle=m_staffAngle;
		if (m_staffAge>0) {
			if (cue.out&Bit(i)) {
				visible=m_staffAge<=out;
				const int step=(std::min)(62,(m_staffAge-1)/2);
				distance=step+1;
				effect=m_staffCue==7?0:(m_staffCue==6||m_staffCue==9)?2:1;
				angle+=((cue.out&(cue.out-1))?-8:8)*(step+1);
			}
			if (cue.in==i && m_staffAge>out) {
				visible=true;
				const int step=(std::min)(62,(m_staffAge-out-1)/2);
				distance=m_staffAge-out>DissolveFrames?0:62-step;
				effect=(i==0||i==6)?0:i==4||i==7?1:2;
				angle+=(cue.out?((cue.out&(cue.out-1))?-512:512):0)+8*(step+1);
			}
		}
		if (visible) DrawStaffCard(i,distance,effect,angle&255);
	}
	CCommonFunctionGraphic::ScreenFade(100.f*tone);
}

void CEnding::Draw()
{
	glClearColor(0,0,0,1); glClear(GL_COLOR_BUFFER_BIT);
	if (m_scene==Scene::Done) return;
	if (m_scene==Scene::Staff) { DrawStaff(); return; }
	const int dy=ScreenTop;
	if (m_background) m_background->Draw(0,float(dy));
	else DrawBoxBgSnapshot(dy);
	if (m_pictureFade) DrawPicture(m_previousPicture,dy,1);
	if (m_pictureFade) Mask(PicMasks[std::clamp((m_pictureFadeTotal-m_pictureFade)*4/m_pictureFadeTotal,0,3)]);
	DrawPicture(m_picture,dy,1);
	glDisable(GL_POLYGON_STIPPLE);
	const auto count=m_displayPage==1 ? m_text.size() : (m_textFade?m_revealText:m_visibleText);
	const auto* page=locale::Line(m_translation+std::to_string(m_pageIndex));
	if (count && page) {
		if (!m_displayPage && m_textFade)
			Mask(BoxMasks[std::clamp((4*m_textInterval-m_textFade)/(std::max)(1,m_textInterval),0,3)]);
		std::istringstream lines(page);
		std::string line;
		int y=BoxTop;
		for (size_t i=0; std::getline(lines,line); y+=16) {
			while (i+1<count && m_text[i].y<y) ++i;
			const auto& glyph=m_text[i];
			const auto* c=m_palette.data()+glyph.color*3;
			locale::Print(line,BoxLeft,y+dy,c[0]/255.f,c[1]/255.f,c[2]/255.f,glyph.weight);
		}
		glDisable(GL_POLYGON_STIPPLE);
	} else for (std::size_t i=0;i<count;++i) {
		const auto& glyph=m_text[i];
		if (m_displayPage==0 && m_textFade && i>=m_visibleText)
			Mask(BoxMasks[std::clamp((4*m_textInterval-m_textFade)/(std::max)(1,m_textInterval),0,3)]);
		const auto* c=m_palette.data()+glyph.color*3;
		if (glyph.gaiji) CTh5ExtFont::DrawExtChar(glyph.a,glyph.x,glyph.y+dy,c[0]/255.f,c[1]/255.f,c[2]/255.f);
		else {
			char text[]={static_cast<char>(glyph.a),static_cast<char>(glyph.b),0};
			locale::Original(text,glyph.x,glyph.y+dy,c[0]/255.f,c[1]/255.f,c[2]/255.f,glyph.weight);
		}
		glDisable(GL_POLYGON_STIPPLE);
	}
	// ReC98 cutscene.cpp:745 & script.hpp:145-157: \g uses hardware graph_scrollup
	// (4 or 396 lines), wrapping scrolled edges around the 400-line graphics page.
	if (m_shake && CGame::s_pCurGame) {
		const int winW=CGame::s_pCurGame->m_windowWidth;
		const int winH=CGame::s_pCurGame->m_windowHeight;
		const int glY=winH-(ScreenTop+400);
		const int shift=(m_shake&1)?4:-4;
		const int off=(shift+400)%400;
		static GLuint s_wrapTex=0;
		if (!s_wrapTex) {
			glGenTextures(1,&s_wrapTex);
			glBindTexture(GL_TEXTURE_2D,s_wrapTex);
			glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,640,400,0,GL_RGBA,GL_UNSIGNED_BYTE,nullptr);
			glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
			glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
			glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
			glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
		}
#if defined(TH04_PORTABLE) || defined(__EMSCRIPTEN__)
		web::graphics::Flush();
#endif
		glPushAttrib(GL_ALL_ATTRIB_BITS);
		glEnable(GL_TEXTURE_2D);
		glBindTexture(GL_TEXTURE_2D,s_wrapTex);
		glCopyTexSubImage2D(GL_TEXTURE_2D,0,0,0,0,glY,640,400);
		glDisable(GL_BLEND); glDisable(GL_DEPTH_TEST); glDisable(GL_POLYGON_STIPPLE);
		glTexEnvf(GL_TEXTURE_ENV,GL_TEXTURE_ENV_MODE,GL_REPLACE);
		glMatrixMode(GL_PROJECTION); glPushMatrix(); glLoadIdentity();
		gluOrtho2D(0,winW,0,winH);
		glMatrixMode(GL_MODELVIEW); glPushMatrix(); glLoadIdentity();
		const float splitV=off/400.0f;
		const float splitY=float(glY+(400-off));
		glBegin(GL_QUADS);
		// Main shifted slice
		glTexCoord2f(0,splitV); glVertex2f(0,float(glY));
		glTexCoord2f(1,splitV); glVertex2f(640,float(glY));
		glTexCoord2f(1,1); glVertex2f(640,splitY);
		glTexCoord2f(0,1); glVertex2f(0,splitY);
		// Wrapped edge slice
		glTexCoord2f(0,0); glVertex2f(0,splitY);
		glTexCoord2f(1,0); glVertex2f(640,splitY);
		glTexCoord2f(1,splitV); glVertex2f(640,float(glY+400));
		glTexCoord2f(0,splitV); glVertex2f(0,float(glY+400));
		glEnd();
		glPopMatrix(); glMatrixMode(GL_PROJECTION); glPopMatrix();
		glMatrixMode(GL_MODELVIEW);
		glPopAttrib();
	}
	CCommonFunctionGraphic::ScreenFade(float(m_tone));
}

}
