#include "GlyphAtlas.hpp"

namespace th15 {
bool GlyphAtlas::draw(TextureImage& image,i32 x,i32 y,u32 font,u32 color,const std::string& text){
    return rendererDraw && image.format==touhou::graphics::PixelFormat::Argb4444
        && rendererDraw(rendererOwner,image,x,y,font,color,text);
}
}
