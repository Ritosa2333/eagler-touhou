#include "GlyphAtlas.hpp"
namespace th17 {
bool GlyphAtlas::draw(TextureImage& image,i32 x,i32 y,u32 font,u32 color,const std::string& text){
    return render && render(renderer_owner,image,x,y,font,color,text);
}
}
