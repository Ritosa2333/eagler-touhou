#include "BossHealth.h"
#ifdef TH04_DETAIL_AUDIT
#include "../DetailAudit.h"
#endif
#include "BossStageEx.h"
#include "../Stage.h"
#include "../../Game.h"
#include "../../Practice/Practice.h"
#include <algorithm>

namespace th5w {
namespace {
constexpr int px(int n) { return n*16; }
constexpr int MugetsuHP=health::mugetsu[0], GengetsuHP=health::gengetsu[0];
constexpr int BlueBall=57, YellowBall=58, YellowCross=59, RedHeart=62, BlueDirectional=76;
constexpr int WhiteOutline=52, BackCloud=3, ForwardCloud=2;
constexpr int Ring=EST04_NWAY_ALLAROUND, AimedRing=EST05_NWAY_ALLAROUND_TO_CHARA;
constexpr int Spread=EST02_NWAY, AimedSpread=EST03_NWAY_TO_CHARA;
constexpr int Stack=EST06_MULTI, AimedStack=EST07_MULTI_TO_CHARA, Single=EST00_SINGLE;
constexpr int Turn=EBMT02_SLOW_DOWN_THEN_TURN;
constexpr int Horizontal=3, Vertical=4, NW_SE=1, SW_NE=2;
constexpr int SpawnPellet=1, SpawnBullet16=2, SpawnCloudForward=4, SpawnCloudBackward=5;
// Exact libs/master.lib/sin7[data].asm table used by super_wave_put (ReC98).
constexpr signed char SinTable7[256]={
	   0,   3,   6,   9,  12,  15,  18,  21,  24,  28,  31,  34,  37,  40,  43,  46,
	  48,  51,  54,  57,  60,  63,  65,  68,  71,  73,  76,  78,  81,  83,  85,  88,
	  90,  92,  94,  96,  98, 100, 102, 104, 106, 108, 109, 111, 112, 114, 115, 117,
	 118, 119, 120, 121, 122, 123, 124, 124, 125, 126, 126, 127, 127, 127, 127, 127,
	 127, 127, 127, 127, 127, 127, 126, 126, 125, 124, 124, 123, 122, 121, 120, 119,
	 118, 117, 115, 114, 112, 111, 109, 108, 106, 104, 102, 100,  98,  96,  94,  92,
	  90,  88,  85,  83,  81,  78,  76,  73,  71,  68,  65,  63,  60,  57,  54,  51,
	  48,  46,  43,  40,  37,  34,  31,  28,  24,  21,  18,  15,  12,   9,   6,   3,
	   0,  -3,  -6,  -9, -12, -15, -18, -21, -24, -28, -31, -34, -37, -40, -43, -46,
	 -48, -51, -54, -57, -60, -63, -65, -68, -71, -73, -76, -78, -81, -83, -85, -88,
	 -90, -92, -94, -96, -98,-100,-102,-104,-106,-108,-109,-111,-112,-114,-115,-117,
	-118,-119,-120,-121,-122,-123,-124,-124,-125,-126,-126,-127,-127,-127,-127,-127,
	-127,-127,-127,-127,-127,-127,-126,-126,-125,-124,-124,-123,-122,-121,-120,-119,
	-118,-117,-115,-114,-112,-111,-109,-108,-106,-104,-102,-100, -98, -96, -94, -92,
	 -90, -88, -85, -83, -81, -78, -76, -73, -71, -68, -65, -63, -60, -57, -54, -51,
	 -48, -46, -43, -40, -37, -34, -31, -28, -24, -21, -18, -15, -12,  -9,  -6,  -3,
};
int Rand(int mask) { return original::Random()&mask; }
}

CBossStageEx::CBossStageEx() = default;

void CBossStageEx::LoadBackdrop(bool gengetsu)
{
	auto& res=*m_pStage->m_pStageRes;
	// Dialogue can clear the stage sprite bank. Keep the current boss backdrop
	// independent of that bank, and swap to ST06BK2.CDG/ST06B.BB after Mugetsu.
	auto& pack=CGame::s_pCurGame->m_th5Dat2;
	const int index=pack.GetChildFileIndex(gengetsu?"ST06BK2.CDG":"ST06BK.CDG");
	if (res.m_extraBackdrop) res.m_extraBackdrop->Destroy();
	res.m_extraBackdrop=nullptr;
	if (index>=0 && pack.GetChildFileLength(index)>=16) {
		const int size=pack.GetChildFileLength(index);
		const auto* data=pack.GetChildFileContentPointer(index);
		if (data) {
			const auto word=[data](int at) { return data[at]+(data[at+1]<<8); };
			const int plane=word(0),w=word(2),h=word(4),layout=data[11];
			if (w>0 && w<=384 && w%8==0 && h>0 && h<=368 && plane==w*h/8 &&
			    data[10] && layout<=1 && size-16>=plane*(layout==1?5:4)) {
				res.m_extraBackdrop=C2DImage::Create2DImage(w,h);
				auto* dst=res.m_extraBackdrop->GetDataPointer();
				const auto* colors=data+16+(layout==1?plane:0);
				const auto* palette=m_pStage->m_pStageRes->m_palette;
				for (int i=0;i<w*h;++i) {
					int color=0;
					for (int p=0;p<4;++p) color|=((colors[p*plane+i/8]>>(7-i%8))&1)<<p;
					const int j=i*4;
					memcpy(dst+j,palette+color*3,3);
					dst[j+3]=255; // Opaque CDG: internal index 0 retains palette[0] color.
				}
				res.m_extraBackdrop->UploadToTexture();
			}
		}
	}
	if (gengetsu) {
		delete res.m_gengetsuBB;
		res.m_gengetsuBB=nullptr;
		const int bb=pack.GetChildFileIndex("ST06B.BB");
		if (bb>=0 && pack.GetChildFileLength(bb)>=2048) {
			if (auto* data=pack.GetChildFileContentPointer(bb)) res.m_gengetsuBB=new CBBFile(data,2048);
		}
	}
}

void CBossStageEx::Initialize()
{
	m_gengetsu=m_defeatDialogue=m_flash=false;
	m_bDrawBoss=true;
	m_bSuccessDefeat=false;
	m_bTimeoutPhaseEnd=true;
	m_bHitThisFrame=false;
	m_curX=m_lastX=m_targetX=px(192);
	m_curY=m_lastY=px(80);
	m_velX=m_velY=0;
	m_curHP=MugetsuHP;
	m_curPhaseEndHP=health::mugetsu[1];
	m_curPhase=m_curMode=m_curPhaseFrame=m_nModeChange=m_lastDrawnHP=0;
	m_curImage=128;
	m_bossDmgAreaHalfWidth=px(24);
	m_bossDmgAreaHalfHeight=px(48);
	m_bombGuard=m_angle=m_waveAngle=m_waveAmplitude=m_teleport=0;
	m_tplSpawn=SpawnPellet;
	m_tplPat=0;
	m_lane=2;
	m_pStage->m_pEnemy->m_noAddEnemy=true;
	m_pStage->m_pLaser->ClearTh04ThickLasers();
	LoadBackdrop(false);
	m_pStage->m_pStageRes->LoadBossFaces(1);
	// ReC98 th04/main/dialog/dialog.cpp & boss.cpp: ST06B is started by pre-boss dialogue \m,ST06B;
	// do not restart the track when combat begins.
}

void CBossStageEx::StartGengetsu()
{
	m_gengetsu=true;
	m_defeatDialogue=m_flash=false;
	m_bDrawBoss=true;
	m_bSuccessDefeat=false;
	m_bTimeoutPhaseEnd=true;
	m_curX=m_lastX=m_targetX=px(192);
	m_curY=m_lastY=px(96); // PLAYFIELD_H * 6/23
	m_velX=m_velY=0;
	// boss_reset leaves HP intact until the first gengetsu_update.
	// ReC98 th04/main/boss/boss.cpp:283 + hud/hp.cpp: boss_reset() does NOT reset
	// the shared HUD HP bar (m_lastDrawnHP carries over from Mugetsu into Gengetsu).
	m_curPhase=m_curPhaseFrame=m_nModeChange=m_curMode=0;
	m_bombGuard=m_waveAmplitude=m_clusterAngle=0;
	// MAIN:18012-18022,10037-10060. boss_reset keeps Mugetsu's last
	// ring angle. Gengetsu uses that byte as the initial wave phase.
	m_waveAngle=m_angle;
	m_curImage=128; // PAT_GENGETSU_TIPPING, followed by its right half.
	m_pStage->m_pChara->m_bBombDisabled=false;
	m_pStage->m_curScrFade=100;
	LoadBackdrop(true);
	m_pStage->m_pStageRes->LoadBossFaces(2);
	m_pStage->m_pTextOverlay->ShowGengetsuTitle();
}

bool CBossStageEx::AdvanceDamage()
{
	++m_curPhaseFrame;
	if (m_bombGuard && (!m_gengetsu || !m_waveAmplitude)) {
		GetDmgAndTestCrash(px(48),px(48),10);
		return false;
	}
	if (!m_curImage || (m_gengetsu?m_waveAmplitude!=0:m_curImage>130)) return false;
	return GetDmgOnAndCrashChara()!=0;
}

void CBossStageEx::ScoreBonus(int units)
{
	m_pStage->AddScore(static_cast<unsigned short>(units*1280));
	for (int i=0;i<units;++i) {
		const int x=std::clamp(int(m_curX)+original::Random()%2048-1024,0,px(384));
		const int y=int(m_curY)+original::Random()%2048-1024;
		m_pStage->m_pPopupNumber->AddNumber(float(x),float(y),12800, CPopupNumber::Color::Yellow);
	}
	m_bTimeoutPhaseEnd=false;
}

void CBossStageEx::Gather(float x,float y,int color,bool circle)
{
	const auto* rgb=m_pStage->m_pStageRes->m_palette+color*3;
	const float r=rgb[0]/255.f,g=rgb[1]/255.f,b=rgb[2]/255.f;
	if (circle) m_pStage->m_pCircle->AddCircle(x,y,r,g,b,false);
	else for (int d : {-2,2}) m_pStage->m_pGatherEffect->AddEffect(x,y,px(320),float(d),r,g,b,16);
}

void CBossStageEx::Shoot(int type,int count,int angle,int speed,int pat,int cloud,int spread,
                         int motion,int turns,int turnAngle,bool tune,bool fixed,bool forceSpecial)
{
	ENEMY_SHOOT_INFO shot{};
	shot.shootOrigX=m_shotX;
	shot.shootOrigY=m_shotY;
	shot.shootType=type;
	shot.shootAngle=angle&255;
	shot.bulletSpeed=speed;
	shot.bulletImg=pat;
	// MAIN:17939-17944 chooses the spawn type but always writes the blue
	// ball pattern, even for pellets and after a suppressed volley.
	if (!pat) shot.pelletPatnum=(!m_gengetsu && m_curPhase==4)
		? BlueBall : m_pStage->m_pEnemyBullet->TemplatePatnum();
	shot.bulletBornType=cloud;
	shot.bulletMoveType=motion;
	shot.specialMoveVar=turns;
	shot.specialBulletDelta=turnAngle;
	shot.fromStageScript=true; // Fixed-point angles, speeds and allocation order.
	shot.nWay=count;
	shot.nMulti=count;
	shot.nWayUnitAngle=spread;
	shot.deltaSpeed=spread;
	if (tune) m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shot);
	m_pStage->m_pEnemyBullet->Shoot(&shot,motion!=0||forceSpecial,!fixed);
	if (cloud==BackCloud) m_tplSpawn=SpawnCloudBackward;
	else if (cloud==ForwardCloud) m_tplSpawn=SpawnCloudForward;
	else m_tplSpawn=(pat!=0)?SpawnBullet16:SpawnPellet;
	if (pat!=0) m_tplPat=pat;
}

