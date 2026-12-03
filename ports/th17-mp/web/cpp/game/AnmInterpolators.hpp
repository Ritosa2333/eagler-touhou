#pragma once
#include "Interpolation.hpp"
#include "AnmVariables.hpp"
namespace th17 {
namespace multiplayer { class AnmCheckpoint; }

class AnmInterpolators {
    friend class multiplayer::AnmCheckpoint;
    enum Channel : u32 {
        Position, Color, Alpha, Scale, SecondaryScale, UvScale,
        Rotation, Angle, SecondaryColor, SecondaryAlpha, UvX, UvY, ChannelCount
    };
    // A channel stays recorded once written, including after it expires.
    // Later instructions can reuse its control points and other fields.
    u32 written_mask=0,active_mask=0;
    bool mask_valid=false;
    Vec3Interpolation position;
    ColorInterpolation color;
    AlphaInterpolation alpha;
    Vec3Interpolation rotation;
    AngleInterpolation angle;
    Vec2Interpolation scale,secondary_scale,uv_scale;
    ColorInterpolation secondary_color;
    AlphaInterpolation secondary_alpha;
    ScalarInterpolation uv_x,uv_y;
    template<class T> T& edit(Channel channel,T& curve)noexcept{
        written_mask|=1u<<channel;
        mask_valid=false;
        return curve;
    }
public:
    auto& edit_position()noexcept{return edit(Position,position);}
    auto& edit_color()noexcept{return edit(Color,color);}
    auto& edit_alpha()noexcept{return edit(Alpha,alpha);}
    auto& edit_scale()noexcept{return edit(Scale,scale);}
    auto& edit_secondary_scale()noexcept{return edit(SecondaryScale,secondary_scale);}
    auto& edit_uv_scale()noexcept{return edit(UvScale,uv_scale);}
    auto& edit_rotation()noexcept{return edit(Rotation,rotation);}
    auto& edit_angle()noexcept{return edit(Angle,angle);}
    auto& edit_secondary_color()noexcept{return edit(SecondaryColor,secondary_color);}
    auto& edit_secondary_alpha()noexcept{return edit(SecondaryAlpha,secondary_alpha);}
    auto& edit_uv_x()noexcept{return edit(UvX,uv_x);}
    auto& edit_uv_y()noexcept{return edit(UvY,uv_y);}
    bool needs_advance()const noexcept{return !mask_valid||active_mask;}
    void advance(AnmVariables&,AnmVisualState&,float rate)noexcept;
    void advance_cached(AnmVariables&,AnmVisualState&,float rate)noexcept;
};
}
