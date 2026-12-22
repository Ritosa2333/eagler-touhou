#include "Dialogue.h"
#include "../../../portable/GameText.hpp"
#include "../Stage.h"
#include "../TextOverlay/TextOverlay.h"
#include "../Chara/Chara.h"
#include "../../Game.h"
#include "../../../gameLib/Graphic/Th5ExtFont.h"
#include "../../../gameLib/Graphic/PC98Font.h"
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <stdexcept>

namespace th5w {
namespace {
constexpr int TEXT_X[]={160,48}, BOX_X[]={80,48}, BOX_Y[]={320,192};
constexpr int FACE_X[]={32,288}, FACE_Y[]={240,112};
constexpr unsigned BOX_TILES[][4]={
	{0x8888,0x4444,0x2222,0x1111}, {0xcccc,0x6666,0x3333,0x9999},
	{0xeeee,0x7777,0xbbbb,0xdddd}
};
bool Separator(int c) { return (c>=0 && c<=32) || c==127; }
}

CDialogue::CDialogue(CStage* stage) : m_pStage(stage) { Initialize(); }
CDialogue::~CDialogue() = default;

void CDialogue::Initialize()
{
	m_bRunning=false;
	m_scene=0;
	LoadScript(false);
}

void CDialogue::LoadScript(bool badEnding)
{
	char name[]="_DM00B.TXT";
	if (!badEnding) { name[5]='.'; name[6]='T'; name[7]='X'; name[8]='T'; name[9]=0; }
	name[3]='0'+(CGame::GVar().m_playChara==1);
	name[4]='0'+std::clamp(CGame::GVar().m_playStage,0,6);
	m_scriptKey="D"+std::string(name+3,badEnding?3:2)+"-";
	m_boxIndex=0;
	auto& pack=CGame::s_pCurGame->m_th5Dat2;
	const int index=pack.GetChildFileIndex(name);
	m_pScript=m_scriptBegin=m_scriptEnd=nullptr;
	if (index<0) return;
	const int length=pack.GetChildFileLength(index);
	if (length<=0) return;
	if (auto* data=pack.GetChildFileContentPointer(index)) {
		m_pScript=m_scriptBegin=data;
		m_scriptEnd=data+length;
	}
}

void CDialogue::SetDialogueScript(unsigned char* script)
{
	// Keep the legacy entry point, but never parse an unbounded binary TX2
	// slice. A caller may seek only inside the current TH04 text member.
	const auto address=reinterpret_cast<std::uintptr_t>(script);
	if (script && address>=reinterpret_cast<std::uintptr_t>(m_scriptBegin) &&
		address<reinterpret_cast<std::uintptr_t>(m_scriptEnd)) m_pScript=script;
}

int CDialogue::Peek() const { return m_pScript && m_pScript<m_scriptEnd ? *m_pScript : -1; }
int CDialogue::Take() { const int c=Peek(); if (c>=0) ++m_pScript; return c; }

int CDialogue::Number(int fallback)
{
	int n=0,count=0;
	while (count<3 && Peek()>='0' && Peek()<='9') { n=n*10+Take()-'0'; ++count; }
	return count?n:fallback;
}

int CDialogue::NextNumber()
{
	if (Peek()!=',') return 0;
	Take();
	return Number();
}

void CDialogue::Filename(char (&name)[13])
{
	int i=0;
	while (i<12 && Peek()>=0 && !Separator(Peek())) name[i++]=static_cast<char>(Take());
	if (i<12 && Separator(Peek())) Take();
	name[i]=0;
}

void CDialogue::PutGlyph(unsigned char first,unsigned char second,bool gaiji)
{
	// ReC98 th04/main/dialog/dialog.cpp:221-226: write directly to TRAM at
	// current cursor without clipping at 240px / 3 lines; script handles \n.
	m_words[m_activeChara].push_back({m_x,m_y,first,second,gaiji});
	m_x+=16;
}

void CDialogue::FinishScene()
{
	m_inBox=false;
	m_layerOps.clear();
	if (m_pStage->m_pTextOverlay) m_pStage->m_pTextOverlay->ClearDemoPlay();
	m_pStage->m_pStageRes->ReleaseDialoguePatterns();
	if (CGame::GVar().m_playStage==6 && m_scene<2) m_pStage->m_pStageRes->LoadBossFaces(m_scene+1);
	++m_scene;
	m_pStage->m_pStageRes->ReloadBombBackdrop(CGame::GVar().m_playChara==1);
	// Native schedules two future tile redraws; it does not run two stage
	// bodies here. Only dialog_post's frame_delay(1) blocks the return.
	m_refreshFrames=1;
}

// The localized archive may contain fewer glyphs than the catalog's
// Japanese text. Measure only this box, without moving the VM cursor.
// Unknown control sequences fall back to the catalog's reveal timing.
int CDialogue::BoxGlyphCount(const unsigned char* p, const unsigned char* end)
{
	int count = 0;
	while (p < end) {
		const int c = *p++;
		if (c == 0x1a) break;
		if (Separator(c)) continue;
		if (c != '\\') {
			if (p == end) return 0;
			++p; // The second byte can itself be a backslash.
			++count;
			continue;
		}
		if (p == end) return 0;
		int op = *p++;
		if (op >= 'A' && op <= 'Z') op += 'a' - 'A';
		if (op == '$' || op == '#') break;
		if (op == 'n') continue;
		if (op == 'g' && p < end && *p == 'a') {
			++p;
			++count;
		} else if (op != '=' && op != 'k' && op != 'g') {
			return 0;
		}
		for (int n = 0; n < 3 && p < end && *p >= '0' && *p <= '9'; ++n) ++p;
	}
	return count;
}

int CDialogue::StepScript(bool fast)
{
	auto& resources=*m_pStage->m_pStageRes;
	for (int budget=0;budget<512;budget++) {
		const int c=Take();
		if (c<0 || c==0x1a) { FinishScene(); return 0; }
		if (Separator(c)) continue;
		if (c!='\\') {
			if (m_inBox) {
				const int second=Take();
				if (second<0) { FinishScene(); return 0; }
				PutGlyph(static_cast<unsigned char>(c),static_cast<unsigned char>(second),false);
				if (!fast) { m_charDelay=1; return 0; }
			} else if (c=='0' || c=='1') {
				m_activeChara=c-'0';
				m_inBox=true;
				m_words[m_activeChara].clear();
				m_boxGlyphs = locale::Japanese() ? 0 : BoxGlyphCount(m_pScript, m_scriptEnd);
				m_boxKey[m_activeChara]=m_scriptKey+std::to_string(m_boxIndex++);
				m_x=TEXT_X[m_activeChara];
				m_y=BOX_Y[m_activeChara];
			}
			continue;
		}
		int op=Take();
		if (op>='A' && op<='Z') op+='a'-'A';
		switch (op) {
		case 'n': m_x=TEXT_X[m_activeChara]; m_y+=16; break;
		case 'g':
			if (Peek()=='a') { Take(); PutGlyph(static_cast<unsigned char>(Number()),0,true); }
			else { m_shakeFrames=1+Number(8); return 0; }
			break;
		case '=': {
			const int cel=Number(1);
			const int slot=cel==255 ? -1 : cel+(m_activeChara?8:2);
			m_face[m_activeChara]=slot;
			// ReC98 dialog.cpp:79-95: \= first restores this side's 128x128 portrait
			// rect from the back page (clearing earlier portrait and overlapping \b
			// stamps inside that rect), then puts the new portrait in Z-order.
			m_layerOps.erase(std::remove_if(m_layerOps.begin(),m_layerOps.end(),
				[&](const LayerOp& op){ return op.kind==LayerOp::Face && op.side==m_activeChara; }),
				m_layerOps.end());
			for (auto& op:m_layerOps)
				if (op.kind==LayerOp::Blit) op.erasedFaces |= 1u << m_activeChara;
			if (slot>=0) {
				if (auto* face=resources.m_spriteArray.LoadedImage(slot))
					m_layerOps.push_back({LayerOp::Face,m_activeChara,FACE_X[m_activeChara],FACE_Y[m_activeChara],face});
			}
			return 0;
		}
		case 'b': {
			const int x=Number();
			const int y=NextNumber();
			const int pat=NextNumber();
			if (auto* image=resources.m_patternArray.LoadedImage(pat))
				m_layerOps.push_back({LayerOp::Blit,-1,x,y,image});
			return 0;
		}
		case 'l':
			if (Peek()==',') { Take(); char name[13]; Filename(name); resources.AppendStagePatterns(name); }
			break;
		case 'c': resources.ClearStagePatterns(); break;
		case 'd':
			// ReC98 dialog.cpp:135-142: \d frees CDG slots without hiding portraits
			// already drawn onto the graphics page.
			resources.ClearStageSprites();
			break;
		case 'm':
			if (Peek()=='$') { Take(); CPMDPlayer::Pause(); }
			else if (Peek()=='*') { Take(); CPMDPlayer::Play(); }
			else if (Peek()==',') {
				Take();
				char stem[13]; Filename(stem); resources.PlayMusic(stem);
			}
			break;
		case 't': m_pStage->m_curScrFade=std::clamp(Number(100),0,200); return 0;
		case 'w': case 'f': {
			if (Peek()!='i' && Peek()!='o') break;
			const bool fadeIn=Take()=='i';
			// _DM05/_DM15: the fade after ST05.BB2 commits its palette.
			// Later pattern loads change Palettes, but not the displayed DAC
			// until yuuka6_bg_render submits the next pulse (MAIN:9059-9085).
			if (CGame::GVar().m_playStage==5 && m_scene==0) {
				std::memcpy(resources.m_dialoguePalette,resources.m_palette,sizeof(resources.m_palette));
				resources.m_holdDialoguePalette=true;
			}
			const int endpoint=op=='w'?200:0;
			m_pStage->m_curScrFade=fadeIn?endpoint:100;
			m_fadeTarget=fadeIn?100:endpoint;
			// ReC98 palette_white_in.asm:52-69: wait 1 VSync first, then step every
			// speed VSyncs (speed==0 finishes immediately after initial VSync alignment).
			m_fadeInterval=std::max(0,Number(1));
			m_fadeClock=0;
			m_fadeAligned=false;
			return 0;
		}
		case 'e': {
			const int se=Number();
			if (se>=0 && se<16) CGame::s_pCurGame->m_soundEffect.PlaySound(se);
			break;
		}
		case 'k':
			m_charDelay=Number();
			if (m_charDelay==9999) m_charDelay=0;
			m_waitReleased=false;
			m_waiting=true;
			return 0;
		case '$':
			m_waitReleased=false;
			m_waiting=true;
			m_exitAfterWait=!m_inBox;
			m_inBox=false;
			return 0;
		case '#':
			if (!m_inBox) { FinishScene(); return 0; }
			m_inBox=false;
			break;
		}
	}
	return 0;
}

int CDialogue::Step()
{
	return StepWithInput(m_pStage->m_curGameKeyState);
}

int CDialogue::StepWithInput(unsigned short input)
{
	if (!m_bRunning) return 1;
	if (m_refreshFrames) {
		if (--m_refreshFrames) return 0;
		m_bRunning=false;
		return 1;
	}
	const bool fast=CCommonFunctionInput::LCtrlKey(input);
	// GAME=4 dialog_delay/input_wait_for_change test all of key_det,
	// not only SHOT. Shift is separate; Ctrl remains the port's skip shortcut.
	unsigned held=(input & 0x7f3f)!=0;
	for (int i=1;i<m_pStage->PlayerCount();++i)
		if (CCommonFunctionInput::ZKey(CStage::localInput[i])) held|=1u<<i;
	const bool confirm=held!=0;
	const bool pressed=(held & ~m_confirmHeld)!=0;
	const bool advance=pressed || fast;
	m_confirmHeld=held;
	if (m_dialogBGFadeTimer<36) { ++m_dialogBGFadeTimer; return 0; }
	if (m_fadeTarget>=0) {
		if (!m_fadeAligned) {
			m_fadeAligned=true;
			if (m_fadeInterval==0) {
				m_pStage->m_curScrFade=m_fadeTarget;
				m_fadeTarget=-1;
				return 0;
			}
		}
		if (++m_fadeClock>=m_fadeInterval) {
			m_fadeClock=0;
			m_pStage->m_curScrFade+=std::clamp(m_fadeTarget-m_pStage->m_curScrFade,-6,6);
		}
		if (m_pStage->m_curScrFade==m_fadeTarget) m_fadeTarget=-1;
		return 0;
	}
	if (m_shakeFrames && --m_shakeFrames && !fast) return 0;
	if (m_waiting) {
		// Native waits first require release (at least one frame), then
		// accept any newly pressed sensed input. Do not age \k's timeout
		// while the preceding typewriter fast-forward key is still held.
		if (!m_waitReleased && !fast && !(m_pStage->PlayerCount()>1 && pressed)) {
			m_waitReleased=!confirm;
			return 0;
		}
		const bool timeout=m_charDelay && --m_charDelay==0;
		if (!advance && !timeout) return 0;
		m_waiting=false;
		m_charDelay=0;
		if (m_exitAfterWait) { FinishScene(); return 0; }
	} else if (m_charDelay) {
		--m_charDelay;
		if (!confirm && !fast) return 0;
	}
	return StepScript(confirm || fast);
}

void CDialogue::Draw()
{
	DrawGraphics();
	DrawText();
}

int CDialogue::ShakeOffsetY() const
{
	if (!m_bRunning || m_refreshFrames || !m_shakeFrames) return 0;
	return (m_shakeFrames&1) ? 4 : -4;
}

void CDialogue::DrawBoxBackground(int cel) const
{
	const int dx=m_pStage->m_playAreaUpperLeftX-32;
	const int dy=m_pStage->m_playAreaUpperLeftY-16;
	const auto* blue=m_pStage->m_pStageRes->m_palette+3;
	const auto* tile=BOX_TILES[std::clamp(cel,0,2)];
	for (int side=0;side<2;side++) {
		const int x=BOX_X[side]+dx,y=BOX_Y[side]+dy;
		for (int row=0;row<48;row++) {
			const unsigned mask=tile[row&3];
			for (int bit=0;bit<320;) {
				const int start=bit++;
				if (!(mask&(0x8000u>>(start&15)))) continue;
				while (bit<320 && (mask&(0x8000u>>(bit&15)))) ++bit;
				CCommonFunctionGraphic::DrawRectangle(float(x+start),float(y+row),float(x+bit-1),float(y+row),
					blue[0]/255.f,blue[1]/255.f,blue[2]/255.f);
			}
		}
	}
}

void CDialogue::DrawGraphics()
{
	if (!m_bRunning || m_refreshFrames) return;
	const int dx=m_pStage->m_playAreaUpperLeftX-32;
	const int dy=m_pStage->m_playAreaUpperLeftY-16;
	DrawBoxBackground(m_dialogBGFadeTimer/12);
	// Draw faces and \b blits in exact script order; skip earlier \b blits
	// whose bounding box lies inside a later \= portrait rect restore.
	for (const auto& op:m_layerOps) {
		if (!op.image) continue;
		const int x=op.x+dx, y=op.y+dy;
		if (op.kind==LayerOp::Face) {
			m_pStage->m_pStageRes->DrawDialogueFace(op.image,x,y);
			continue;
		}
		if (!op.erasedFaces) {
			op.image->Draw(float(x),float(y));
			continue;
		}
		// Subtract both restored face rectangles from an earlier stamp.
		// Draw disjoint strips so a partial overlap never erases the outside.
		glPushAttrib(GL_ALL_ATTRIB_BITS);
		glEnable(GL_SCISSOR_TEST);
		const auto draw=[&](auto&& self,int side,int l,int t,int r,int b)->void {
			if (l>=r || t>=b) return;
			if (side==2) {
				glScissor(l+dx,CGame::s_pCurGame->m_windowHeight-b-dy,r-l,b-t);
				op.image->Draw(float(x),float(y));
				return;
			}
			const int fx=FACE_X[side],fy=FACE_Y[side];
			if (!(op.erasedFaces&(1u<<side)) || r<=fx || l>=fx+128 || b<=fy || t>=fy+128) {
				self(self,side+1,l,t,r,b);
				return;
			}
			self(self,side+1,l,t,r,fy);
			self(self,side+1,l,fy+128,r,b);
			self(self,side+1,l,std::max(t,fy),fx,std::min(b,fy+128));
			self(self,side+1,fx+128,std::max(t,fy),r,std::min(b,fy+128));
		};
		draw(draw,0,op.x,op.y,op.x+op.image->m_width,op.y+op.image->m_height);
		glPopAttrib();
	}
}

void CDialogue::DrawText()
{
	if (!m_bRunning || m_refreshFrames) return;
	const int dx=m_pStage->m_playAreaUpperLeftX-32;
	const int dy=m_pStage->m_playAreaUpperLeftY-16;
	// TRAM is above every graphics-plane blit and does not shake or fade
	// with the graphics palette. Keep dynamic font rasterization.
	for (int side=0;side<2;++side) {
		const auto& words=m_words[side];
		if (words.empty()) continue;
		int total=0;
		if (auto* translated=locale::Line(m_boxKey[side],&total)) {
			const bool writing = m_inBox && side == m_activeChara;
			const int glyphs = m_boxGlyphs > 0 ? m_boxGlyphs : total;
			const auto line = writing ? locale::Reveal(translated, int(words.size()), glyphs)
			                          : std::string(translated);
			locale::Print(line,TEXT_X[side]+dx,BOX_Y[side]+dy,1,1,1);
			continue;
		}
		for (const auto& glyph:words) {
			const int gx=glyph.x+dx,gy=glyph.y+dy;
			if (glyph.gaiji) CTh5ExtFont::DrawExtChar(glyph.first,gx,gy,1,1,1);
			else {
				char text[]={static_cast<char>(glyph.first),static_cast<char>(glyph.second),0};
				CPC98Font::DrawString(text,2,gx,gy,1,1,1);
			}
		}
	}
}

void CDialogue::FinishTraceReplay()
{
	// The recorder samples completed stage bodies, not the VSyncs inside
	// blocking dialog_animate(). Execute the SAME script/resource commands,
	// using the existing text-skip path, without consuming TraceFrameInput,
	// touching stage keys, ticking actors, or restoring any golden state.
	for (int ticks=0; m_bRunning && ticks<100000; ++ticks) StepWithInput(128);
	if (m_bRunning) throw std::runtime_error("Trace dialogue did not terminate");
}

void CDialogue::Run()
{
	const auto& gv=CGame::GVar();
	// The pre-boss scroll/page gate belongs to Stage's std_update hook, not
	// the VM: defeat and Extra's second boss call dialog_animate directly.
	if (m_bRunning) return;
	if (gv.m_playStage==4 && m_scene==1 && (gv.m_playDifficulty==0 || m_pStage->m_nContinueUsed))
		LoadScript(true);
	while (Separator(Peek())) Take();
	if (Peek()<0 || Peek()==0x1a) return;
	m_bRunning=true;
	m_inBox=m_waiting=m_exitAfterWait=m_confirmHeld=m_waitReleased=m_fadeAligned=false;
	m_dialogBGFadeTimer=m_activeChara=m_charDelay=m_refreshFrames=m_shakeFrames=0;
	m_layerOps.clear();
	m_fadeTarget=-1;
	m_face[0]=m_face[1]=-1;
	m_x=TEXT_X[0]; m_y=BOX_Y[0];
	m_words[0].clear(); m_words[1].clear();
	m_pStage->m_curScrFade=100;
	if (original::TraceReplayActive()) FinishTraceReplay();
}
}