void CBossStageEx::SyncTemplateOriginAndPellet()
{
	auto& bt=m_pStage->m_pEnemyBullet->SharedTemplate();
	bt.shootOrigX=m_shotX;
	bt.shootOrigY=m_shotY;
	bt.fromStageScript=true;
	m_tplSpawn=SpawnPellet;
	m_pStage->m_pEnemyBullet->SetTemplateSpawnType(SpawnPellet);
}

void CBossStageEx::ShootShared(bool special,bool fixed,bool tune)
{
	auto& bullets=*m_pStage->m_pEnemyBullet;
	auto& bt=bullets.SharedTemplate();
	bt.fromStageScript=true;
	ENEMY_SHOOT_INFO call=bt;
	call.shootAngle=float(int(call.shootAngle)&255);
	if (m_tplSpawn==SpawnPellet) {
		call.bulletImg=0;
		call.pelletPatnum=bullets.TemplatePatnum();
		call.bulletBornType=0;
		call.forceBullet16Pool=false;
	} else {
		call.bulletImg=static_cast<unsigned char>(m_tplPat);
		call.forceBullet16Pool=true;
		if (m_tplSpawn==SpawnCloudForward) call.bulletBornType=ForwardCloud;
		else if (m_tplSpawn==SpawnCloudBackward) call.bulletBornType=BackCloud;
		else call.bulletBornType=0;
	}
	if (tune) {
		bullets.TuneEnemyShootInfo(&call);
		bt.shootType=call.shootType;
		bt.nWay=call.nWay;
		bt.nMulti=call.nMulti;
		bt.nWayUnitAngle=call.nWayUnitAngle;
		bt.deltaSpeed=call.deltaSpeed;
	}
	bullets.Shoot(&call,special,!fixed);
	// Preserve shared union fields (count, delta, patnum) across BST_PELLET calls.
	auto& after=bullets.SharedTemplate();
	after.nWay=bt.nWay;
	after.nMulti=bt.nMulti;
	after.nWayUnitAngle=bt.nWayUnitAngle;
	after.deltaSpeed=bt.deltaSpeed;
	after.bulletImg=static_cast<unsigned char>(m_tplPat);
}

