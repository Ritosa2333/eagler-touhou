#include <windows.h>
#include "PC98Font.h"
#include "../../portable/GameText.hpp"
#include <string>

namespace th5w { namespace web { int CellWidth(unsigned); } }

// GDI fills the same bottom-up 8/16-pixel cells as the browser rasterizer.
void raster_cells(const void* ptr,int size,int cp,intptr_t output,int width,bool chinese,bool,int height)
{
    std::wstring text;
    if(cp==12000)text.assign(static_cast<const wchar_t*>(ptr),size);
    else{
        auto* bytes=static_cast<const char*>(ptr);
        text.resize(MultiByteToWideChar(cp,0,bytes,size,nullptr,0));
        MultiByteToWideChar(cp,0,bytes,size,&text[0],int(text.size()));
    }
    HDC dc=CreateCompatibleDC(nullptr);
    BITMAPINFO info={};
    info.bmiHeader.biSize=sizeof(BITMAPINFOHEADER);
    info.bmiHeader.biWidth=width;
    info.bmiHeader.biHeight=16;
    info.bmiHeader.biPlanes=1;
    info.bmiHeader.biBitCount=32;
    void* pixels;
    HBITMAP bitmap=CreateDIBSection(dc,&info,DIB_RGB_COLORS,&pixels,nullptr,0);
    HGDIOBJ old=SelectObject(dc,bitmap);
    const bool traditional=th5w::locale::Traditional(th5w::locale::GameLanguage());
    HFONT font=CreateFontW(-height,0,0,0,FW_NORMAL,FALSE,FALSE,FALSE,DEFAULT_CHARSET,
        OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,NONANTIALIASED_QUALITY,FIXED_PITCH,
        !chinese?L"MS Gothic":traditional?L"MingLiU":L"SimSun");
    HGDIOBJ saved=SelectObject(dc,font);
    memset(pixels,0,width*16*4);
    SetBkMode(dc,TRANSPARENT);
    SetTextColor(dc,RGB(255,255,255));
    int x=0;
    for(wchar_t c:text){
        TextOutW(dc,x,0,&c,1);
        x+=th5w::web::CellWidth(c);
    }
    GdiFlush();
    auto* out=reinterpret_cast<unsigned char*>(output);
    for(int i=0;i<width*16*4;i+=4){
        out[i]=out[i+1]=out[i+2]=255;
        out[i+3]=static_cast<unsigned char*>(pixels)[i];
    }
    SelectObject(dc,saved);
    SelectObject(dc,old);
    DeleteObject(font);
    DeleteObject(bitmap);
    DeleteDC(dc);
}
