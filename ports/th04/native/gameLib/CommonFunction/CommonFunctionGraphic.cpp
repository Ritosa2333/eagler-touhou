#include <windows.h>
#include ".\commonfunctiongraphic.h"
#include "../../Game/Game.h"
#include <math.h>
#include <tchar.h>
#include <vector>
#if defined(TH04_PORTABLE) || defined(__EMSCRIPTEN__)
#include "../../portable/Graphics.hpp"
#endif
#ifndef __EMSCRIPTEN__
#include <atlimage.h>
#endif


namespace th5w{

CCommonFunctionGraphic::CCommonFunctionGraphic(void)
{
}

CCommonFunctionGraphic::~CCommonFunctionGraphic(void)
{
}

bool CCommonFunctionGraphic::LoadPIFromDat(C2DImage** pRet,unsigned char *outPalette,
										   Cth5DatFile *pDatFile,char *piFileName)
{
	int piIdx=pDatFile->GetChildFileIndex(piFileName);
	if (piIdx==-1)
		return false;
	th5w::CPIFile piFile(pDatFile->GetChildFileContentPointer(piIdx),
						   pDatFile->GetChildFileLength(piIdx));
	if (piFile.m_bValidFormat==false)
		return false;
	C2DImage *p2DImage=C2DImage::Create2DImage(piFile.GetWidth(),piFile.GetHeight());
	if (piFile.ExtractImageAndPalette(p2DImage->GetDataPointer(),outPalette,NULL)==false)
	{
		p2DImage->Destroy();
		return false;
	}
	if (p2DImage->UploadToTexture()==false)
	{
		p2DImage->Destroy();
		return false;
	}

	*pRet=p2DImage;
	return true;
}

bool CCommonFunctionGraphic::LoadCD2CDGFromDat(C2DImage** pRet,Cth5DatFile *pDatFile,
											   char *cd2cdgFileName,int spriteIdx, unsigned char *inPalette)
{
	int cd2cdgIdx=pDatFile->GetChildFileIndex(cd2cdgFileName);
	if (cd2cdgIdx==-1)
		return false;
	th5w::CCD2CDGFile cd2cdgFile(pDatFile->GetChildFileContentPointer(cd2cdgIdx),
								   pDatFile->GetChildFileLength(cd2cdgIdx));
	if (cd2cdgFile.m_bValidFormat==false)
		return false;

	C2DImage *p2DImage=C2DImage::Create2DImage(cd2cdgFile.GetWidth(),cd2cdgFile.GetHeight());
	if (cd2cdgFile.ExtractImage(p2DImage->GetDataPointer(),spriteIdx,inPalette)==false)
	{
		p2DImage->Destroy();
		return false;
	}
	if (p2DImage->UploadToTexture()==false)
	{
		p2DImage->Destroy();
		return false;
	}

	*pRet=p2DImage;
	return true;
}

bool CCommonFunctionGraphic::LoadBFTFromDat(C2DImage** pRet,unsigned char *outPalette,Cth5DatFile *pDatFile,
											char *bftFileName,int patternIdx,int transparentColorIdx)
{
	int bftIdx=pDatFile->GetChildFileIndex(bftFileName);
	if (bftIdx==-1)
		return false;
	th5w::CBFTFile bftFile(pDatFile->GetChildFileContentPointer(bftIdx),
							 pDatFile->GetChildFileLength(bftIdx));
	if (bftFile.m_bValidFormat==false)
		return false;

	C2DImage *p2DImage=C2DImage::Create2DImage(bftFile.GetWidth(),bftFile.GetHeight());
	if (bftFile.ExtractImageAndPalette(p2DImage->GetDataPointer(),outPalette,patternIdx,
									   NULL,transparentColorIdx)==false)
	{
		p2DImage->Destroy();
		return false;
	}
	if (p2DImage->UploadToTexture()==false)
	{
		p2DImage->Destroy();
		return false;
	}

	*pRet=p2DImage;
	return true;
}

bool CCommonFunctionGraphic::LoadCD2CDGAllSpriteFromDat(C2DImageArray *pOutImgArray,Cth5DatFile *pDatFile,
														char *cd2cdgFileName,unsigned char *inPalette)
{
	int cd2cdgIdx=pDatFile->GetChildFileIndex(cd2cdgFileName);
	if (cd2cdgIdx==-1)
		return false;
	th5w::CCD2CDGFile cd2cdgFile(pDatFile->GetChildFileContentPointer(cd2cdgIdx),
								   pDatFile->GetChildFileLength(cd2cdgIdx));
	if (cd2cdgFile.m_bValidFormat==false)
		return false;

	int imgArrayOldSize=pOutImgArray->NImage();
	for (int i=0;i<cd2cdgFile.NSprite();i++)
	{
		C2DImage *p2DImage=C2DImage::Create2DImage(cd2cdgFile.GetWidth(),cd2cdgFile.GetHeight());
		if (cd2cdgFile.ExtractImage(p2DImage->GetDataPointer(),i,inPalette)==false)
		{
			p2DImage->Destroy();
			pOutImgArray->UnloadRange(imgArrayOldSize);
			return false;
		}
		if (p2DImage->UploadToTexture()==false)
		{
			p2DImage->Destroy();
			pOutImgArray->UnloadRange(imgArrayOldSize);
			return false;
		}
		pOutImgArray->AddImage(p2DImage);
	}

	return true;

}

bool CCommonFunctionGraphic::LoadBFTAllPatternFromDat(C2DImageArray *pOutImgArray,unsigned char *outPalette,
													  Cth5DatFile *pDatFile,char *bftFileName,
													  int transparentColorIdx, unsigned char *inPalette)
{
	int bftIdx=pDatFile->GetChildFileIndex(bftFileName);
	if (bftIdx==-1)
		return false;
	th5w::CBFTFile bftFile(pDatFile->GetChildFileContentPointer(bftIdx),
							 pDatFile->GetChildFileLength(bftIdx));
	if (bftFile.m_bValidFormat==false)
		return false;

	int imgArrayOldSize=pOutImgArray->NImage();
	for (int i=0;i<bftFile.NPattern();i++)
	{
		C2DImage *p2DImage=C2DImage::Create2DImage(bftFile.GetWidth(),bftFile.GetHeight());
		if (bftFile.ExtractImageAndPalette(p2DImage->GetDataPointer(),outPalette,i,
										   inPalette,transparentColorIdx)==false)
		{
			p2DImage->Destroy();
			pOutImgArray->UnloadRange(imgArrayOldSize);
			return false;
		}
		if (p2DImage->UploadToTexture()==false)
		{
			p2DImage->Destroy();
			pOutImgArray->UnloadRange(imgArrayOldSize);
			return false;
		}
		pOutImgArray->AddImage(p2DImage);
	}

	return true;
}

#ifndef __EMSCRIPTEN__
bool CCommonFunctionGraphic::LoadBinaryImageFile(C2DImage **pRet,unsigned char transparentColor[3], const char *fileName)
{
	CImage img;
	TCHAR fileNameBuf[1000];
	wsprintf(fileNameBuf,_T("%S"),fileName);
	if (img.Load(fileNameBuf)!=0)
		return false;
	int width=img.GetWidth();
	int height=img.GetHeight();
	unsigned char *pData=(unsigned char *)img.GetBits();
	pData+=img.GetPitch()*(height-1);			//move to last line

	C2DImage *pImg=C2DImage::Create2DImage(width,height);
	unsigned char *pWrite=pImg->GetDataPointer();
	unsigned char *tc=transparentColor;
	for (int i=0;i<height;i++)
	{
		for (int j=0;j<width;j++,pWrite+=4)
		{
			unsigned char v=255;
			if (pData[j*3]==tc[0]&&pData[j*3+1]==tc[1]&&pData[j*3+2]==tc[2])
				v=0;
			pWrite[0]=pWrite[1]=pWrite[2]=pWrite[3]=v;
		}
		pData-=img.GetPitch();
	}
	if (pImg->UploadToTexture()==false)
	{
		pImg->Destroy();
		return false;
	}
	*pRet=pImg;

	return true;
}
#endif


void CCommonFunctionGraphic::ApplyHardwarePaletteTone(int tone,int x,int yTop,int width,int height)
{
	if (tone==100 || width<=0 || height<=0 || !CGame::s_pCurGame) return;
	if (tone<0) tone=0;
	if (tone>200) tone=200;
	const int winW=CGame::s_pCurGame->m_windowWidth;
	const int winH=CGame::s_pCurGame->m_windowHeight;
	if (x<0) { width+=x; x=0; }
	if (yTop<0) { height+=yTop; yTop=0; }
	if (x+width>winW) width=winW-x;
	if (yTop+height>winH) height=winH-yTop;
	if (width<=0 || height<=0) return;

	const bool halfFlash=tone>100 && CGame::GVar().m_options.reduceFlashes;
	if (tone==0 || tone==200) {
		const float c=tone==200 ? 1.0f : 0.0f;
		DrawRectangle(float(x),float(yTop),float(x+width-1),float(yTop+height-1),c,c,c,halfFlash ? .5f : 1.f,true);
		return;
	}

	// ReC98 libs/master.lib/palette_show.asm:55-112:
	// Quantize each 8-bit channel to its upper 4 bits, apply integer
	// tone scaling toward 0 (tone<100) or 15 (tone>100), and expand via PC-98 DAC.
	unsigned char ramp[256];
	for (int c=0;c<256;c++) {
		const int c4=c>>4;
		const int v4=(tone<100) ? ((c4*tone)/100) : (15-((15-c4)*(200-tone))/100);
		const unsigned int dac=(static_cast<unsigned int>(v4)<<2)|(static_cast<unsigned int>(v4)>>2);
		ramp[c]=static_cast<unsigned char>((dac<<2)|(dac>>4));
		if (halfFlash) ramp[c]=(c+ramp[c]+1)/2;
	}
	static std::vector<unsigned char> s_pixels;
	static GLuint s_tex=0;
	s_pixels.resize(static_cast<std::size_t>(width)*static_cast<std::size_t>(height)*4);
#if defined(TH04_PORTABLE) || defined(__EMSCRIPTEN__)
	web::graphics::Flush();
#endif
	const int glY=winH-(yTop+height);
	glReadPixels(x,glY,width,height,GL_RGBA,GL_UNSIGNED_BYTE,s_pixels.data());
	const std::size_t total=static_cast<std::size_t>(width)*static_cast<std::size_t>(height);
	for (std::size_t i=0;i<total;i++) {
		unsigned char* p=s_pixels.data()+i*4;
		p[0]=ramp[p[0]];
		p[1]=ramp[p[1]];
		p[2]=ramp[p[2]];
		p[3]=255;
	}
	if (!s_tex) glGenTextures(1,&s_tex);
	glPushAttrib(GL_ALL_ATTRIB_BITS);
	glEnable(GL_TEXTURE_2D);
	glBindTexture(GL_TEXTURE_2D,s_tex);
	glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,width,height,0,GL_RGBA,GL_UNSIGNED_BYTE,s_pixels.data());
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
	glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
	glDisable(GL_BLEND);
	glDisable(GL_DEPTH_TEST);
	glDisable(GL_POLYGON_STIPPLE);
	glColorMask(GL_TRUE,GL_TRUE,GL_TRUE,GL_TRUE);
	glTexEnvf(GL_TEXTURE_ENV,GL_TEXTURE_ENV_MODE,GL_REPLACE);
	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(0,winW,0,winH);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();
	glBegin(GL_QUADS);
		glTexCoord2f(0,0); glVertex2f(float(x),float(glY));
		glTexCoord2f(1,0); glVertex2f(float(x+width),float(glY));
		glTexCoord2f(1,1); glVertex2f(float(x+width),float(glY+height));
		glTexCoord2f(0,1); glVertex2f(float(x),float(glY+height));
	glEnd();
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();
	glMatrixMode(GL_MODELVIEW);
	glPopAttrib();
}

