#pragma once
#include "Types.hpp"
namespace th075 {
struct GlyphOutline {u16 width=0,height=0,stride=0;i16 left=0,top=0;const u8* coverage=nullptr;u16 coverageMax=16;};
class GlyphSource {
 void* owner=nullptr;bool (*rasterize)(void*,u16,u16,GlyphOutline&)=nullptr;
public:
 void renderer(void* context,bool (*draw)(void*,u16,u16,GlyphOutline&)){owner=context;rasterize=draw;}
 bool glyph(u16 height,u16 code,GlyphOutline& out)const{return rasterize&&rasterize(owner,height,code,out);}
};
struct TextRasterOptions {
 u32 width=1024,height=256,wrapWidth=560,fontHeight=24; i32 characterSpacing=0,lineSpacing=0;
 u8 red=120,green=120,blue=255,lineLimit=5,bytesPerPixel=4;
};
class TextRaster {
 const GlyphSource& bank;const GlyphSource* chineseBank=nullptr;
public:
 std::string error;explicit TextRaster(const GlyphSource& bank,const GlyphSource* chinese=nullptr):bank(bank),chineseBank(chinese){}
 bool render(const std::string& cp932,const TextRasterOptions&,std::vector<u8>&);
};
}
