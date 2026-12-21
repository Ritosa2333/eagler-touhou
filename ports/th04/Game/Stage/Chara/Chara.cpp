#include "Chara.h"
#include <stdio.h>
#include "../../Game.h"
#include "../../Practice/Practice.h"
#include "../Stage.h"
#include "../Boss/Boss.h"
#include "../Background/Background.h"
#include "../EnemyBullet/EnemyBullet.h"
#include "../Item/Item.h"
#include "../FloatingText/FloatingText.h"
#include "../PopupNumber/PopupNumber.h"
#include "../CharaBullet/CharaBullet.h"
#include "../../../gameLib/CommonFunction/CommonFunctionInput.h"
#include <math.h>
#include <algorithm>
#include <cstring>
#include <initializer_list>
#ifndef PI
#define PI 3.1415926535897932384626433832795
#endif

namespace th5w{

CChara::CChara(void)
{
	m_pStage=NULL;
 m_originalLastDirection=0;
	m_deltaX=0;
	m_deltaY=0;
	m_bDraw=true;

 m_missExplodeBaseAngle=0;m_missExplodeRadius=0;
}

CChara::~CChara(void)
{
}

C2DImage* CChara::GetStageSprite(int spriteIdx)
{
	return m_pStage->m_pStageRes->m_spriteArray.GetImagePtr(spriteIdx);
}

C2DImage* CChara::GetStagePattern(int patternIdx)
{
	return m_pStage->m_pStageRes->m_patternArray.GetImagePtr(patternIdx);
}

void CChara::TouchInput(int x,int y,bool active,bool begin,bool unlimited,bool focus)
{
	m_touchActive=active && m_bCharaCanMove && !m_cannotControlTimeLeft && m_pStage->Alive(m_seat);
	m_touchUnlimited=unlimited;
	if (begin || !m_touchActive) m_touchX=m_touchY=0;
	if (!m_touchActive) return;
	const float sensitivity=focus && !unlimited ? .5f : 1.f;
	m_touchX=std::clamp(m_touchX+x*sensitivity,m_moveAreaXLow-m_curX,m_moveAreaXHigh-m_curX);
	m_touchY=std::clamp(m_touchY+y*sensitivity,m_moveAreaYLow-m_curY,m_moveAreaYHigh-m_curY);
}

void CChara::MoveChara(unsigned short keyState)
{
	m_deltaX=m_deltaY=0;

	m_lastX=m_curX;
	m_lastY=m_curY;
	if (m_bCharaCanMove==false)
		return;

	char dirX=0,dirY=0;
	if(original::MotionEnabled()){
  // ReC98 th04/hardware/inputvar.h:9-27, player/move.cpp:19-39, th04_main.asm:7414-7455:
  // Support both cardinal bits (0x000F) and numpad diagonal bits (0x0F00 = UL/UR/DL/DR);
  // reject invalid combos, retry once without previous valid input without updating last.
  const auto decode=[](unsigned short m,char& x,char& y)->bool{
   x=0;y=0;
   switch(m){
   case 0x0000: return true;
   case 0x0004: x=-1; return true;
   case 0x0006: case 0x0400: x=-1; y=1; return true;
   case 0x0002: y=1; return true;
   case 0x000a: case 0x0800: x=1; y=1; return true;
   case 0x0008: x=1; return true;
   case 0x0009: case 0x0200: x=1; y=-1; return true;
   case 0x0001: y=-1; return true;
   case 0x0005: case 0x0100: x=-1; y=-1; return true;
   default: return false;
   }
  };
  unsigned short movement=keyState&0x0f0f;
  bool valid=decode(movement,dirX,dirY);
  if(!valid && movement!=m_originalLastDirection){
   movement&=static_cast<unsigned short>(~m_originalLastDirection);
   valid=decode(movement,dirX,dirY);
   if(!valid){dirX=0;dirY=0;}
  }else{
   m_originalLastDirection=movement;
   if(!valid){dirX=0;dirY=0;}
  }
 }else{
  if (CCommonFunctionInput::UpKey(keyState)) dirY=-1;
  if (CCommonFunctionInput::DownKey(keyState)) dirY=1;
  if (CCommonFunctionInput::LeftKey(keyState)) dirX=-1;
  if (CCommonFunctionInput::RightKey(keyState)) dirX=1;
 }

	float deltaX,deltaY;

	if (dirX*dirY!=0)		//diagonal move
	{
		deltaX=dirX*m_moveSpeedDiagonal;
		deltaY=dirY*m_moveSpeedDiagonal;
	}
	else
	{
		deltaX=dirX*m_moveSpeed;
		deltaY=dirY*m_moveSpeed;
	}
	if (CCommonFunctionInput::LShiftKey(keyState))
	{
		deltaX*=0.5;
		deltaY*=0.5;
	}

#ifdef __EMSCRIPTEN__
 if(!original::DemoActive()){
  float x=0,y=0;
  const bool playback=CGame::GVar().m_bReplayMode;
  const float speed=m_moveSpeed*(CCommonFunctionInput::LShiftKey(keyState)?.5f:1.f);
  if(m_touchActive && !playback){
   // Scale both axes together, including for shallow angles and focused movement.
   const float distance=std::sqrt(m_touchX*m_touchX+m_touchY*m_touchY);
   const float scale=!m_touchUnlimited && distance>speed ? speed/distance : 1.f;
   x=m_touchX*scale;y=m_touchY*scale;
   m_touchX-=x;m_touchY-=y;
   // Replays apply the recorded displacement on top of the keyboard mask.
   x-=deltaX;y-=deltaY;
  }else if(!m_seat&&!playback)web::TouchMotion(x,y,speed);
  if(m_pStage->PlayerCount()==1)CGame::GVar().m_replay.TouchMotion(x,y,playback);
  deltaX+=x;deltaY+=y;
 }
#else
 if(CGame::GVar().m_bReplayMode){float x=0,y=0;CGame::GVar().m_replay.TouchMotion(x,y,true);deltaX+=x;deltaY+=y;}
#endif
	m_deltaX=deltaX;
	m_deltaY=deltaY;

	m_curX+=deltaX;
	m_curY+=deltaY;
	if (m_curX<m_moveAreaXLow) m_curX=m_moveAreaXLow;
	if (m_curX>m_moveAreaXHigh) m_curX=m_moveAreaXHigh;
	if (m_curY<m_moveAreaYLow) m_curY=m_moveAreaYLow;
	if (m_curY>m_moveAreaYHigh) m_curY=m_moveAreaYHigh;
}

void CChara::ClearBullets(int frames)
{
	// Single-player overwrites the native timer. Co-op shares the longest clear.
	auto* bullets=m_pStage->m_pEnemyBullet;
	if (m_pStage->PlayerCount()==1) bullets->ResetClearBulletTimeLeft(frames);
	else bullets->SetClearBulletTimeLeft(frames);
}

bool CChara::CanBomb() const
{
	return !m_pStage->Challenge() && !m_pStage->m_bInCharaBomb && !m_bBombDisabled &&
		(m_nextLifeComeTimeLeft==0 || m_nextLifeComeTimeLeft>32) &&
		(m_pStage->Bombs(m_seat)>0 || practice::Enabled(practice::InfiniteBombs));
}

void CChara::SpendBomb()
{
	if (m_nextLifeComeTimeLeft) {
		m_nextLifeComeTimeLeft=0;
		m_cannotControlTimeLeft=0; // Original player_bomb also clears byte_2CEBD.
		m_bMiss=false;
	}
	if (!practice::Enabled(practice::InfiniteBombs)) --m_pStage->Bombs(m_seat);
}

void CChara::DropBomb()
{
	SpendBomb();
	m_pStage->m_bInCharaBomb=true;
	m_pStage->m_bomber=this;
	m_bombTimer=0;
	m_bombDrawFrame=0;
	m_invulnerableTimeLeft=m_bombInvulnerableTime;
	for (int i=0; i<m_pStage->PlayerCount(); ++i) {
		if (i==m_seat || !m_pStage->Alive(i)) continue;
		auto& timer=m_pStage->Player(i)->m_invulnerableTimeLeft;
		timer=std::max(timer,m_bombInvulnerableTime);
	}
	ClearBullets(m_bombClearEnemyBulletTime);
	m_pStage->m_bPlaySound[13]=true;
	m_pStage->m_bInCharaBombForItem=true;
	m_pStage->m_nBomb++;original::Bomb();
}

void CChara::DecreaseDreamInBomb()
{
 // PC-98 drains Dream on even frames before the boss fight and every fourth frame during it.
 const bool nativeDrain=(m_bombTimer%2==0)&&(!m_pStage->m_pBoss||m_pStage->m_pBoss->GetCurPhase()==0||m_bombTimer%4!=0);
	if (original::BombAndRageEnabled()?nativeDrain:(m_bombTimer%2==0||(m_pStage->m_bInBossBattle&&m_bombTimer%4==0)))
	{
		if (m_pStage->GetDream()>1)
			m_pStage->SetDream(m_pStage->GetDream()-1);
	}
}

void CChara::OnMissDropItem()
{
	int bigPowerIdx=original::Random()%5;
 while(original::Random()%5==bigPowerIdx){} // Native unused second distinct slot.
	int curPosArea;
	if (m_curX<128.0f*16.0f)
		curPosArea=0;
	else
		if (m_curX<=256.0f*16.0f)
			curPosArea=1;
		else
			curPosArea=2;
	m_pStage->m_pItem->AddMissItems(m_curX,m_curY,bigPowerIdx,curPosArea,m_pStage->Lives(m_seat)==1);
}

void CChara::CaughtItem(float itemX,float itemY,unsigned char itemType)
{
	const bool pulling=m_pStage->m_bInCharaBombForItem;
	const bool highLine=itemY<=52*16;
	constexpr int DREAM_SCORE[]={0,100,200,400,600,800,1000,1280};
	int& itemRank=m_pStage->m_itemRankProgress;
	original::ItemCollected(itemType==ITEM_POINT,itemType==ITEM_POINT && highLine);
	const int powerOverflowBonus[]={1,1,2,3,4,5,6,7,8,9,
									10,20,30,40,50,60,70,80,90,100,
									150,200,250,300,350,400,450,500,550,600,
									650,700,750,800,850,900,950,1000,1050,1100,
									1200,1250,1280};
	auto color=CPopupNumber::Color::White;
	int score;
	switch(itemType)
	{
	case ITEM_POWER:
		if (m_pStage->CollectPower(m_seat,false,itemX,itemY))
		{
			score=1;
		}
		else
		{
			m_pStage->Overflow(m_seat)++;
			if (m_pStage->Overflow(m_seat)>=42)
			{
				m_pStage->Overflow(m_seat)=42;
				color=CPopupNumber::Color::Yellow;
			}
			score=powerOverflowBonus[m_pStage->Overflow(m_seat)];
			if (pulling) itemRank++;
		}
		break;
	case ITEM_POINT:
		{
			if (highLine) color=CPopupNumber::Color::Yellow;
			itemRank+=(highLine?4:2)*(pulling?2:1);
			score=(highLine?5120:3300-int(itemY)/2)+m_pStage->GetDreamScore();
			m_pStage->m_totalNPointItem++;
			m_pStage->m_curNPointItem=(m_pStage->m_curNPointItem+1)&0xff;

			break;
		}
	case ITEM_DREAM:
		m_pStage->SetDream(std::min(m_pStage->GetDream()+1,7));
		score=m_pStage->GetDreamScore();
		itemRank+=pulling?4:2;
		break;
	case ITEM_BIGPOWER:
		if (m_pStage->CollectPower(m_seat,true,itemX,itemY))
		{
			score=1;
		}
		else
		{
			m_pStage->Overflow(m_seat)+=5;
			if (m_pStage->Overflow(m_seat)>=42)
			{
				m_pStage->Overflow(m_seat)=42;
				color=CPopupNumber::Color::Yellow;
				score=2560;
			}
			else
				score=powerOverflowBonus[m_pStage->Overflow(m_seat)];
		}
	    break;
	case ITEM_BOMB:
		if (m_pStage->Challenge()) --m_pStage->m_seats[m_seat].misses;
		else m_pStage->TeamBomb();
		score=100;
		break;
	case ITEM_1UP:
		if (!m_pStage->Challenge()) m_pStage->ChangePlayerPerformance(3);
		if (m_pStage->Challenge()) --m_pStage->m_seats[m_seat].misses;
		else m_pStage->TeamLife();
		score=100;
		break;
	case ITEM_FULLPOWER:
		m_pStage->m_pEnemyBullet->SetClearBulletTimeLeft(20);
		m_pStage->m_pFloatingText->SetTextType(FLOATING_TEXT_FULLPOWER);
		m_power=128;
		SetPower(128);
		score=100;
		break;
	default: return;
	}
	const int popupScore=score;
	if (pulling) score*=2;
	m_pStage->AddScore(score);
	// ReC98 th04_main.asm:25462-25485: bomb item-pull doubles _score_delta and sets _pointnum_times_2.
	m_pStage->m_pPopupNumber->AddNumber(itemX,itemY,popupScore*10,color,pulling);
	if (itemRank>=32)
	{
		itemRank-=32;
		m_pStage->ChangePlayerPerformance(1);
	}
}

bool CChara::RequestsBomb() const
{
	// At 33 the eighth and last deathbomb input is due. Compare the
	// sender's sample tick, even if their queue shrank during catch-up.
	const auto& seat=m_pStage->m_seats[m_seat];
	if (!CCommonFunctionInput::XKey(m_keys) || m_pStage->Challenge() || m_pStage->m_bInCharaBomb || m_bBombDisabled ||
		m_pStage->Bombs(m_seat)<=0 && !practice::Enabled(practice::InfiniteBombs)) return false;
	if (m_nextLifeComeTimeLeft==0)
		return !m_pStage->m_bInCharaBomb;
	return m_nextLifeComeTimeLeft>32 &&
		(m_nextLifeComeTimeLeft!=33 || seat.deathbombWait<=seat.inputAge);
}

void CChara::Step()
{
	if (m_pStage->PlayerCount()==1 && m_invulnerableTimeLeft>0) --m_invulnerableTimeLeft;
 // Collision is reported by the previous enemy/bullet callbacks.
 // Resolve the tool before the native death sequence consumes that collision.
 if (m_bMiss && m_invulnerableTimeLeft==0 && m_nextLifeComeTimeLeft==0) {
  // Count the hit before tools or a deathbomb can cancel the life loss.
  practice::RecordHit();
  if (practice::Enabled(practice::Invincible)) {
   m_bMiss=false;
   m_invulnerableTimeLeft=6;
   m_pStage->m_bPlaySound[2]=true;
  } else if (practice::Enabled(practice::AutoBomb) && CanBomb()) {
   DropBomb();
  }
 }
	if (m_invulnerableTimeLeft>0)
	{
		m_bMiss=false;
	}
	else
	{
		if (m_bMiss)
		{
			GetCharaBullet()->ClampLaserOnMiss();
			m_nextLifeComeTimeLeft=40;
			m_pStage->m_seats[m_seat].deathbombWait=0;
			m_bMiss=false;
			m_invulnerableTimeLeft=192;
			m_cannotControlTimeLeft=72;
			m_deltaX=0;
			m_deltaY=0;
		}
	}
	// Multiplayer keeps the deathbomb request until every seat has finished
	// collision resolution.  A pending deathbomb also consumes this frame
	// before movement and shooting, as in ReC98 player_update.
	if (m_pStage->PlayerCount()>1 && RequestsBomb() && m_nextLifeComeTimeLeft!=0) {
		auto& pending=m_pStage->m_seats[m_seat];
		pending.deathbombRequest=true;
	}
	if (!m_pStage->m_seats[m_seat].deathbombRequest && m_cannotControlTimeLeft!=0)
	{
		m_lastX=m_curX;m_lastY=m_curY;
		m_curX+=m_deltaX;m_curY+=m_deltaY;
		m_cannotControlTimeLeft--;
	}
	else if (!m_pStage->m_seats[m_seat].deathbombRequest)
	{
		MoveChara(m_keys);
		if (!m_optionValid) {
			m_optionX=m_lastX;
			m_optionY=m_lastY;
			m_optionValid=true;
		}
		if (m_bCharaCanShoot) {
			if (CCommonFunctionInput::ZKey(m_keys) && m_charaShootTimer<=1)
				m_charaShootTimer=18;
			else if (m_charaShootTimer>0) --m_charaShootTimer;
			if (m_charaShootTimer!=0 && m_charaShootTimer%6==0) {
				m_pStage->m_bPlaySound[1]=true;
				ShootBullet();
			}
		}
	}
	m_optionX=m_curX-m_deltaX;
	m_optionY=m_curY-m_deltaY;
	m_optionValid=true;
	auto& seat=m_pStage->m_seats[m_seat];
	if (m_pStage->PlayerCount()==1 && RequestsBomb()) DropBomb();
	if (m_nextLifeComeTimeLeft==33 && seat.deathbombWait<seat.inputAge &&
	    m_pStage->Bombs(m_seat)>0 && !m_bBombDisabled && !m_pStage->Challenge() && !m_pStage->m_bInCharaBomb)
	{
		++seat.deathbombWait;
		return;
	}
	seat.deathbombWait=0;
	if (m_nextLifeComeTimeLeft!=0)
	{
		m_nextLifeComeTimeLeft--;
		if (m_nextLifeComeTimeLeft<=32)
		{
			if (m_nextLifeComeTimeLeft==32)
			{
				m_deltaX=0;m_deltaY=0;
				m_pStage->Overflow(m_seat)=0;
				m_missExplodeRadius=0.0f;
				OnMissDropItem();
				int powerDec=m_power/4;
				if (powerDec>16) powerDec=16;
				if (!practice::Enabled(practice::KeepPower)) SetPower(m_power-powerDec);
				m_pStage->m_bPlaySound[2]=true;
				if (m_pStage->m_playerPerformance>=22)
					m_pStage->ChangePlayerPerformance(21-m_pStage->m_playerPerformance);
				m_pStage->ChangePlayerPerformance(-4);
				m_pStage->m_nMiss++;original::Miss();
				m_pStage->RequestFastRetry();
				++m_pStage->m_seats[m_seat].misses;
				m_pStage->SetDream(std::clamp(m_pStage->GetDream()-1,0,7));
			}
			m_missExplodeRadius+=7.0f*16.0f;
			m_missExplodeBaseAngle+=8.0f;
			if (m_nextLifeComeTimeLeft<4 &&
			    (m_pStage->Lives(m_seat)>1 || practice::Enabled(practice::InfiniteLives)))
				m_pStage->m_curScrFade=100+m_nextLifeComeTimeLeft%2*50;
			if (m_nextLifeComeTimeLeft==0)
			{
				m_curX=m_spawnX;
				m_curY=368.0f*16.0f;
				m_lastX=m_curX;
				m_lastY=m_curY;
				m_deltaX=0;
				m_deltaY=-2.0f*16.0f;
				auto& lives=m_pStage->Lives(m_seat);
				if (lives<=1 && !m_pStage->Challenge() && !practice::Enabled(practice::InfiniteLives))
				{
					DisableDraw();
					if (m_pStage->PlayerCount()>1) lives=0;
					if (!lives) {
						m_curY=m_lastY=320*16;
						m_deltaY=0;
						m_pStage->Bombs(m_seat)=0;
						m_pStage->m_seats[m_seat].rescue={};
					}
					if (m_pStage->PlayerCount()==1 || !m_pStage->TeamAlive())
						m_pStage->EnableContinueScreen();
				}
				else
				{
					if (!m_pStage->Challenge() && practice::ConsumeLife(lives)) --lives;
					m_pStage->Bombs(m_seat)=m_pStage->m_nBombOnMiss;
					if (!m_pStage->KeepBullets()) ClearBullets(32);
				}
			}
		}
	}
}

void CChara::TrackRemote(float x,float y,int image)
{
	// Use the last presented pose, never a pose from a rewound simulation.
	sprite.active=m_pStage->Alive(m_seat) && !m_nextLifeComeTimeLeft && m_bDraw;
	if (!sprite.active) return;
	const float dx=m_curX-x,dy=m_curY-y;
	const float distance=std::sqrt(dx*dx+dy*dy);
	if (x<0 || distance>64*16 || distance<8) {
		sprite={m_curX,m_curY,0,true};
		return;
	}
	const float step=std::min(0.4f,m_moveSpeed/distance);
	sprite.x=x+dx*step;
	sprite.y=y+dy*step;
	sprite.image=std::abs(dx)>=3*16 ? (dx<0?1:2) : std::abs(dx)<16 ? 0 : image;
}

void CChara::Draw()
{
	if (m_pStage->PlayerCount()>1 && !m_pStage->Alive(m_seat)) {
		auto& res=*m_pStage->m_pStageRes;
		res.DrawStageObjectImageColorScaled(res.SeatImage(m_seat,CStageResource::GhostPattern),
			m_spawnX,320*16,1,1,1,m_pStage->SeatOpacity(m_seat,true));
		return;
	}
	if (m_bDraw==false)
		return;
	auto& res=*m_pStage->m_pStageRes;
	const float alpha=m_pStage->SeatOpacity(m_seat);

	if (m_nextLifeComeTimeLeft==0||m_nextLifeComeTimeLeft>32)
	{
		int imgIdx=0;
		if (m_deltaX>0)
			imgIdx=2;
		if (m_deltaX<0)
			imgIdx=1;

		// ReC98 th04/main/player/render.asm:18-25,55-70: SAR before sprite placement.
		// Show a local input on its own tick, including the matching hit marker.
		const bool immediate=!sprite.active && !CGame::GVar().m_bReplayMode;
		const auto playerMotion=[immediate](const void* slot,float x,float y){
			auto d=web::graphics::Track(slot,x,y);
			if(immediate){d.x0=d.x1;d.y0=d.y1;}
			return d;
		};
		web::graphics::Motion player(playerMotion(this,DrawX(),DrawY()));
		const float drawX=float((int(DrawX())>>4)*16), drawY=float((int(DrawY())>>4)*16);
		auto* body=res.SeatImage(m_seat,sprite.active?sprite.image:imgIdx);
		if (alpha<1.f || m_invulnerableTimeLeft==0 || m_pStage->m_curFrame%4!=0)
			res.DrawStageObjectImageColorScaled(body,drawX,drawY,1,1,1,alpha);
		else
			res.DrawStageObjectImageWhiteMask(body,drawX,drawY);
		if (m_powerLevel>=2)
		{
			const float ox=sprite.active ? DrawX() : GetOptionX();
			const float oy=sprite.active ? DrawY() : GetOptionY();
			web::graphics::Motion options(playerMotion(&m_powerLevel,ox,oy));
			const float optionX=float((int(ox)>>4)*16), optionY=float((int(oy)>>4)*16);
			auto* option=res.SeatImage(m_seat,m_style/2?39:38);
			res.DrawStageObjectImageColorScaled(option,optionX-24*16,optionY,1,1,1,alpha);
			res.DrawStageObjectImageColorScaled(option,optionX+24*16,optionY,1,1,1,alpha);
		}
	}
	else
	{
		if (m_nextLifeComeTimeLeft>1)
		{
			// TH04 player/render.asm:78-123, MISS_EXPLOSION_CLIP tests the Q12.4 center.
			auto* image=m_pStage->m_pStageRes->m_patternArray.GetImagePtr(3);
			for (int i=0;i<8;++i) {
				const int angle=(i<4?1:-1)*int(m_missExplodeBaseAngle)+i*64;
				const int radius=int(m_missExplodeRadius)/(i<4?1:2);
				const int x=int(m_curX)+original::math::X(angle,radius);
				const int y=int(m_curY)+original::math::Y(angle,radius);
				if (x < -8*16 || x >= 392*16 || y < -8*16 || y >= 376*16) continue;
				res.DrawStageObjectImageColorScaled(image,float((x>>4)*16),float((y>>4)*16),1,1,1,alpha<1.f?alpha/4:alpha);
			}
		}
	}
}

void CChara::DrawCollisionArea()
{
	if (!m_pStage->Alive(m_seat) || !m_bDraw || (m_nextLifeComeTimeLeft && m_nextLifeComeTimeLeft <= 32)) return;
	const auto& display = CGame::GVar().m_options;
	const auto& practiceOptions = practice::Options();
	const bool boxes = display.hitboxes != ExtraOptions::HitboxesOff;
	const bool focused = CCommonFunctionInput::LShiftKey(m_keys);
#ifdef __EMSCRIPTEN__
	const bool alwaysPoint = practiceOptions.alwaysHitbox;
#else
	const bool alwaysPoint = CGame::GVar().m_bPracticeMode && practiceOptions.alwaysHitbox;
#endif
	const bool point = alwaysPoint || (focused && display.playerPoint);
	if (!boxes && !point) return;

	const int x = int(m_curX) >> 4, y = int(m_curY) >> 4;
	const int left = m_pStage->m_playAreaUpperLeftX, top = m_pStage->m_playAreaUpperLeftY;
	const auto& game = *CGame::s_pCurGame;
	glPushAttrib(GL_ENABLE_BIT | GL_COLOR_BUFFER_BIT | GL_CURRENT_BIT | GL_SCISSOR_BIT);
	glDisable(GL_TEXTURE_2D);
	glDisable(GL_DEPTH_TEST);
	glDisable(GL_BLEND);
	glEnable(GL_SCISSOR_TEST);
	glScissor(left, game.m_windowHeight - top - 368, 384, 368);
	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(-left, game.m_windowWidth - left, game.m_windowHeight - top, -top);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();

	const auto rect = [](int l, int t, int r, int b) {
		glVertex2f(l, t); glVertex2f(r, t);
		glVertex2f(r, b); glVertex2f(l, b);
	};
	const auto outline = [&](int l, int t, int r, int b) {
		rect(l, t, r + 1, t + 1);
		rect(l, b, r + 1, b + 1);
		rect(l, t, l + 1, b + 1);
		rect(r, t, r + 1, b + 1);
	};
	auto markerMotion=web::graphics::Follow(this);
	if(!sprite.active && !CGame::GVar().m_bReplayMode){
		markerMotion.x0=markerMotion.x1;
		markerMotion.y0=markerMotion.y1;
	}
	web::graphics::Motion marker(markerMotion);
	glBegin(GL_QUADS);
	if (boxes) {
		glColor4f(0, 1, 1, 1);
		if (!m_seat && display.hitboxes == ExtraOptions::HitboxesAll) {
			const auto& frame = m_pStage->m_collisionOverlay;
			for (const auto& p : frame.bullets) {
				web::graphics::Motion bullet(web::graphics::Follow(p.slot));
				rect(p.x, p.y, p.x + 1, p.y + 1);
			}
			for (const auto& b : frame.hazards) {
				web::graphics::Motion hazard(web::graphics::Follow(b.slot));
				outline(b.left, b.top, b.right, b.bottom);
			}
		}
		// Both pellet and large bullet centers use inclusive +/-4 px in TH04.
		outline(x - BulletHitRadius, y - BulletHitRadius, x + BulletHitRadius, y + BulletHitRadius);
		if (!point) rect(x, y, x + 1, y + 1);
	}
	if (point) {
		static constexpr const char* shape[] = {
			"   ###   ", " ##+++## ", " #+rrr+# ", "#+r...r+#", "#+r.W.r+#",
			"#+r...r+#", " #+rrr+# ", " ##+++## ", "   ###   "
		};
		for (int row = 0; row < 9; ++row) {
			for (int col = 0; col < 9; ++col) {
				switch (shape[row][col]) {
				case '#': glColor4f(40/255.f, 16/255.f, 32/255.f, 1); break;
				case '+': glColor4f(183/255.f, 21/255.f, 61/255.f, 1); break;
				case 'r': glColor4f(1, 105/255.f, 125/255.f, 1); break;
				case '.': glColor4f(1, 217/255.f, 220/255.f, 1); break;
				case 'W': glColor4f(1, 1, 1, 1); break;
				default: continue;
				}
				rect(x + col - 4, y + row - 4, x + col - 3, y + row - 3);
			}
		}
	}
	glEnd();
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();
	glPopAttrib();
}

bool CChara::TestCrash(float testX,float testY, float testHalfWidth,float testHalfHeight)
{
	if (testX>=m_curX-testHalfWidth&&testX<=m_curX+testHalfWidth)
		if (testY>=m_curY-testHalfHeight&&testY<=m_curY+testHalfHeight)
			return true;

	return false;
}

void CChara::ShootBullet()
{
	GetCharaBullet()->ShootOriginal(m_style/2,m_powerLevel,m_charaShootTimer,m_curX,m_curY);
}

void CChara::InitBombStars(bool marisa)
{
	for (auto& star:m_bombStars) {
		star.x=original::Random()%(384*16);
		star.y=original::Random()%(368*16);
		if (marisa) {
			star.speed=static_cast<unsigned char>(160+(original::Random()&127));
		} else {
			while (star.x>=128*16 && star.x<=256*16) star.x=original::Random()%(384*16);
			star.speed=(star.x<192*16 ? 130*16-star.x : star.x-254*16)/9;
		}
	}
}

void CChara::StepBombStars(bool marisa)
{
	for (int i=0;i<48;i++) {
		auto& star=m_bombStars[i];
		const int angle=marisa?0xe0:0xc0;
		star.x+=original::math::X(angle,star.speed);
		star.y+=original::math::Y(angle,star.speed);
		if (star.x>-8*16 && star.x<(384+8)*16 && star.y>-8*16 && star.y<(368+16)*16) continue;
		if (!marisa) star.y=(368+16)*16;
		else if (i&1) { star.x=-8*16; star.y=original::Random()%(368*16); }
		else { star.x=original::Random()%(384*16); star.y=(368+8)*16; }
	}
}

void CChara::AddBombCircle(int x,int y)
{
	// th04_main.asm:6457,6485,6529,6598. Only the first part of the
	// bomb writes circles_color. A later boss write survives new rings.
	m_pStage->m_pCircle->AddCircle(float(x),float(y),true);
}

void CChara::StepBomb()
{
	const int frame=m_bombTimer++;
	const bool marisa=m_style/2;
	auto& stage=*m_pStage;
	auto* palette14=stage.m_pStageRes->m_palette+14*3;
	m_bombDrawFrame=frame;
	if (frame==48) {
		// ReC98 th04_main.asm:6652 & 1836: bombing clears _scroll_active for rendering only;
		// _scroll_speed and tile scrolling continue advancing underneath the bomb.
		m_bombScrollFrozen=false;
		memcpy(m_bombPalette14,palette14,3);
		// ReC98 th04_main.asm:6656-6667 sets Palettes[14] to (240,176,192).
		// master.lib/palette_show.asm:93-113 emits the high nibbles. Expand
		// through the PC-98 DAC, and refresh the predecoded CDG too.
		palette14[0]=CStageResource::Palette4To8(240>>4);
		palette14[1]=CStageResource::Palette4To8(176>>4);
		palette14[2]=CStageResource::Palette4To8(192>>4);
		stage.m_pStageRes->ReloadBombBackdrop(marisa);
		m_bombPaletteSaved=true;
		InitBombStars(marisa);
	}
	if (frame>=48 && frame<176) {
		// TH04 main:6457,6529. Recolor existing circles even before the first bomb ring.
		if (frame<=80) stage.m_pCircle->SetPaletteColor(marisa?15:9);
		// TH04 main:6455-6465,6527-6537: 81..175 do not write PaletteTone.
		// The preceding boss update may have set it for an attack or the tally.
		if (frame<=80) stage.m_curScrFade=196-3*(frame-48);
		if (frame>80 && frame<=160 && !(stage.m_curFrame&3)) {
			if (marisa) {
				const int span=8*(frame<120 ? frame-80 : 161-frame);
				const int shift=4*(frame<120 ? frame-64 : 161-frame);
				const int x=4*(frame-80)+original::Random()%span-shift;
				AddBombCircle(x*16,(40+3*(161-frame))*16);
			} else {
				const int a=stage.m_curFrame*4;
				for (int angle:{a,0x80-a}) AddBombCircle(192*16+original::math::X(angle,128*16),
					184*16+original::math::Y(angle,128*16));
			}
			stage.m_bPlaySound[9]=true;
		}
		StepBombStars(marisa);
	} else if (frame>=176 && frame<226) {
		if (frame==176) {
			stage.m_bPlaySound[15]=true;
			stage.m_bInCharaBombForItem=false;
			if (m_bombScrollFrozen && !stage.m_pBackground->GetCurScrollSpeed())
				stage.m_pBackground->SetCurScrollSpeed(m_bombScrollSpeed);
			m_bombScrollFrozen=false;
			if (m_bombPaletteSaved) memcpy(palette14,m_bombPalette14,3);
			m_bombPaletteSaved=false;
		}
		stage.m_curScrFade=200-2*(frame-176);
	} else if (frame>=226) {
		stage.m_pCircle->SetPaletteColor(13);
		stage.m_bInCharaBomb=false;
		stage.m_curScrFade=100;
		m_bombDrawFrame=-1;
	}
}

void CChara::DrawBomb()
{
	const int frame=m_bombDrawFrame;
	if (frame<0) return;
	auto& stage=*m_pStage;
	auto& res=*stage.m_pStageRes;
	const bool marisa=m_style/2;
	// ReC98 libs/master.lib/palette_show.asm:93-113: bomb fills, stars,
	// circles and the CDG all use the same 4-bit hardware palette.
	const auto color=[&res](int index) {
		std::array<float,3> rgb{};
		for (int c=0;c<3;c++) rgb[c]=CStageResource::Palette4To8(res.m_palette[index*3+c]>>4)/255.f;
		return rgb;
	};
	if (frame<48) {
		const int cel=frame<32?frame/4:frame/2-8;
		const auto rgb=color(marisa?2:15);
		res.DrawPlayAreaMask(res.m_pCharaBombBB[marisa]->GetMaskPtr(cel),rgb[0],rgb[1],rgb[2]);
	} else if (frame<176) {
		const auto backing=color(marisa?1:15);
		res.ClearPlayArea(backing[0],backing[1],backing[2]);
		if (auto* backdrop=res.m_spriteArray.LoadedImage(0))
			backdrop->Draw(float(stage.m_playAreaUpperLeftX),float(stage.m_playAreaUpperLeftY+40),1,1,false);
		const auto tint=color(marisa?8:14);
		if (auto* sprite=res.m_patternArray.LoadedImage(120)) {
			for (const auto& star:m_bombStars) {
				web::graphics::Motion motion(&star,star.x,star.y);
				res.DrawStageObjectImageColorScaled(sprite,
					float((star.x>>4)*16),float((star.y>>4)*16),tint[0],tint[1],tint[2]);
			}
		}
	}
}

int CChara::GetBombDamage(float,float,float,float,bool)
{
	// In TH04 the shot hit tester applies bomb damage before the boss
	// division, and applies option laser damage after it. Do not add it twice.
	return 0;
}

CCharaBullet* CChara::GetCharaBullet()
{
	return m_pStage->m_seats[m_seat].shots;
}

void CChara::SetPower(int newPower)
{
	if (newPower>128) newPower=128;
	if (newPower<1) newPower=1;
	if (newPower==128&&m_power<=127)
	{
		m_pStage->m_pEnemyBullet->SetClearBulletTimeLeft(20);
		m_pStage->m_pFloatingText->SetTextType(FLOATING_TEXT_FULLPOWER);
	}
	m_power=newPower;
	constexpr int thresholds[]={6,12,16,24,32,48,72,96,128};
	m_powerLevel=int(std::upper_bound(thresholds,thresholds+9,m_power)-thresholds);
}


void CChara::ShootPowerLevel0Common()
{
	if (m_charaShootTimer%6==0)
		GetCharaBullet()->AddBullet(m_curX,m_curY,20,CHARA_BULLET_TYPE_NORMAL,0,0,192,10);
}

void CChara::ShootPowerLevel1Common()
{
	if (m_charaShootTimer%6==0)
		GetCharaBullet()->AddBullet(m_curX,m_curY,20,CHARA_BULLET_TYPE_NORMAL,0,0,188+(float)(original::Random()%8),10);
}

}