void CBossStageEx::RandomOrigin(int yOffset)
{
	m_shotX=m_curX+Rand(1023)-px(32);
	m_shotY=m_curY+Rand(511)+px(yOffset);
}

// mugetsu_180BB / 1812A / 1821E; return the pattern's charge/fire/end state.
int CBossStageEx::MugetsuPose()
{
	const int f=m_curPhaseFrame, offset=(m_teleport==0?16:m_teleport==1?0:-80);
	const int g=f+offset;
	if (g==32 || g==34 || g==36 || g==48)
		Gather(m_targetX,m_curY-px(10),g==32?14:g==48?15:7,g==48);
	if (!m_teleport) {
		if (f==16) m_curImage=129;
		if (f>16 && f<48) {
			if (f==24) m_pStage->m_bPlaySound[8]=true;
			m_curImage=129+(m_pStage->GetCurFrameCount()&1);
		}
	} else {
		if (f==16) m_curImage=129;
		if (f>=24 && f<=32 && !(f&1)) m_curImage=131+(f-24)/2;
		if (f==34) { m_curImage=0; m_curX=m_targetX; }
		if (f>=38 && f<=46 && !(f&1)) m_curImage=135-(f-38)/2;
		if (f>=48 && f<(m_teleport==1?64:128)) {
			if (m_teleport==2 && f==48) m_pStage->m_bPlaySound[8]=true;
			m_curImage=129+(m_pStage->GetCurFrameCount()&1);
		}
	}
	const int fire=m_teleport==0?48:m_teleport==1?64:128;
	const int end=m_teleport==0?128:m_teleport==1?144:192;
	if (f==fire) { m_curImage=128; return 1; }
	return f<fire?0:f<end?2:3;
}

void CBossStageEx::MugetsuPattern()
{
	const int state=MugetsuPose(), sf=m_pStage->GetCurFrameCount(), f=m_curPhaseFrame;
	if (state==3 || (state==2 && (m_curMode==1 || m_curMode==4 || m_curMode==5))) {
		m_curMode=-1;
		m_curPhaseFrame=0;
		return;
	}
	if (!state) return;
	auto& bt=m_pStage->m_pEnemyBullet->SharedTemplate();
	switch (m_curMode) {
	case 0: case 6: // mugetsu_18314 (ReC98 th04_main.asm:17655-17714)
		if (state==1) {
			bt.shootType=Ring;
			bt.nWay=bt.nMulti=8;
			bt.bulletSpeed=32;
			bt.shootAngle=float(Rand(255));
			m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(int(bt.shootAngle)));
			m_deltaAngle=Rand(1)?4:-4;
		} else if (!(sf&3)) {
			ShootShared(false,false);
			bt.bulletSpeed=float((int(bt.bulletSpeed)+3)&255);
			bt.shootAngle=float((int(bt.shootAngle)+m_deltaAngle)&255);
			m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(int(bt.shootAngle)));
			m_pStage->m_bPlaySound[3]=true;
		}
		break;
	case 1: case 4: case 5: // mugetsu_1845E (ReC98 th04_main.asm:17820-17831)
		m_tplSpawn=SpawnCloudBackward;
		m_tplPat=BlueBall;
		bt.shootType=Ring;
		bt.nWay=bt.nMulti=40;
		bt.bulletSpeed=16;
		bt.shootAngle=float(Rand(255));
		ShootShared(false,false);
		m_pStage->m_bPlaySound[15]=true;
		break;
	case 2: case 7: // mugetsu_1838A (ReC98 th04_main.asm:17738-17790)
		if (state==1) {
			m_pStage->m_bPlaySound[15]=true;
			m_tplSpawn=SpawnBullet16;
			m_tplPat=YellowCross;
			bt.shootAngle=0;
			bt.shootType=Ring;
			bt.nWay=bt.nMulti=32;
			bt.bulletMoveType=Turn;
			bt.bulletSpeed=40;
			bt.specialMoveVar=2;
			bt.specialBulletDelta=-32;
			ShootShared(true,true,true);
			bt.specialBulletDelta=32;
			ShootShared(true,true,false);
			bt.shootAngle=float(int(m_pStage->AimAngle(m_curX,m_curY,true))&255);
			m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(int(bt.shootAngle)));
			bt.nWayUnitAngle=bt.deltaSpeed=66;
		} else {
			const int k=f&7;
			if (!k) bt.nWayUnitAngle=bt.deltaSpeed=float((int(bt.nWayUnitAngle)-8)&255);
			m_tplSpawn=SpawnBullet16;
			m_tplPat=BlueDirectional;
			bt.bulletSpeed=float((32+12*k)&255);
			bt.shootType=Spread;
			bt.nWay=bt.nMulti=2;
			ShootShared(false,false);
			if (!(sf&3)) m_pStage->m_bPlaySound[3]=true;
		}
		break;
	case 3: // mugetsu_184AC (ReC98 th04_main.asm:17861-17898)
		if (state==1) {
			bt.bulletMoveType=Turn;
			bt.shootType=Single;
			// MAIN:17864 sets the shared limit before the first odd-frame volley.
			if (original::StageRulesEnabled()) m_pStage->m_pEnemyBullet->SetSpecialTurnsMax(1);
			bt.specialMoveVar=1;
		} else if (state==2 && (sf&1)) {
			m_tplSpawn=SpawnBullet16;
			m_tplPat=YellowBall;
			bt.bulletSpeed=float(16+Rand(63));
			RandomOrigin(-26);
			bt.shootOrigX=m_shotX;
			bt.shootOrigY=m_shotY;
			bt.shootAngle=0;
			bt.specialBulletDelta=64;
			ShootShared(true,false);
			bt.bulletSpeed=float(16+Rand(63));
			bt.shootAngle=128;
			bt.specialBulletDelta=-64;
			ShootShared(true,false);
			m_pStage->m_bPlaySound[9]=true;
		}
		break;
	}
}

