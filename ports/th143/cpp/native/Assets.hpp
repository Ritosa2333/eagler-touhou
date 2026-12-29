#pragma once

#include "Renderer.hpp"
#include "Resources.hpp"
#include <SDL3_image/SDL_image.h>
#include <SDL3_ttf/SDL_ttf.h>
#include <eagler/io/SdlCallbackLaunch.hpp>
#include <map>
#include <memory>
#include <stdexcept>

namespace th143 {
class Assets {
    using Surface=std::unique_ptr<SDL_Surface,decltype(&SDL_DestroySurface)>;
    Resources& source;
    Renderer& renderer;
    std::map<int,std::string> banks;
    std::map<int,Json> labels;
    std::map<int,TTF_Font*> faces,fallbacks;
    bool initialized=false;

    TTF_Font* font(int size) {
        auto& face=faces[size];
        if(face) return face;
        auto& launch=eagler::io::callbackLaunch;
        face=TTF_OpenFont(launch.Resource("msgothic.ttc").c_str(),float(size));
        if(!face) throw std::runtime_error(SDL_GetError());
        TTF_SetFontKerning(face,false);
        if(size==15) TTF_SetFontStyle(face,TTF_STYLE_BOLD);
        auto& fallback=fallbacks[size];
        fallback=TTF_OpenFont(launch.Resource("unifont.otf").c_str(),float(size));
        if(fallback) TTF_AddFallbackFont(face,fallback);
        return face;
    }

    void drawText(SDL_Surface* image,const Json& d) {
        auto stamp=[&](const std::string& text,int x,int y,int size,const std::string& color) {
            if(text.empty()) return;
            SDL_Color rgb=color=="black"?SDL_Color{0,0,0,255}:color=="#303030"?SDL_Color{48,48,48,255}:
                          color=="#c0c080"?SDL_Color{192,192,128,255}:SDL_Color{255,255,255,255};
            Surface surface(TTF_RenderText_Blended(font(size),text.c_str(),text.size(),rgb),SDL_DestroySurface);
            if(!surface) throw std::runtime_error(SDL_GetError());
            SDL_Rect rect{x,y,surface->w,surface->h};
            SDL_BlitSurface(surface.get(),nullptr,image,&rect);
        };
        if(d.value("spell",false)||d.value("story",false)||d.value("nickname",false)||d.value("achievement",false)) {
            auto stamps=source.metadata("stamps",d);
            for(auto& s:stamps) stamp(s.at("text"),s.at("x"),s.at("y"),s.at("size"),s.at("color"));
            return;
        }
        const auto text=d.at("text").get<std::string>();
        const int size=d.value("small",false)?16:32;
        if(d.value("declaration",false)) { stamp(text,2,2,size,"black"); return; }
        int width=0;
        TTF_GetStringSize(font(size),text.c_str(),text.size(),&width,nullptr);
        int x=d.value("center",false)?(image->w-width)/2:2;
        for(int dy=-1;dy<=1;dy++) for(int dx=-1;dx<=1;dx++)
            if(dx||dy) stamp(text,x+dx,2+dy,size,"black");
        stamp(text,x,2,size,d.value("hint",false)?"#c0c080":"white");
    }

public:
    Assets(Resources& resources,Renderer& output):source(resources),renderer(output){}
    ~Assets() {
        for(auto& [key,face]:faces) if(face) TTF_CloseFont(face);
        for(auto& [key,face]:fallbacks) if(face) TTF_CloseFont(face);
        if(initialized) TTF_Quit();
    }
    void prepare(const Json& metadata) {
        initialized=TTF_Init();
        if(!initialized) throw std::runtime_error(SDL_GetError());
        font(32);
        for(auto& d:metadata.at("declarations")) boot_declaration(d.at("day"),d.at("width"),d.at("lineCount"));
        for(auto& d:metadata.at("descriptors")) labels[d.at("key").get<int>()]=d;
        for(auto& b:metadata.at("banks")) bank(b);
    }
    void bank(const Json& spec) {
        const int slot=spec.at("slot");
        const std::string name=spec.at("name");
        if(banks[slot]==name) return;
        const Bytes bytes=source.binary("file",name);
        const auto list=source.metadata("bank",nullptr,bytes);
        if(!boot_load(slot,bytes.data(),uint32_t(bytes.size()))) throw std::runtime_error("Invalid ANM "+name);
        renderer.dropBank(slot);
        for(size_t i=0;i<list.size();i++) {
            const auto& t=list[i];
            const int entry=t.at("entry"),w=t.at("width"),h=t.at("height");
            const auto pixels=source.binary("pixels",i);
            if(!w||!h||pixels.size()!=size_t(w)*h*4) throw std::runtime_error("Invalid THTX "+name);
            renderer.upload(slot*1000+entry,w,h,pixels.data(),slot==3&&entry==0?2:1);
        }
        banks[slot]=name;
    }
    void texture(int key) {
        auto it=labels.find(key);
        if(it==labels.end()) return;
        const auto& d=it->second;
        Surface image(nullptr,SDL_DestroySurface);
        if(d.contains("file")) {
            auto png=source.binary("file",d.at("file"));
            Surface decoded(IMG_Load_IO(SDL_IOFromConstMem(png.data(),png.size()),true),SDL_DestroySurface);
            if(!decoded) throw std::runtime_error(SDL_GetError());
            image.reset(SDL_ConvertSurface(decoded.get(),SDL_PIXELFORMAT_RGBA32));
        } else {
            image.reset(SDL_CreateSurface(d.at("width"),d.at("height"),SDL_PIXELFORMAT_RGBA32));
            if(image) {
                SDL_ClearSurface(image.get(),0,0,0,0);
                drawText(image.get(),d);
            }
        }
        if(!image) throw std::runtime_error(SDL_GetError());
        renderer.upload(key,image->w,image->h,static_cast<uint8_t*>(image->pixels));
    }
    bool cameraReady() const {
        auto bank=banks.find(16);
        return bank!=banks.end()&&bank->second=="bestshot.anm";
    }
};
}
