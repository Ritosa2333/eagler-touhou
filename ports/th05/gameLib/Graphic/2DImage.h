#pragma once
#include <stdio.h>
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
#include "../../portable/Graphics.hpp"
#else
#include "include/glew.h"
#endif
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
#include "../../portable/Graphics.hpp"
#else
#include <gl/GL.h>
#endif

namespace th5w{

class C2DImage
{
public:
	int m_width,m_height;
protected:
	int m_texWidth,m_texHeight;
protected:
	unsigned char *m_data;
	GLuint m_texID;
public:
	__forceinline GLuint GetTexID(){return m_texID;}

public:
	static C2DImage* Create2DImage(int width,int height);
	void Destroy();
	unsigned char* GetDataPointer();
	bool UploadToTexture();
	void Draw(float drawX,float drawY,float fadeInScale=1.0,float drawScale=1.0,bool bUseAlpha=true,
			  bool coordIsUpperLeft=true, bool bDepthTest=false,float drawDepth=0.0);
	void DrawColorScaled(float drawX,float drawY,float colorScaleR,float colorScaleG,
						 float colorScaleB,bool coordIsUpperLeft=true,float opacity=1.0f);
	void DrawWhiteMask(float drawX,float drawY,bool coordIsUpperLeft=true);

protected:
	C2DImage(void);
	~C2DImage(void);
};

}