bool CBossStageEx::TimedRage() const
{
	// F6 freezes the phase budget, not the attack animation. Both loop
	// attacks enrage with four cycles left; the final attacks differ by one tick.
	const auto timer=practice::Enabled(practice::LockTimeout)
		? m_pStage->GetPhaseTimeout(true) : GetPhaseTimeout();
	if (timer.cycles>=0) return timer.cycles<=4;
	return m_gengetsu ? timer.frames<2000 : timer.frames<=1000;
}

void CBossStageEx::TimeoutRings()
{
	// ReC98 mugetsu_18655 (L18034-18046) / gengetsu_2023B (L28992-29009):
	// Writes shared _bullet_template without touching BT_origin, BT_delta, or BT_special_motion.
	if (!(m_pStage->GetCurFrameCount()&7)) {
		auto& bt=m_pStage->m_pEnemyBullet->SharedTemplate();
		bt.shootType=Ring;
		bt.nWay=bt.nMulti=32;
		m_tplPat=BlueDirectional;
		m_tplSpawn=SpawnBullet16;
		bt.shootAngle=float(Rand(255));
		bt.bulletSpeed=112;
		ShootShared(false,false);
	}
}

void CBossStageEx::StepMugetsu()
{
	const int sf=m_pStage->GetCurFrameCount();
	const int f=m_curPhaseFrame;
	switch (m_curPhase) {
	case 0:
		// ReC98 th04_main.asm:18121-18135: phase 0 frame 0 clears byte_259EF (bomb guard)
		// before calling mugetsu_186B9.
		if (m_curPhaseFrame==0) m_bombGuard=0;
		AdvanceDamage();
		if (m_curPhaseFrame>128) {
			++m_curPhase; m_curPhaseFrame=0;
			m_pStage->m_bPlaySound[13]=true;
		}
		break;
	case 1: case 3: case 5: {
		AdvanceDamage();
		if (m_curPhaseFrame>=(m_curPhase==5?128:64)) {
			++m_curPhase; m_curPhaseFrame=0;
			if (m_curPhase==4) m_teleport=2;
			if (m_curPhase==6) m_angle=0;
		}
		break;
	}
	case 2: {
		if (m_curMode>=0) MugetsuPattern();
		else if (f>16) {
			m_teleport=Rand(3)!=0;
			if (m_teleport) {
				int lane;
				do { lane=original::Random()%5; } while (lane==m_lane);
				m_lane=lane;
				m_targetX=px(64+64*lane);
			}
			m_curMode=(++m_nModeChange)&7;
			m_curPhaseFrame=0;
		}
		if (m_curMode>=0 && m_curPhaseFrame>24 && TimedRage()) TimeoutRings();
		const bool timeout=practice::AllowTimeout(m_nModeChange>=36);
		const bool hit=!timeout && AdvanceDamage();
		if (hit || timeout) {
			if (hit) ScoreBonus(100);
			m_pStage->m_pEnemyBullet->SetClearBulletTimeLeft(20);
			DropItem(); // Mugetsu's phase transition drops items on timeout too.
			m_bTimeoutPhaseEnd=true; // EndPhase must not drop a second set of items.
			EndPhase(0,0);
			m_targetX=px(192);
		}
		break;
	}
	case 4: { // mugetsu_18556 runs after the frame increment.
		AdvanceDamage();
		const int state=MugetsuPose();
		if (state==1) {
			ENEMY_SHOOT_INFO shot{};
			shot.shootType=Ring;
			shot.nWay=32;
			m_pStage->m_pEnemyBullet->TuneEnemyShootInfo(&shot);
			m_count=shot.nWay;
		} else if (state==2 && !(sf&7)) {
			const int pat=Rand(1)?0:BlueBall;
			const int speed=16+Rand(63);
			RandomOrigin(-26);
			Shoot(Ring,m_count,Rand(255),speed,pat);
			m_pStage->m_bPlaySound[3]=true;
		} else if (state==3) {
			AddExplodeEffect(Horizontal,m_curX,m_curY);
			m_curMode=-1; // MAIN:17968, loc_185D7
			++m_curPhase; m_curPhaseFrame=0; m_curImage=129;
		}
		break;
	}
	case 6: // mugetsu_185E4 / 18655
		if (!(sf&7)) {
			Shoot(Ring,16,m_angle,32+f/256);
			Shoot(Ring,4,-2*m_angle,48+f/256,BlueDirectional);
			m_angle=(m_angle+(f%1024<512?3:-3))&255;
		}
		if (TimedRage()) TimeoutRings();
		if (AdvanceDamage() || practice::AllowTimeout(m_curPhaseFrame>=4000))
			StartDefeat(m_curHP<=0 && practice::BeforeTimeout(m_curPhaseFrame<4000));
		break;
	default: StepDefeat(); break;
	}
}

// gengetsu_1FA33 and 1F903; the pose also controls nested attack timing.
int CBossStageEx::GengetsuPose()
{
	const int f=m_curPhaseFrame;
	if (f==48 || f==50 || f==52 || f==64) Gather(m_shotX,m_shotY,f==48||f==64?15:9,f==64);
	if (f<8) return 0;
	if (f==8) { m_curImage=130; return 0; }
	if (f<80) {
		if (f==32) m_pStage->m_bPlaySound[8]=true;
		m_curImage=(m_pStage->GetCurFrameCount()&1)?134:130;
		return 1;
	}
	if (f==80) { m_curImage=132; return 2; }
	return f<144?3:4;
}

