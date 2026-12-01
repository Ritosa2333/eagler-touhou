#pragma once
#include "PortTitle.hpp"
#if PORT_TITLE != 14
#include "GlyphAtlas.hpp"
#endif
#include "ImageResample.hpp"
namespace th11 {
struct TextStyle {i32 offset=0,height=17,font=0;u32 color=0xffffff,outline=0,spacing=0;bool plain=false,offset_in_pixels=false;};
class TextRaster {
public:
    TextureImage scratch;
    TextRaster();
#if PORT_TITLE != 14
    GlyphAtlas glyphs;
    bool rasterize(const std::string&,const TextStyle&);
    bool write(TextureImage&,const ImageRect&,const std::string&,const TextStyle&);
#endif
    static void bleed(TextureImage&,u32 rows);
};
}
