#pragma once

namespace th5w{

#define CIRCLE_N_RECORD 16

typedef struct strCIRCLE{
	unsigned char flag;
	unsigned char age;
	float ctrX;
	float ctrY;
	float radius;
	float deltaRadius;
}CIRCLE;

class CStage;

class CCircle
{
friend class CStage;

protected:
	CStage *m_pStage;

protected:
	CIRCLE m_circle[CIRCLE_N_RECORD];
	float m_color[3]{}; // GAME=4 circles_color is shared by all live rings.
public:
	void Initialize();
	void SetPaletteColor(int index);
	void AddCircle(float ctrX,float ctrY,bool bExpanding);
	void AddCircle(float ctrX,float ctrY,float colorR,float colorG,float colorB,bool bExpanding);
	void Step();
	void Draw();
	// Pixel-exact master.lib grcg_circle outline, in playfield Q12.4.
	void DrawRing(float x,float y,float radius,float r,float g,float b);

public:
	CCircle(CStage *pStage);
	~CCircle(void);
};

}
