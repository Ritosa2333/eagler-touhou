/*
	This class is NOT thread-safe. Make sure not to call is simultaneously from multiple threads
*/

#pragma once
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
#include "../../portable/Graphics.hpp"
#else
#include "../Graphic/include/glew.h"
#include <gl/gl.h>
#endif

namespace th5w{

class CPC98Font
{
public:
	static bool DrawString(char *str,int nChar,int drawX,int drawY,float colorR,float colorG,float colorB,
						   float fadeInScale=1.0,bool coordIsUpperLeft=true,float glyphScale=1.f);	//the string must be in Shift-JIS code
	static void FinalizeCache();
public:
	CPC98Font(void);
	~CPC98Font(void);
};

}