void CCommonFunctionGraphic::ScreenFade(float fadeScale)
{
	if (!CGame::s_pCurGame) return;
	const int tone=static_cast<int>(fadeScale+0.5f);
	ApplyHardwarePaletteTone(tone,0,0,CGame::s_pCurGame->m_windowWidth,CGame::s_pCurGame->m_windowHeight);
}

void CCommonFunctionGraphic::DrawRectangle(float XLow,float YLow,float XHigh,float YHigh,
										   float colorR,float colorG,float colorB,float alpha,bool bSolid)
{
	YLow=CGame::s_pCurGame->m_windowHeight-1-YLow;
	YHigh=CGame::s_pCurGame->m_windowHeight-1-YHigh;
	if (XLow>XHigh)
	{float tmp=XLow;XLow=XHigh;XHigh=tmp;}
	if (YLow>YHigh)
	{float tmp=YLow;YLow=YHigh;YHigh=tmp;}

	glMatrixMode(GL_PROJECTION);
	glPushMatrix();
	glLoadIdentity();
	gluOrtho2D(0,CGame::s_pCurGame->m_windowWidth,
			   0,CGame::s_pCurGame->m_windowHeight);
	glMatrixMode(GL_MODELVIEW);
	glPushMatrix();
	glLoadIdentity();

	glDisable(GL_TEXTURE_2D);
	glEnable(GL_BLEND);
	glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);
	glColor4f(colorR,colorG,colorB,alpha);
	if (bSolid)
		glPolygonMode(GL_FRONT_AND_BACK,GL_FILL);
	else
	{
		XHigh-=1.0f;
		YHigh-=1.0f;
		glPolygonMode(GL_FRONT_AND_BACK,GL_LINE);
	}
    glBegin(GL_QUADS);
		glVertex2f(XLow,YLow);
		glVertex2f(XHigh+1,YLow);
		glVertex2f(XHigh+1,YHigh+1);
		glVertex2f(XLow,YHigh+1);
	glEnd();
	glPolygonMode(GL_FRONT_AND_BACK,GL_FILL);
	if (!bSolid)
	{
		glBegin(GL_POINTS);
			glVertex2f(XHigh+1,YHigh+1);
		glEnd();
	}
	glPopMatrix();
	glMatrixMode(GL_PROJECTION);
	glPopMatrix();
}

}




















