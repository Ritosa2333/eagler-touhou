#include ".\laser.h"
#include "../Stage.h"
#include "../Boss/Boss.h"
#include "../Chara/Chara.h"
#include "../EnemyBullet/EnemyBullet.h"
#include <string.h>

namespace th5w{

CLaser::CLaser(CStage *pStage)
{
	m_pStage=pStage;
	Initialize();
}

CLaser::~CLaser(void)
{
}

void CLaser::Initialize()
{
	memset(m_laser,0,sizeof(m_laser));
	memset(m_th04Laser,0,sizeof(m_th04Laser));
}

void CLaser::AddTh04ThickLaser(int /*slot*/, float origX, float origY, int lineFrames, int staticFrames,
							   unsigned char colOutline, int radiusMax, int radiusSpeed)
{
	// ReC98 th04_main.asm:13446-13477 (sub_15DBD): allocate first free slot; no-op if full.
	for (int i = 0; i < TH04_THICKLASER_COUNT; i++)
	{
		if (m_th04Laser[i].flag != TH04_TF_FREE) continue;
		auto &l = m_th04Laser[i];
		web::graphics::Forget(&l);
		l.flag = TH04_TF_LINE;
		l.origX = origX;
		l.origY = origY;
		l.curFlagFrame = 0;
		l.lineFrames = lineFrames;
		l.staticFrames = staticFrames;
		l.colOutline = colOutline;
		l.radiusMax = radiusMax > 1 ? radiusMax : 1;
		l.radiusCur = 1;
		l.radiusSpeed = radiusSpeed > 0 ? radiusSpeed : 1;
		m_pStage->m_bPlaySound[5] = true;
		return;
	}
}

void CLaser::SetTh04ThickLaserOrigin(int slot, float origX, float origY)
{
	if (slot < 0 || slot >= TH04_THICKLASER_COUNT) return;
	m_th04Laser[slot].origX = origX;
	m_th04Laser[slot].origY = origY;
}

void CLaser::ClearTh04ThickLasers()
{
	memset(m_th04Laser, 0, sizeof(m_th04Laser));
}

bool CLaser::IsTh04ThickLaserActive(int slot) const
{
	if (slot < 0 || slot >= TH04_THICKLASER_COUNT) return false;
	return m_th04Laser[slot].flag != TH04_TF_FREE;
}

void CLaser::AddLaserFixed(int laserIdx,float srcX,float srcY,float color[3],float expectedWidth,float angle,
						   int ageThres,int shootAgeThres)
{
	if (m_laser[laserIdx].mode!=LASER_MODE_NONE)
		return;

#ifdef TH05_BROWSER_TESTS
	original::AuditSpecialShot(0,0);
#endif
	web::graphics::Forget(&m_laser[laserIdx]);
	web::graphics::Forget(&m_laser[laserIdx].lenUpper);
	m_laser[laserIdx].mode=LASER_MODE_WAIT_TO_GROW;
	m_laser[laserIdx].srcX=srcX;
	m_laser[laserIdx].srcY=srcY;
	m_laser[laserIdx].lenLower=16.0f*16.0f;
	m_laser[laserIdx].lenUpper=550.0f*16.0f;
	m_laser[laserIdx].age=0;
	m_laser[laserIdx].ageThres=ageThres;
	m_laser[laserIdx].shootAgeThres=shootAgeThres;
	m_laser[laserIdx].color[0]=color[0];
	m_laser[laserIdx].color[1]=color[1];
	m_laser[laserIdx].color[2]=color[2];
	m_laser[laserIdx].width=1;
	m_laser[laserIdx].expectedWidth=expectedWidth;
	m_laser[laserIdx].angle=angle;
	m_pStage->m_bPlaySound[5]=true;
}

void CLaser::AddLaserShootOut(float srcX,float srcY,float color[3],float angle,int ageThres,float speed)
{
	for (int i=0;i<LASER_N_RECORD;i++)
		if (m_laser[i].mode==LASER_MODE_NONE)
		{
			web::graphics::Forget(&m_laser[i]);
			web::graphics::Forget(&m_laser[i].lenUpper);
			m_laser[i].mode=LASER_MODE_SHOOT_OUT;
			m_laser[i].lenLower=16.0f*16.0f;
			m_laser[i].lenUpper=16.0f*16.0f;
			m_laser[i].age=0;
			m_laser[i].ageThres=ageThres;
			m_laser[i].color[0]=color[0];
			m_laser[i].color[1]=color[1];
			m_laser[i].color[2]=color[2];
			m_laser[i].speed=m_pStage->AdjustSpeedBasedOnPlayerPerformance(speed);

#ifdef TH05_BROWSER_TESTS
	original::AuditSpecialShot(0,int(m_laser[i].speed));
#endif
			m_laser[i].expectedWidth=6;
			m_laser[i].width=6;
			m_laser[i].angle=angle;
			m_laser[i].srcX=(float)(srcX+cos(angle/256.0f*2*PI)*16.0f*8.0f);
			m_laser[i].srcY=(float)(srcY+sin(angle/256.0f*2*PI)*16.0f*8.0f);
   if(original::MotionEnabled()){
    m_laser[i].angle=float(int(angle)&255);
    m_laser[i].srcX=srcX+float(original::math::X(int(angle),128));
    m_laser[i].srcY=srcY+float(original::math::Y(int(angle),128));
   }
			m_pStage->m_bPlaySound[5]=true;
			break;
		}
}

void CLaser::StartGrow(int laserIdx)
{
	if (m_laser[laserIdx].mode==LASER_MODE_WAIT_TO_GROW)
	{
		m_laser[laserIdx].mode=LASER_MODE_GROW;
		m_pStage->m_bPlaySound[6]=true;
	}
}

void CLaser::SetMode(int laserIdx,unsigned char newMode)
{
	m_laser[laserIdx].mode=newMode;
}

void CLaser::RemoveLaser(int laserIdx)
{
	if (m_laser[laserIdx].mode==LASER_MODE_PRESENT)
	{
		m_laser[laserIdx].mode=LASER_MODE_SHRINK;
		return;
	}
	if (m_laser[laserIdx].mode==LASER_MODE_SHOOT_OUT)
	{
		m_laser[laserIdx].mode=LASER_MODE_SHOOT_OUT_END;
		return;
	}
	if (m_laser[laserIdx].mode==LASER_MODE_WAIT_TO_GROW||m_laser[laserIdx].mode==LASER_MODE_GROW
		||m_laser[laserIdx].mode==LASER_MODE_SHRINK_AND_WAIT_TO_GROW)
		m_laser[laserIdx].mode=LASER_MODE_NONE;
}

void CLaser::TestCrash(int laserIdx)
{
 if(original::MotionEnabled()){
  const auto& laser=m_laser[laserIdx];
  int length=int(laser.lenUpper);
  do{
   const int testX=int(laser.srcX)+original::math::X(int(laser.angle),length);
   const int testY=int(laser.srcY)+original::math::Y(int(laser.angle),length);
   m_pStage->m_collisionOverlay.Square(testX, testY, -96 + 1, 96);
   for(int seat=0;seat<m_pStage->PlayerCount();++seat){
    if (!m_pStage->Alive(seat)) continue;
    auto* p=m_pStage->Player(seat);
    const int x=int(p->GetCurX()),y=int(p->GetCurY());
    if(testX>=x-96&&testX<x+96&&testY>=y-96&&testY<y+96)p->m_bMiss=true;
   }
   length-=256;
  }while(length>=int(laser.lenLower));
  return;
 }
	for (float len=m_laser[laserIdx].lenUpper;len>=m_laser[laserIdx].lenLower;len-=16.0f*16.0f)
	{
		float testX=m_laser[laserIdx].srcX+(float)cos(m_laser[laserIdx].angle/256.0f*2*PI)*len;
		float testY=m_laser[laserIdx].srcY+(float)sin(m_laser[laserIdx].angle/256.0f*2*PI)*len;
		//PC98 ver uses 6.0f*16.0f as crash area
		//this makes it possible for the player to go through the laser at certain positions.
		//(adjacent centers are 16.0f*16.0f away. which is larger than 2*6.0f*16.0f)
		m_pStage->m_collisionOverlay.Square(int(testX), int(testY), -128, 128);
		for (int seat=0; seat<m_pStage->PlayerCount(); ++seat) {
			if (!m_pStage->Alive(seat)) continue;
			auto* p=m_pStage->Player(seat);
			if (p->TestCrash(testX,testY,128,128)) p->m_bMiss=true;
		}
	}
}

void CLaser::Step()
{
	for (int i=0;i<LASER_N_RECORD;i++)
		if (m_laser[i].mode!=LASER_MODE_NONE)
		{
			if (m_pStage->m_pEnemyBullet->GetClearBulletTimeLeft()!=0||
				m_pStage->m_pEnemyBullet->m_noEnemyBullet)
			{
				if (m_laser[i].mode==LASER_MODE_SHOOT_OUT)
				{
					m_laser[i].mode=LASER_MODE_SHOOT_OUT_END;
					m_laser[i].speed=original::MotionEnabled()?float(int(m_laser[i].speed)/2):m_laser[i].speed/2.0f;
				}
			}
			switch(m_laser[i].mode)
			{
			case LASER_MODE_SHOOT_OUT:
				if (m_laser[i].lenLower<550.0f*16.0f)			//not bug! 
					m_laser[i].lenUpper+=m_laser[i].speed;
				if (m_laser[i].age>=m_laser[i].ageThres)
					m_laser[i].lenLower+=m_laser[i].speed;
				TestCrash(i);
				break;
			case LASER_MODE_WAIT_TO_GROW:
				if (m_laser[i].ageThres>0&&m_laser[i].age>=m_laser[i].ageThres)
				{
					m_laser[i].mode=LASER_MODE_GROW;
					m_pStage->m_bPlaySound[6]=true;
				}
				break;
			case LASER_MODE_GROW:
				if (m_laser[i].age%2!=0)
					m_laser[i].width+=2;
				if (m_laser[i].width>=m_laser[i].expectedWidth)
					m_laser[i].mode=LASER_MODE_PRESENT;
			    break;
			case LASER_MODE_PRESENT:
				TestCrash(i);
				if (m_laser[i].shootAgeThres>0&&m_laser[i].age>=m_laser[i].shootAgeThres)
					m_laser[i].mode=LASER_MODE_SHRINK;
			    break;
			case LASER_MODE_SHRINK:
				if (m_laser[i].age%2!=0)
					m_laser[i].width-=2;
				if (m_laser[i].width<1)
					m_laser[i].mode=LASER_MODE_NONE;
				break;
			case LASER_MODE_SHRINK_AND_WAIT_TO_GROW:
				if (m_laser[i].age%2!=0)
					m_laser[i].width-=2;
				if (m_laser[i].width<=1)
				{
					m_laser[i].mode=LASER_MODE_WAIT_TO_GROW;
					m_laser[i].age=0;
				}
				break;
			case LASER_MODE_SHOOT_OUT_END:
				if (m_laser[i].lenLower<550.0f*16.0f)			//not bug! 
					m_laser[i].lenUpper+=m_laser[i].speed;
				if (m_laser[i].age>=m_laser[i].ageThres)
					m_laser[i].lenLower+=m_laser[i].speed;
				m_laser[i].width+=2;
				if (m_laser[i].width>=28)
					m_laser[i].mode=LASER_MODE_NONE;
			    break;
			}
			m_laser[i].age++;
			if (!original::MotionEnabled()&&m_laser[i].lenLower>=550.0f*16.0f)
				m_laser[i].mode=LASER_MODE_NONE;
		}
}

// ReC98 th04_main.asm:13484-13591 (sub_15DE8), called at the end of boss_update.
void CLaser::StepTh04ThickLasers()
{
	for (int i = 0; i < TH04_THICKLASER_COUNT; i++)
	{
		auto &l = m_th04Laser[i];
		if (l.flag == TH04_TF_FREE) continue;
		if (l.flag == TH04_TF_LINE)
		{
			if (l.curFlagFrame >= l.lineFrames)
			{
				l.flag = TH04_TF_GROW;
				l.curFlagFrame = 0;
				m_pStage->m_bPlaySound[6] = true;
			}
		}
		else if (l.flag == TH04_TF_GROW)
		{
			l.radiusCur += l.radiusSpeed;
			if (l.radiusCur >= l.radiusMax)
			{
				l.flag = TH04_TF_STATIC;
				l.curFlagFrame = 0;
				l.radiusCur = l.radiusMax;
			}
		}
		else if (l.flag == TH04_TF_STATIC)
		{
			if (l.curFlagFrame >= l.staticFrames)
			{
				l.flag = TH04_TF_SHRINK;
				l.curFlagFrame = 0;
			}
		}
		else if (l.flag == TH04_TF_SHRINK)
		{
			l.radiusCur -= l.radiusSpeed;
			if (l.radiusCur <= 1)
			{
				l.flag = TH04_TF_FREE;
			}
		}
		l.curFlagFrame++;
		if (l.flag > TH04_TF_LINE)
		{
			// Unconditionally set m_bMiss on overlap; CChara::Step decrements invincibility first.
			const int count=m_pStage->PlayerCount();
			const int ox = (int)l.origX;
			const int oy = (int)l.origY;
			const int topY = oy + (l.radiusCur << 3);
			int inset = l.radiusCur << 2;
			if (inset >= (16 << 4)) inset = (16 << 4);
			const int halfX = (l.radiusCur << 4) - inset;
			m_pStage->m_collisionOverlay.Bounds(ox - halfX, topY, ox + halfX, 368 * 16, &l);
			for (int seat=0; seat<count; ++seat) {
				if (!m_pStage->Alive(seat)) continue;
				auto* p=m_pStage->Player(seat);
				const int px=int(p->GetCurX()), py=int(p->GetCurY());
				if (topY<=py && ox-halfX<=px && ox+halfX>=px) p->m_bMiss=true;
			}
		}
	}
}

// Native rendering frees a ray after clipping its inner polygon. Keep this
// state change in the simulation so skipped rendering cannot change which slots are free.
void CLaser::FinishFrame()
{
 if(!original::MotionEnabled())return;
 struct Point{int x,y;};
 for(auto& laser:m_laser){
  if(!laser.mode||laser.mode==LASER_MODE_SHOOT_OUT_END)continue;
  int width=int(laser.width);if(width>=3)width-=width>=5?4:2;if(width<=1)continue;
  const int angle=int(laser.angle),half=width*8;
  const int ox=int(laser.srcX)+32*16,oy=int(laser.srcY)+16*16;
  const int leftX=ox+original::math::X(angle-64,half),leftY=oy+original::math::Y(angle-64,half);
  const int dx=ox+original::math::X(angle+64,half)-leftX,dy=oy+original::math::Y(angle+64,half)-leftY;
  const int sx=leftX+original::math::X(angle,int(laser.lenLower)),sy=leftY+original::math::Y(angle,int(laser.lenLower));
  const int ex=leftX+original::math::X(angle,int(laser.lenUpper)),ey=leftY+original::math::Y(angle,int(laser.lenUpper));
  Point p[8]={{sx>>4,sy>>4},{(sx+dx)>>4,(sy+dy)>>4},{(ex+dx)>>4,(ey+dy)>>4},{ex>>4,ey>>4}};
  int count=4;
  // master.lib clips the Y band in reverse order, then the X band forward.
  for(int axis=1;axis>=0&&count;--axis){
   Point out[8];int used=0;Point prev=axis?p[0]:p[count-1];
   const int lo=axis?16:32,hi=axis?383:415;
   for(int k=0;k<count;k++){
    const Point cur=p[axis?count-1-k:k];
    if(axis&&cur.x==prev.x&&cur.y==prev.y){prev=cur;continue;}
    const int a=axis?cur.y:cur.x,b=axis?prev.y:prev.x;
    const int ca=a<lo?-1:a>hi?1:0,cb=b<lo?-1:b>hi?1:0;
    if(ca!=cb){
     if(cb){const int bound=cb<0?lo:hi;if(bound!=a){Point q=cur;if(axis){q.y=bound;q.x+=(bound-a)*(prev.x-cur.x)/(b-a);}else{q.x=bound;q.y+=(bound-a)*(prev.y-cur.y)/(b-a);}out[used++]=q;}}
     if(ca){const int bound=ca<0?lo:hi;if(bound!=b){Point q=cur;if(axis){q.y=bound;q.x+=(bound-a)*(prev.x-cur.x)/(b-a);}else{q.x=bound;q.y+=(bound-a)*(prev.y-cur.y)/(b-a);}out[used++]=q;}}
    }
    if(!ca)out[used++]=cur;prev=cur;
   }
   count=used;for(int k=0;k<count;k++)p[k]=out[axis?count-1-k:k];
  }
  if(!count)laser.mode=LASER_MODE_NONE;
 }
}

void CLaser::Draw()
{
	for (int i=0;i<LASER_N_RECORD;i++)
	{
		if (m_laser[i].mode==LASER_MODE_NONE)
			continue;
		if (m_laser[i].mode!=LASER_MODE_SHOOT_OUT_END)
		{
			float srcX=m_laser[i].srcX+(float)cos(m_laser[i].angle/256.0f*2*PI)*m_laser[i].lenLower;
			float srcY=m_laser[i].srcY+(float)sin(m_laser[i].angle/256.0f*2*PI)*m_laser[i].lenLower;
			float tarX=m_laser[i].srcX+(float)cos(m_laser[i].angle/256.0f*2*PI)*m_laser[i].lenUpper;
			float tarY=m_laser[i].srcY+(float)sin(m_laser[i].angle/256.0f*2*PI)*m_laser[i].lenUpper;
			web::graphics::Motion start(&m_laser[i],srcX,srcY,false);
			web::graphics::Track(&m_laser[i].lenUpper,tarX,tarY,false);
			float cRadius=m_laser[i].width;
			if (cRadius<2)
				cRadius=2;
			float tWidth=m_laser[i].width;
			if (m_laser[i].width>=3)
			{
				if (m_laser[i].lenLower<=16.0f*16.0f)
				{
					m_pStage->m_pStageRes->DrawCircle(srcX,srcY,cRadius*16.0f,
										 m_laser[i].color[0],m_laser[i].color[1],m_laser[i].color[2],true);
					cRadius-=2;
				}
				if (m_laser[i].lenUpper>=2.0f*16.0f)
				{
					m_pStage->m_pStageRes->DrawLine(srcX,srcY,tarX,tarY,
									   m_laser[i].color[0],m_laser[i].color[1],m_laser[i].color[2],
									   m_laser[i].width,&m_laser[i].lenUpper);
				}
				if (tWidth>=5)
					tWidth-=4;
				else
					tWidth-=2;
			}
			if (m_laser[i].lenLower<=16.0f*16.0f)
				m_pStage->m_pStageRes->DrawCircle(srcX,srcY,cRadius*16.0f,1,1,1,true);
			m_pStage->m_pStageRes->DrawLine(srcX,srcY,tarX,tarY,1,1,1,tWidth,&m_laser[i].lenUpper);
		}
		else
		{
			float origX[]={m_laser[i].srcX+(float)cos((m_laser[i].angle+64.0f)/256.0f*2*PI)*m_laser[i].width*16.0f/2,
						   m_laser[i].srcX-(float)cos((m_laser[i].angle+64.0f)/256.0f*2*PI)*m_laser[i].width*16.0f/2};
			float origY[]={m_laser[i].srcY+(float)sin((m_laser[i].angle+64.0f)/256.0f*2*PI)*m_laser[i].width*16.0f/2,
						   m_laser[i].srcY-(float)sin((m_laser[i].angle+64.0f)/256.0f*2*PI)*m_laser[i].width*16.0f/2};
			float srcX_0=origX[0]+(float)cos(m_laser[i].angle/256.0f*2*PI)*m_laser[i].lenLower;
			float srcY_0=origY[0]+(float)sin(m_laser[i].angle/256.0f*2*PI)*m_laser[i].lenLower;
			float tarX_0=origX[0]+(float)cos(m_laser[i].angle/256.0f*2*PI)*m_laser[i].lenUpper;
			float tarY_0=origY[0]+(float)sin(m_laser[i].angle/256.0f*2*PI)*m_laser[i].lenUpper;
			float srcX_1=origX[1]+(float)cos(m_laser[i].angle/256.0f*2*PI)*m_laser[i].lenLower;
			float srcY_1=origY[1]+(float)sin(m_laser[i].angle/256.0f*2*PI)*m_laser[i].lenLower;
			float tarX_1=origX[1]+(float)cos(m_laser[i].angle/256.0f*2*PI)*m_laser[i].lenUpper;
			float tarY_1=origY[1]+(float)sin(m_laser[i].angle/256.0f*2*PI)*m_laser[i].lenUpper;
			web::graphics::Motion start(&m_laser[i],(srcX_0+srcX_1)/2,(srcY_0+srcY_1)/2,false);
			web::graphics::Track(&m_laser[i].lenUpper,(tarX_0+tarX_1)/2,(tarY_0+tarY_1)/2,false);
			m_pStage->m_pStageRes->DrawLine(srcX_0,srcY_0,tarX_0,tarY_0,1,1,1,1,&m_laser[i].lenUpper);
			m_pStage->m_pStageRes->DrawLine(srcX_1,srcY_1,tarX_1,tarY_1,1,1,1,1,&m_laser[i].lenUpper);
		}
	}

}

void CLaser::DrawTh04ThickLasers()
{
	// ReC98 th04_main.asm:3131-3296 (sub_E2C3)
	for (int i = 0; i < TH04_THICKLASER_COUNT; i++)
	{
		const auto &l = m_th04Laser[i];
		if (l.flag == TH04_TF_FREE) continue;
		web::graphics::Motion beam(&l,l.origX,l.origY);
		const int cxPx = ((int)l.origX) >> 4;
		const int oyPx = ((int)l.origY) >> 4;
		const float cx = (float)cxPx * 16.0f;
		if (l.flag == TH04_TF_LINE)
		{
			const unsigned char *w = m_pStage->m_pStageRes->m_palette + 15 * 3;
			m_pStage->m_pStageRes->DrawWarningColumn(cxPx,oyPx,w);
			continue;
		}
		const int r = l.radiusCur;
		const int capYPx = oyPx + r;
		const float capY = (float)capYPx * 16.0f;
		const float rectH = (float)(368 - capYPx) * 16.0f;
		int d = r / 4;
		if (d > 16) d = 16;
		const int halfD = d / 2;
		// grcg_boxfill includes both endpoints. DrawRectangle takes a span in subpixels.
		constexpr float onePixel = 16.0f;

		const unsigned char c0 = l.colOutline & 15;
		const unsigned char c1 = (l.colOutline + 1) & 15;
		const unsigned char *p0 = m_pStage->m_pStageRes->m_palette + c0 * 3;
		const unsigned char *p1 = m_pStage->m_pStageRes->m_palette + c1 * 3;
		const unsigned char *pw = m_pStage->m_pStageRes->m_palette + 15 * 3;

		if (halfD != 0)
		{
			const float rad = (float)r * 16.0f;
			m_pStage->m_pStageRes->DrawCircle(cx, capY, rad, p0[0] / 255.0f, p0[1] / 255.0f, p0[2] / 255.0f, true);
			if (rectH > 0)
				m_pStage->m_pStageRes->DrawRectangle(cx - rad, capY, rad * 2.0f + onePixel, rectH,
					p0[0] / 255.0f, p0[1] / 255.0f, p0[2] / 255.0f, true, 1.0f);
		}
		if (d != 0)
		{
			const float rad = (float)(r - halfD) * 16.0f;
			m_pStage->m_pStageRes->DrawCircle(cx, capY, rad, p1[0] / 255.0f, p1[1] / 255.0f, p1[2] / 255.0f, true);
			if (rectH > 0)
				m_pStage->m_pStageRes->DrawRectangle(cx - rad, capY, rad * 2.0f + onePixel, rectH,
					p1[0] / 255.0f, p1[1] / 255.0f, p1[2] / 255.0f, true, 1.0f);
		}
		{
			const float rad = (float)(r - d) * 16.0f;
			m_pStage->m_pStageRes->DrawCircle(cx, capY, rad, pw[0] / 255.0f, pw[1] / 255.0f, pw[2] / 255.0f, true);
			if (rectH > 0)
				m_pStage->m_pStageRes->DrawRectangle(cx - rad, capY, rad * 2.0f + onePixel, rectH,
					pw[0] / 255.0f, pw[1] / 255.0f, pw[2] / 255.0f, true, 1.0f);
		}
	}
}

}













