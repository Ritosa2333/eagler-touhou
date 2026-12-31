#include ".\circle.h"
#include "../Stage.h"
#include "../../Game.h"
#include <string.h>
#include <math.h>
#ifndef PI
#define PI 3.1415926535897932384626433832795
#endif

namespace th5w{

CCircle::CCircle(CStage *pStage)
{
	m_pStage=pStage;
	Initialize();
}

CCircle::~CCircle(void)
{
}

void CCircle::Initialize()
{
	memset(m_circle,0,sizeof(m_circle));
	SetPaletteColor(13); // MAIN:8479, shared until a bomb or boss overwrites it.
}

void CCircle::SetPaletteColor(int index)
{
	const auto* color=m_pStage->m_pStageRes->m_palette+3*index;
	for (int c=0;c<3;++c)
		m_color[c]=CStageResource::Palette4To8(color[c]>>4)/255.f;
}

void CCircle::AddCircle(float ctrX,float ctrY,float colorR,float colorG,float colorB,bool bExpanding)
{
	m_color[0]=colorR; m_color[1]=colorG; m_color[2]=colorB;
	AddCircle(ctrX,ctrY,bExpanding);
}

void CCircle::AddCircle(float ctrX,float ctrY,bool bExpanding)
{
	for (int i=0;i<CIRCLE_N_RECORD;i++)
		if (m_circle[i].flag==0)
		{
			m_circle[i].flag=1;
			m_circle[i].age=0;
			m_circle[i].ctrX=ctrX;
			m_circle[i].ctrY=ctrY;
			if (bExpanding)
			{
				m_circle[i].radius=4*16;
				m_circle[i].deltaRadius=8*16;
			}
			else
			{
				m_circle[i].radius=132*16;
				m_circle[i].deltaRadius=-8*16;

			}
			break;
		}
}

void CCircle::Step()
{
	for (int i=0;i<CIRCLE_N_RECORD;i++)
	{
		if (m_circle[i].flag!=1)
		{
			m_circle[i].flag=0;
			continue;
		}
		m_circle[i].radius+=m_circle[i].deltaRadius;
		m_circle[i].age++;
		if (m_circle[i].age>16)
			m_circle[i].flag=2;
	}
}

void CCircle::DrawRing(float x,float y,float radius,float r,float g,float b)
{
	int dx=int(radius)/16, dy=0, error=dx;
	if (dx<=0) return;
	const int cx=int(x)/16, cy=int(y)/16;
	const int left=m_pStage->m_playAreaUpperLeftX;
	const int bottom=CGame::s_pCurGame->m_gameWindow.m_height-m_pStage->m_playAreaUpperLeftY;
	glMatrixMode(GL_PROJECTION); glPushMatrix(); glLoadIdentity();
	gluOrtho2D(0,CGame::s_pCurGame->m_windowWidth,0,CGame::s_pCurGame->m_windowHeight);
	glMatrixMode(GL_MODELVIEW); glPushMatrix(); glLoadIdentity();
	glDisable(GL_TEXTURE_2D); glDisable(GL_BLEND); glDisable(GL_DEPTH_TEST);
	glColor4f(r,g,b,1); glBegin(GL_POINTS);
	// grcg_circle uses this integer recurrence, not a polygon whose
	// tessellation and subpixel edges change with the OpenGL driver.
	const auto dot=[&](int px,int py) {
		if (px<0 || px>=384 || py<0 || py>=368) return;
		const float sx=float(left+px), sy=float(bottom-py);
		// Target the pixel center in the fixed-size game framebuffer.
		glVertex2f(sx+0.5f,sy-0.5f);
	};
	const auto four=[&](int a,int c) {
		// master.lib/grcg_circle.asm:167-172,227-229. The upper
		// pair includes ClipYH, the lower and center rows use JAE.
		if (c) { dot(cx-a,cy-c); dot(cx+a,cy-c); }
		if (cy+c<367) { dot(cx-a,cy+c); dot(cx+a,cy+c); }
	};
	do {
		four(dx,dy);
		if (dx!=dy) four(dy,dx);
		error-=2*dy+1;
		if (error<0) { --dx; error+=2*dx; }
		++dy;
	} while (dx>=dy);
	glEnd(); glPopMatrix(); glMatrixMode(GL_PROJECTION); glPopMatrix();
}

void CCircle::Draw()
{
	for (int i=0;i<CIRCLE_N_RECORD;i++)
		if (m_circle[i].flag==1)
			DrawRing(m_circle[i].ctrX,m_circle[i].ctrY,m_circle[i].radius,
					 m_color[0],m_color[1],m_color[2]);
}

}









