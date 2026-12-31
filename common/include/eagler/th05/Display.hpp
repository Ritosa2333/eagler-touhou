#pragma once
#include <algorithm>

namespace th5w::display {
inline constexpr bool SmoothMotion=true, ReduceFlashes=true, StageIntro=false;

inline float BombOpacity(int character,int age) {
    constexpr int end[]={128,80,64,160};
    const int left=end[character]-age;
    return left<0 ? 0.f : (std::min)(8,(std::min)(age,left+1))/16.f;
}

inline int RespawnFade(int left,bool reduce) {
    return 100+(reduce ? left*5 : left%2*50);
}

inline int DefeatFade(int frame,bool reduce) {
    if(reduce)return 100+(std::max)(0,32-frame)/2;
    if(frame/2<8)return 100+frame/2%2*50;
    return frame/2<16 ? 196-frame/2*6 : 100;
}

inline float StageFade(int fade,bool reduce,bool bomb,bool dialogue) {
    if(!reduce || fade<=100 || dialogue)return float(fade);
    return bomb ? 100.f : 100.f+(fade-100.f)*.2f;
}

inline float GrazeOpacity(bool reduce) { return reduce ? .5f : 1.f; }
}
