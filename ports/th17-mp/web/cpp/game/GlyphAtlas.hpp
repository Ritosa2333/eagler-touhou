#pragma once
#include "TextureImage.hpp"
#include <string>
namespace th17 {
class GlyphAtlas {
    void* renderer_owner=nullptr;
    bool (*render)(void*,TextureImage&,i32,i32,u32,u32,const std::string&)=nullptr;
public:
    void renderer(void* owner,decltype(render) draw){renderer_owner=owner;render=draw;}
    // color is the original COLORREF ordering; destination is ARGB4444.
    bool draw(TextureImage&,i32 x,i32 y,u32 font,u32 color,const std::string&);
};
}