void CBossStageEx::GengetsuPattern()
{
	const int sf=m_pStage->GetCurFrameCount(), f=m_curPhaseFrame;
	if (m_curPhase==5 && m_curMode==1 && f==1) {
		const bool random=Rand(1)!=0;
		for (int i=0;i<16;++i) m_columns[i]=px(i*24)+(random?px(6)+original::Random()%px(12):px(12));
	}
	const int state=GengetsuPose();
	if (state==4) { m_curMode=-1; m_curPhaseFrame=0; return; }
	const bool fire=state==2, firing=state==3;
	const auto se=[this](int id) { m_pStage->m_bPlaySound[id]=true; };
	const auto aim=[this]() { return int(m_pStage->AimAngle(m_shotX,m_shotY,true)); };
	auto& bt=m_pStage->m_pEnemyBullet->SharedTemplate();
	if (m_curPhase==2) {
		if (!m_curMode) {
			if (fire) { Shoot(Ring,90,Rand(255),70,RedHeart,BackCloud); se(9); }
		} else if (fire) {
			// ReC98 gengetsu_1FAF7 (th04_main.asm:28218-28255):
			bt.shootType=Spread;
			bt.nWayUnitAngle=bt.deltaSpeed=8;
			m_angle=(aim()-64)&255;
		} else if (firing && !(sf&1)) {
			bt.bulletSpeed=float(8+Rand(63));
			bt.nWay=bt.nMulti=static_cast<unsigned char>(5+Rand(3));
			bt.shootAngle=float(m_angle&255);
			ShootShared(false,false);
			bt.shootAngle=float((128-m_angle)&255);
			ShootShared(false,false);
			m_angle=(m_angle+7)&255;
			se(9);
		}
	} else if (m_curPhase==3 && fire) {
		// MAIN:28289,28362. Both patterns set the shared limit on pose 2,
		// before firing. Crosses from the preceding volley still read it.
		m_pStage->m_pEnemyBullet->SetSpecialTurnsMax(m_curMode ? 1 : 4);
	} else if (m_curPhase==3 && firing) {
		if (!m_curMode && (sf&1)) {
			const int speed=42+Rand(63);
			RandomOrigin(-32);
			Shoot(Single,1,-32,speed,YellowCross,0,0,EBMT07_BOUNCE_X_Y,4);
			Shoot(Single,1,-96,42+Rand(63),YellowCross,0,0,EBMT07_BOUNCE_X_Y,4);
			if ((sf&15)==1) Shoot(AimedRing,32,-96,80,BlueDirectional);
			se(9);
		} else if (m_curMode==1) {
			if (sf&1) {
				Rand(63); // The original replaces the first speed draw after setting the origin.
				RandomOrigin(-26);
				const int speed=16+Rand(63);
				Shoot(Single,1,128,speed,YellowBall,0,0,Turn,1,-64);
				Shoot(Single,1,0,speed,YellowBall,0,0,Turn,1,64);
				se(9);
			}
			if (!(sf&3)) {
				const auto* c=m_pStage->m_pStageRes->m_palette+14*3;
				ENEMY_SHOOT_INFO shot{};
				shot.shootOrigX=px(32)+original::Random()%px(320);
				shot.shootOrigY=m_shotY;
				shot.shootType=AimedRing;
				shot.nWay=16;
				// TH04 gengetsu_1FC46 keeps BT_angle when the gather snapshots the template.
				shot.shootAngle=m_pStage->m_pEnemyBullet->TemplateAngle();
				shot.pelletPatnum=m_pStage->m_pEnemyBullet->TemplatePatnum();
				shot.bulletSpeed=64;
				shot.fromStageScript=true;
				m_pStage->m_pGatherEffect->AddEffect(shot.shootOrigX,shot.shootOrigY,px(64),2,c[0]/255.f,c[1]/255.f,c[2]/255.f,8,&shot);
			}
		}
	} else if (m_curPhase==4) {
		if (!m_curMode) {
			// ReC98 gengetsu_1FD30 (th04_main.asm:28446-28505):
			if (!state) {
				m_tplPat=RedHeart;
				bt.shootType=AimedSpread;
				bt.bulletMoveType=0; // BSM_NONE
				bt.nWayUnitAngle=bt.deltaSpeed=16;
				m_pStage->m_pEnemyBullet->SetTemplateAngle(0);
				bt.nWay=bt.nMulti=2;
			}
			if (state==1 && (f&15)==8) {
				m_tplSpawn=SpawnCloudForward;
				bt.bulletSpeed=16;
				for (int i=0;i<4;++i) {
					ShootShared(true,true); // _bullets_add_special_fixedspeed
					bt.bulletSpeed=float((int(bt.bulletSpeed)+20)&255);
				}
				se(15);
				bt.nWay=bt.nMulti=static_cast<unsigned char>(bt.nWay+2);
				bt.nWayUnitAngle=bt.deltaSpeed=float((int(bt.nWayUnitAngle)-2)&255);
			}
			if (fire) {
				bt.shootType=AimedStack;
				bt.nWay=bt.nMulti=8;
				bt.nWayUnitAngle=bt.deltaSpeed=10;
				bt.bulletSpeed=32;
				m_tplPat=BlueBall;
				m_pStage->m_pEnemyBullet->SetTemplateAngle(0);
			}
			if (firing && !(f&3)) {
				m_tplSpawn=SpawnCloudForward;
				ShootShared(false,false);
				se(15);
			}
		} else if (fire) {
			// ReC98 th04_main.asm:28542-28562: configure shared _bullet_template at frame 80;
			// TimeoutRings on sf%8==0 overwrites this same template so sf%8==4 inherits it.
			m_angle=aim(); m_count=1;
			bt.shootOrigX=m_shotX; bt.shootOrigY=m_shotY;
			bt.shootType=Spread; bt.nWay=bt.nMulti=1; bt.nWayUnitAngle=bt.deltaSpeed=6;
			bt.shootAngle=float(m_angle&255); bt.bulletSpeed=80;
			bt.fromStageScript=true;
			m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(m_angle));
		} else if (firing && !(sf&3)) {
			ShootShared(false,false);
			bt.nWay=bt.nMulti=static_cast<unsigned char>(bt.nWay+1);
			m_count=bt.nWay;
			se(9);
		}
	} else if (m_curPhase==5) {
		if (!m_curMode) {
			// ReC98 gengetsu_1FE6A (th04_main.asm:28598-28624):
			if (fire) {
				m_tplPat=BlueDirectional;
				bt.shootType=Spread;
				bt.nWay=bt.nMulti=5;
				bt.nWayUnitAngle=bt.deltaSpeed=11;
				m_pStage->m_pEnemyBullet->SetTemplateAngle(0);
				bt.bulletSpeed=90;
			} else if (firing && !(sf&1)) {
				m_tplSpawn=SpawnBullet16;
				ShootShared(false,false);
				bt.shootAngle=float((128-int(bt.shootAngle))&255);
				ShootShared(false,false);
				bt.shootAngle=float((120-int(bt.shootAngle))&255);
				m_pStage->m_pEnemyBullet->SetTemplateAngle(static_cast<unsigned char>(int(bt.shootAngle)));
				se(3);
			}
		} else {
			if (state==1) {
				Shoot(Spread,5,-64,127,WhiteOutline,0,24,0,0,0,true);
				m_angle=(aim()-48)&255;
				se(3);
			} else if (fire) {
				for (int slot=0;slot<TH04_THICKLASER_COUNT;++slot) {
					if (!m_pStage->m_pLaser->IsTh04ThickLaserActive(slot)) {
						m_pStage->m_pLaser->AddTh04ThickLaser(slot,m_shotX,m_curY,32,48,8,64,6);
						break;
					}
				}
			} else if (firing && !(sf&3)) {
				if (!(sf&7)) {
					m_tplSpawn=SpawnPellet;
					bt.shootAngle=float(m_angle&255);
					bt.shootType=Stack;
					bt.nWay=bt.nMulti=12;
					bt.bulletSpeed=32;
					bt.nWayUnitAngle=bt.deltaSpeed=8;
					m_angle=(m_angle+12)&255;
					ShootShared(false,false);
				}
				// ReC98 gengetsu_1FEDF (th04_main.asm:28748-28769):
				// Leaves BT_origin at the rightmost column (m_columns[15], 0) so a same-frame
				// TimeoutRings() fires from there.
				bt.bulletSpeed=128;
				bt.shootAngle=64;
				m_tplPat=WhiteOutline;
				m_tplSpawn=SpawnBullet16;
				bt.shootOrigY=0;
				bt.shootType=Single;
				bt.nWay=bt.nMulti=1;
				for (float x : m_columns) {
					bt.shootOrigX=x;
					ShootShared(false,true);
				}
				se(3);
			}
		}
	}
}

