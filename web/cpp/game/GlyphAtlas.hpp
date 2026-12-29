#pragma once
#include "TextureImage.hpp"
#include <string>
namespace th15 {
class GlyphAtlas {
public:
    using Renderer=bool(*)(void*,TextureImage&,i32,i32,u32,u32,const std::string&);
    void renderer(void* owner,Renderer draw){rendererOwner=owner;rendererDraw=draw;}
    // color is the original COLORREF ordering; destination is ARGB4444.
    bool draw(TextureImage&,i32 x,i32 y,u32 font,u32 color,const std::string&);
private:
    void* rendererOwner=nullptr;Renderer rendererDraw=nullptr;
};
}
