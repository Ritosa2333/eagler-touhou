#pragma once
#include "Localization.hpp"

#if !defined(__EMSCRIPTEN__) && !defined(TH05_PORTABLE)
namespace th5w {
class C2DImage;
namespace web { C2DImage* WideText(const wchar_t*,bool translate=true); }
}
#endif
namespace th5w { namespace web { C2DImage* MenuText(const wchar_t* text); } }
namespace th5w { namespace locale {
inline bool Japanese(){return LanguageIndex(GameLanguage())==0;}
inline std::string Key(const char* bytes){
    const char* hex="0123456789abcdef";
    std::string key="x";
    for(;*bytes;++bytes){
        unsigned char c=*bytes;
        key+=hex[c>>4];
        key+=hex[c&15];
    }
    return key;
}
const char* Line(const std::string& key,int* glyphs=nullptr);
std::string Reveal(const std::string& text,int visible,int total);
int Pixels(const std::string& utf8,int fontSize=16);
void Print(const std::string& utf8,int x,int y,float r,float g,float b,int weight=0,float alpha=1,int fontSize=16);
}}
