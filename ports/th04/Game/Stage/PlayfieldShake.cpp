#include "PlayfieldShake.h"
#include "../Game.h"
#include "../../portable/Graphics.hpp"
#include <algorithm>

namespace th5w {
CPlayfieldShake::~CPlayfieldShake()
{
	if (m_texture) glDeleteTextures(1, &m_texture);
}

void CPlayfieldShake::Draw(int left, int top, int dx, int dy)
{
	if (!dx && !dy) return;
	// ReC98 th04/main/playfld.cpp:38-55,66-85: shift all graphics planes
	// in the 384x400 strip, X first, Y second. TRAM and the HUD stay put.
	// master.lib/egc_shift_{left,right,up,down}.asm copies VRAM in place;
	// it does not clear exposed pixels. Keep the original edge underneath.
	const int bottom = CGame::s_pCurGame->m_gameWindow.m_height - (top - 16 + 400);
	glPushAttrib(GL_ALL_ATTRIB_BITS);
	if (!m_texture) {
		glGenTextures(1, &m_texture);
		glBindTexture(GL_TEXTURE_2D, m_texture);
		glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, 512, 512, 0, GL_RGBA, GL_UNSIGNED_BYTE, nullptr);
		glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
		glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
	}
	glBindTexture(GL_TEXTURE_2D, m_texture);
	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(0, CGame::s_pCurGame->m_windowWidth, 0, CGame::s_pCurGame->m_windowHeight);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();
	glEnable(GL_TEXTURE_2D);
	glDisable(GL_BLEND);
	glDisable(GL_DEPTH_TEST);
	glTexEnvf(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_REPLACE);
	glColor4f(1, 1, 1, 1);
	const auto shift = [&](int x, int y) {
		// Flush both desktop and WebGL batches before the framebuffer copy.
		// TexParameter binds the actual GL texture, not just adapter state.
		web::graphics::Flush();
		glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
		glCopyTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, left, bottom, 384, 400);
		// Clip to the strip; leave uncovered source pixels underneath.
		// OpenGL's Y axis is the opposite of the PC-98's.
		const int x0 = std::max(0, x), x1 = std::min(384, 384 + x);
		const int y0 = std::max(0, -y), y1 = std::min(400, 400 - y);
		glBegin(GL_QUADS);
		glTexCoord2f(float(x0-x)/512, float(y0+y)/512); glVertex2f(float(left+x0), float(bottom+y0));
		glTexCoord2f(float(x1-x)/512, float(y0+y)/512); glVertex2f(float(left+x1), float(bottom+y0));
		glTexCoord2f(float(x1-x)/512, float(y1+y)/512); glVertex2f(float(left+x1), float(bottom+y1));
		glTexCoord2f(float(x0-x)/512, float(y1+y)/512); glVertex2f(float(left+x0), float(bottom+y1));
		glEnd();
	};
	if (dx) shift(dx, 0);
	if (dy) shift(0, dy);
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();
	glPopAttrib();
}
}