void CBossStageEx::GengetsuFinal()
{
	const int sf=m_pStage->GetCurFrameCount();
	if (TimedRage()) { // gengetsu_20195: random-origin timeout barrage
		m_curImage=(sf&1)?134:130;
		if (sf&3) return;
		const int pat=Rand(1)?0:BlueBall; // Inherits the previous cluster's patnum.
		RandomOrigin(-26);
		Shoot(Ring,32,Rand(255),100,pat);
	} else { // gengetsu_200B6: opposing spreads and mirrored, migrating clusters
		m_curImage=(sf&3)?130:134;
		if (sf&3) return;
		const int a=(sf&256)?-2*(sf&255):2*(sf&255);
		Shoot(Spread,8,a,56,0,0,9);
		Shoot(Spread,8,a+128,56,0,0,9);
		m_shotY=m_curY+Rand(511)-px(26);
		m_shotX=m_curX+px(m_clusterOffset);
		Shoot(Spread,3,m_clusterAngle,32,BlueBall,BackCloud,1);
		m_shotX=m_curX-px(m_clusterOffset);
		Shoot(Spread,3,-m_clusterAngle,32,BlueBall,BackCloud,1);
		m_clusterOffset=(m_clusterOffset==176)?16:m_clusterOffset+16;
		m_clusterAngle=(m_clusterAngle+11)&255;
	}
	m_pStage->m_bPlaySound[3]=true;
}

void CBossStageEx::StepGengetsu()
{
	const int f=m_curPhaseFrame;
	const int sf=m_pStage->GetCurFrameCount();
	switch (m_curPhase) {
	case 0:
		// ReC98 th04_main.asm:18121-18135: phase 0 frame 0 clears byte_259EF (bomb guard)
		// before calling mugetsu_186B9.
		if (m_curPhaseFrame==0) m_bombGuard=0;
		AdvanceDamage(); m_curHP=GengetsuHP;
		m_damageFifths=0;
		if (m_curPhaseFrame>128) {
			m_curPhaseEndHP=health::gengetsu[1];
			++m_curPhase; m_curPhaseFrame=0;
			m_pStage->m_bPlaySound[13]=true;
		}
		break;
	case 1:
		AdvanceDamage();
		if (m_curPhaseFrame>=64) { ++m_curPhase; m_curPhaseFrame=0; }
		break;
	case 2: case 3: case 4: case 5: {
		if (m_curMode>=0) GengetsuPattern();
		else {
			if (f==1) {
				m_targetX=(m_nModeChange&1)?std::clamp(m_pStage->TargetPosition(m_curX,m_curY).x,float(px(32)),float(px(352)))
					:float(px(64)+original::Random()%px(256));
				m_velX=int(m_targetX-m_curX)/64;
			}
			m_curX+=m_velX;
			m_waveAmplitude+=(f<=32)?2:-2;
			if (f>=64) {
				m_waveAmplitude=0;
				if (m_curPhase==2) ++m_nModeChange;
				m_curMode=m_nModeChange&1;
				if (m_curPhase!=2) ++m_nModeChange;
				m_curPhaseFrame=0;
			}
		}
		if (m_curMode>=0 && TimedRage()) TimeoutRings();
		const bool timeout=practice::AllowTimeout(m_nModeChange>=22);
		const bool hit=!timeout && AdvanceDamage();
		if (hit || timeout) {
			if (hit) ScoreBonus(100);
			const int explosion=(m_curPhase==2)?0:Horizontal;
			EndPhase(health::gengetsu[m_curPhase],explosion);
			m_curMode=-1; m_targetX=px(192);
		}
		break;
	}
	case 6: // gengetsu_1F9C5: 128-frame return to center.
		AdvanceDamage();
		if (m_curPhaseFrame==1) m_velX=(m_curX<px(192))?px(2):px(-2);
		if ((m_velX<0 && m_curX>=px(193)) || (m_velX>0 && m_curX<=px(192))) m_curX+=m_velX;
		m_waveAmplitude+=(m_curPhaseFrame<=64)?1:-1;
		if (m_curPhaseFrame>=128) {
			m_curX=px(192); m_waveAmplitude=0;
			++m_curPhase; m_curPhaseFrame=32;
		}
		break;
	case 7: // gengetsu_20050
		m_curImage=128;
		if (!(sf&7)) {
			const int angle=Rand(255);
			RandomOrigin(-26);
			Shoot(Ring,16,angle,16+Rand(63),BlueDirectional);
			m_pStage->m_bPlaySound[3]=true;
		}
		if (practice::AllowTimeout(f>=1500)) EndPhase(0,Vertical);
		else if (AdvanceDamage()) { ScoreBonus(100); EndPhase(0,Vertical); }
		if (m_curPhase==8) {
			m_curMode=-1; // MAIN:29402-29406, loc_205ED
			m_targetX=px(192);
			m_clusterOffset=16;
		}
		break;
	case 8:
		GengetsuFinal();
		if (AdvanceDamage() || practice::AllowTimeout(m_curPhaseFrame>=5000))
			StartDefeat(m_curHP<=0 && practice::BeforeTimeout(m_curPhaseFrame<5000));
		break;
	default: StepDefeat(); break;
	}
}

