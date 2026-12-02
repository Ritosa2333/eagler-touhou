#pragma once
#include "AnmRenderer.hpp"
#include "PortTitle.hpp"
#include <array>

namespace th11 {
class AsciiText;
struct ScorePopup {
#if PORT_TITLE == 14
    u8 digits[12]{};Vec3 position;float velocity=0;u32 color=0;
    Timer age{0,0,0,nullptr,0};u32 reserved34=0,reserved38=0;
    u8 active=0,length=0,reserved3e[2]{};i32 bonus_value=0;float multiplier=0;
#else
    u8 digits[12]{};Vec3 position;u32 color=0;
    Timer age{0,0,0,nullptr,0};u32 reserved30=0,reserved34=0;u8 active=0,length=0,reserved3a[6]{};
#endif
};
#if UINTPTR_MAX == UINT32_MAX
static_assert(sizeof(ScorePopup)==(kPortTitle==14?0x48:0x40));
#endif
struct ScoreGlyph {i32 sprite;float x,y;u32 color;};
// Original score effects 438440/438020/4380d0. Ten rotating slots;
// the native update and draw iterate all thirteen reserved slots.
class ScorePopups {
public:
    std::array<ScorePopup,13> entries{};u32 cursor=0;
#if PORT_TITLE == 14
    std::array<ScorePopup,5> bonuses{};
    void add_bonus(Vec3,i32,u32,float,const float* rate);
    bool queue_bonuses(AsciiText&) const;
#endif
    void add(Vec3,i32,u32,const float* rate);
    void update(float rate);
    std::vector<ScoreGlyph> glyphs(Vec3 player)const;
    bool draw(AnmRenderer&,AnmResource&,Vec3 player);
};
}
