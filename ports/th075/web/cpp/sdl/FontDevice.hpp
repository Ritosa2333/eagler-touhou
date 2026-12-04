#pragma once
#include "GraphicsDevice.hpp"
#include <eagler/text/RuntimeFontRaster.hpp>
#include "../game/TextSurface.hpp"
namespace th075::sdl {
class FontDevice {
 eagler::text::RuntimeFontRaster fonts{{12,400},{16,400},{20,400},{24,400},{32,400}};
 GraphicsDevice& graphics;GlyphBank bank,chineseBank;bool useChinese=false;
public:
 std::string error;
 explicit FontDevice(GraphicsDevice& g):graphics(g){}
 bool initialize();u32 create(const std::string&,const TextRasterOptions&);
 bool write(u32 texture,const std::string&,const TextRasterOptions&);
};
}
