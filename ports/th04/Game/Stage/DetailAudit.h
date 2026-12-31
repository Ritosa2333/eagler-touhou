#pragma once
// Built only in the optional instrumented desktop engine. No state injection.
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <unordered_map>
namespace th5w { namespace detail_audit {
inline FILE* output=nullptr;
inline bool drawing=false;
inline int layer=0;
inline std::unordered_map<const void*,int> patterns;
inline void begin(int frame) {
    static const bool enabled=std::getenv("TH04_DETAIL")!=nullptr;
    if (!enabled) return;
    if (!output) {
        output=std::fopen("native-detail.jsonl","wb");
        if (!output) std::abort();
    }
    std::fprintf(output,"{\"frame\":%d,\"events\":[[0]",frame);
}
template<class... Args> inline void emit(int kind, Args... values) {
    if (!output) return;
    std::fprintf(output,",[%d",kind);
    ((std::fprintf(output,",%d",static_cast<int>(values))),...);
    std::fputc(']',output);
}
inline void palette(int phase,int tone,const unsigned char* colors) {
    if (!output) return;
    std::fprintf(output,",[1,%d,%d,\"",phase,tone);
    for (int i=0;i<48;++i) std::fprintf(output,"%02x",unsigned(colors[i]));
    std::fputs("\"]",output);
}
template<class Array> inline void drawBegin(Array& array) {
    if (!output) return;
    patterns.clear();
    for (int i=0;i<array.NImage();++i)
        if (auto *p=array.LoadedImage(i)) patterns[p]=i;
    drawing=true;
    layer=1;
}
inline void image(const void* p,float x,float y,int mode,int mask=0,float scale=1.f) {
    if (!drawing) return;
    auto it=patterns.find(p);
    if (it!=patterns.end()) {
        // Submitted top-left in Q12.4; retain the fraction for raster diagnostics.
        emit(10,layer,it->second,std::lround(x*16),std::lround(y*16),mode,mask,std::lround(scale*16));
    }
}
inline void end() {
    if (!output) return;
    drawing=false;
    std::fputs("]}\n",output);
    if (std::ferror(output)) std::abort();
}
} }
