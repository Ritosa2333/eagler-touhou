#pragma once
#include "Localization.hpp"

namespace th5w::locale {
inline bool Japanese(){return LanguageIndex(GameLanguage())==0;}
const char* Line(const std::string& key,int* glyphs=nullptr);
std::string Reveal(const std::string& text,int visible,int total);
int Pixels(const std::string& utf8);
void PrintSmall(const std::string& utf8,int x,int y,float r,float g,float b);
void Print(const std::string& utf8,int x,int y,float r,float g,float b,int weight=0);
void Original(const std::string& sjis,int x,int y,float r,float g,float b,int weight=0);
}