void CBossStageEx::StartDefeat(bool defeated)
{
	AddExplodeEffect(NW_SE,m_curX,m_curY);
	m_bSuccessDefeat=defeated;
	++m_curPhase;
	m_curPhaseFrame=0;
	m_curMode=0;
	m_pStage->m_curScrFade=100;
}

// TH04 boss.cpp:270-315 resumes the same boss_update after dialog_animate.
void CBossStageEx::FinishDefeatDialogue()
{
	if (!m_gengetsu) StartGengetsu();
	else m_pStage->m_pSummary->Run();
}

void CBossStageEx::StepDefeat()
{
	++m_curPhaseFrame;
	if (m_curPhase<0xfe) {
		if (m_curPhaseFrame==16) AddExplodeEffect(Vertical,m_curX,m_curY);
		if (m_curPhaseFrame==32) {
			// ReC98 th04_main.asm:18341,29456: independent big explosion only (ET_SW_NE / ET_HORIZONTAL).
			AddBigExplodeEffect(m_gengetsu?Horizontal:SW_NE,m_curX,m_curY);
			m_deathExplodeCenterX=m_curX;
			m_deathExplodeCenterY=m_curY;
			m_curPhase=0xfe; m_curPhaseFrame=0; m_curImage=4;
			m_pStage->m_bPlaySound[12]=true;
			for (int seat=0; seat<m_pStage->PlayerCount(); ++seat)
				m_pStage->Player(seat)->m_invulnerableTimeLeft=255;
			m_pStage->m_pEnemyBullet->m_noEnemyBullet = m_bSuccessDefeat;
			if (m_bSuccessDefeat) {
				ScoreBonus(200);
			}
		}
		return;
	}
	if (m_curPhase==0xfe) {
		original::RequestSlowdown(2);
		if (!(m_curPhaseFrame&7) && ++m_curImage>=12) {
			m_curPhase=0xff; m_curPhaseFrame=0;
			m_bDrawBoss=false;
			m_pStage->m_pChara->m_bBombDisabled=true;
			m_pStage->m_pLaser->ClearTh04ThickLasers();
		}
		return;
	}
	m_pStage->m_curScrFade=60;
	if (!m_defeatDialogue) {
		// ReC98 th04/main/boss/boss.cpp:248-250: both Mugetsu and Gengetsu defeat
		// accumulate stage_graze into total_graze before dialogue / boss swap.
		original::Stats().graze+=m_pStage->m_curNGraze;
		m_defeatDialogue=true;
		m_pStage->m_pStageRes->LoadBossFaces(m_gengetsu?2:1);
		m_pStage->m_pStageRes->ClearStagePatterns();
		m_pStage->m_pDialogue->Run();
		if (!m_pStage->m_pDialogue->IsRunning()) FinishDefeatDialogue();
		return;
	}
	if (m_curPhaseFrame==417) {
		// ReC98 th04/main/boss/boss.cpp:320-344 & th04_main.asm:1054-1068:
		// Extra clear calls end_extra() (KAJA_SONG_FADE(4) + palette_black_out(16)) at frame 416.
		m_pStage->m_pSummary->Stop();
		m_pStage->SetQuitPaletteBlackOut(STAGE_END_CLEAR,16,4);
	}
}

void CBossStageEx::Step()
{
	SnapshotBackground();
	m_lastX=m_curX; m_lastY=m_curY;
	// MAIN:10060 skips the normal foreground damage clear at 10125.
	// While waving, gengetsu_20202 also skips the hit test. Keep a hit
	// from the first return-to-center tick until the next normal draw.
	if (!m_gengetsu || !m_waveAmplitude) m_bHitThisFrame=false;
	m_HPLostThisFrame=0;
	StepExplodeEffect();
	if (m_pStage->m_bInCharaBomb) m_bombGuard=32;
	if (m_bombGuard) --m_bombGuard;
	m_shotX=m_curX+(m_gengetsu?px(-13):0);
	m_shotY=m_curY+px(m_gengetsu?-48:-10);
	SyncTemplateOriginAndPellet();
	// ReC98 th04_main.asm:18305-18369,29420-29485: Mugetsu and Gengetsu continue writing
	// boss homing coordinates through pre-explosion (including transition frame into 0xfe) when waveAmplitude==0.
	const bool publishHoming=m_curPhase<=(m_gengetsu?9:7);
	if (m_gengetsu) StepGengetsu(); else StepMugetsu();
	m_waveDrawAngle=m_waveAngle;
	if (m_waveAmplitude) m_waveAngle=(m_waveAngle+4)&255;
	StepHPGauge((std::max)(0,m_curHP),m_gengetsu?GengetsuHP:MugetsuHP);
	if (publishHoming && !m_waveAmplitude) {
		m_pStage->m_bHomingEnemyExist=true;
		m_pStage->m_homingEnemyX=m_curX;
		m_pStage->m_homingEnemyY=m_curY;
	}
}

void CBossStageEx::DrawCel(int pat,float left,float top,bool wave,bool flash,float scale)
{
	auto* image=m_pStage->m_pStageRes->m_patternArray.LoadedImage(pat);
	if (!image) return;
	if (!wave) {
		if (flash) m_pStage->m_pStageRes->DrawEnemyHitAt(image,left,top,true);
		else if (scale==1) image->Draw(left,top);
		else image->Draw(left,top+(scale-1)*image->m_height,1,scale);
		return;
	}
	const auto pow2=[](int n) { int p=1; while (p<n) p*=2; return p; };
	const float u=float(image->m_width)/pow2(image->m_width), dv=1.f/pow2(image->m_height);
#ifdef TH04_DETAIL_AUDIT
	detail_audit::image(image,left,top,4);
	detail_audit::emit(13,m_waveAmplitude,m_waveDrawAngle,80-m_waveAmplitude);
#endif
	const int wavelength=80-m_waveAmplitude;
	const auto* game=CGame::s_pCurGame;
	glMatrixMode(GL_PROJECTION); glPushMatrix(); glLoadIdentity();
	gluOrtho2D(0,game->m_windowWidth,0,game->m_windowHeight);
	glMatrixMode(GL_MODELVIEW); glPushMatrix(); glLoadIdentity();
	glEnable(GL_TEXTURE_2D); glBindTexture(GL_TEXTURE_2D,image->GetTexID());
	glTexEnvf(GL_TEXTURE_ENV,GL_TEXTURE_ENV_MODE,GL_MODULATE);
	glEnable(GL_BLEND); glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);
	glDisable(GL_DEPTH_TEST); glColor4f(1,1,1,1);
	glBegin(GL_QUADS);
	for (int row=0;row<image->m_height;++row) {
		// ReC98 libs/master.lib/super_wave_put.asm:84-94 + sin7[data].asm:
		// phase = ((row * 256) / len + ph) & 255; offset = (SinTable7[phase] * (signed char)amp) >> 7.
		const unsigned char phase=static_cast<unsigned char>(((row*256)/wavelength+m_waveDrawAngle)&255);
		const int dx=(static_cast<int>(SinTable7[phase])*static_cast<int>(static_cast<signed char>(m_waveAmplitude)))>>7;
		const float x=left+float(dx);
		const float y=game->m_gameWindow.m_height-top-row;
		const float v=(image->m_height-1-row)*dv;
		glTexCoord2f(0,v+dv); glVertex2f(x,y);
		glTexCoord2f(u,v+dv); glVertex2f(x+image->m_width,y);
		glTexCoord2f(u,v); glVertex2f(x+image->m_width,y-1);
		glTexCoord2f(0,v); glVertex2f(x,y-1);
	}
	glEnd();
	glPopMatrix(); glMatrixMode(GL_PROJECTION); glPopMatrix();
}

void CBossStageEx::DrawBoss()
{
	web::graphics::Motion body(this,m_curX,m_curY);
	if (!m_curImage || m_curPhase>=0xff) return;
	const float x=m_pStage->m_playAreaUpperLeftX+(int(m_curX)>>4);
	const float y=m_pStage->m_playAreaUpperLeftY+(int(m_curY)>>4)-48;
	if (m_curPhase==0xfe) {
		const float left=x-(m_gengetsu?48.f:32.f);
		DrawCel(m_curImage,left,y,false,false,m_gengetsu?3.f:2.f);
		return;
	}
	if (m_gengetsu && m_waveAmplitude!=0) {
		DrawCel(m_curImage,x-48,y,true,false);
		DrawCel(m_curImage+1,x,y,true,false);
		return;
	}
	// ReC98 th04_main.asm:7555-7578, 10085-10126: toggle flash parity and clear
	// _boss_damage_this_frame inside fg_render so repeated draws do not re-flash.
	const bool hadHit=m_bHitThisFrame;
	bool flash=false;
	if (hadHit) {
		m_flash=!m_flash;
		flash=!m_flash;
		m_bHitThisFrame=false;
	}
	if (m_gengetsu) {
		DrawCel(m_curImage,x-48,y,false,flash);
		DrawCel(m_curImage+1,x,y,false,flash);
	} else DrawCel(m_curImage,x-32,y,false,flash);
	if (!hadHit && (m_bombGuard&1)) {
		DrawCel(136,x-47,y,false,false);
		DrawCel(137,x+1,y,false,false);
	}
}

void CBossStageEx::DrawPostLaserForeground()
{
	// ReC98 th04_main.asm:10143-10184 (@gengetsu_fg_render): drawn after thick lasers,
	// before enemies/shots/player, using signed integer pixel X (x / 16).
	if (!m_gengetsu || m_curPhase!=5 || m_curMode!=1 || m_curPhaseFrame<32 || m_curPhaseFrame>=96) return;
	auto& res=*m_pStage->m_pStageRes;
	const auto* rgb=res.m_palette+((CGame::GVar().m_options.reduceFlashes || (m_pStage->GetCurFrameCount()&1))?9:15)*3;
	for (float x : m_columns)
		res.DrawWarningColumn(int(x)/16,0,rgb);
}

void CBossStageEx::DrawSpecialBullet()
{
}

void CBossStageEx::DrawBackground()
{
	auto& res=*m_pStage->m_pStageRes;
	if (m_backgroundPhase==0 || m_backgroundPhase>=0xfe || (m_backgroundPhase==1 && m_backgroundFrame<32)) {
		m_pStage->m_pBackground->Draw();
	} else {
		// mugetsu_gengetsu_backdrop_colorfill: fill the bottom 176 rows with
		// the stage's palette entry 1; the CDG starts at the playfield origin.
		const auto* rgb=res.m_palette+3;
		res.ClearPlayArea(rgb[0]/255.f,rgb[1]/255.f,rgb[2]/255.f);
		if (res.m_extraBackdrop) res.m_extraBackdrop->Draw(float(m_pStage->m_playAreaUpperLeftX),float(m_pStage->m_playAreaUpperLeftY));
	}
	if (m_backgroundPhase==1) {
		auto* bb=m_gengetsu?res.m_gengetsuBB:res.m_pStageBB;
#ifdef TH04_DETAIL_AUDIT
		detail_audit::emit(12,m_backgroundFrame/4,15);
#endif
		const auto* white=res.m_palette+15*3;
		if (bb) res.DrawPlayAreaMask(bb->GetMaskPtr(std::clamp(m_backgroundFrame/4,0,15)),
			white[0]/255.f,white[1]/255.f,white[2]/255.f);
	}
}

void CBossStageEx::DrawStatistics()
{
	m_pStage->m_pStageRes->DrawEnemyGauge(m_lastDrawnHP);
}

practice::PhaseTimeout CBossStageEx::GetPhaseTimeout() const
{
	using practice::PhaseTimeout;
	if (m_gengetsu) {
		if (m_curPhase>=2 && m_curPhase<=5) return PhaseTimeout::WithCycles(PhaseTimeout::Frames(22*208,m_nModeChange*208+m_curPhaseFrame+(m_curMode<0?144:0),true),22-m_nModeChange);
		if (m_curPhase==7) return PhaseTimeout::Frames(1500,m_curPhaseFrame);
		if (m_curPhase==8) return PhaseTimeout::Frames(5000,m_curPhaseFrame);
	} else {
		if (m_curPhase==2) return PhaseTimeout::WithCycles(PhaseTimeout::Frames((36-m_nModeChange)*128,m_curPhaseFrame,true),36-m_nModeChange);
		if (m_curPhase==6) return PhaseTimeout::Frames(4000,m_curPhaseFrame);
	}
	return {};
}

}
