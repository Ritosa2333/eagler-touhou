#pragma once

#include <eagler/overlay/ChatHud.hpp>
#include <eagler/overlay/RoomChat.hpp>
#include <array>
#include <cfloat>
#include <utility>

namespace eagler::overlay::detail {

// The left button is selected initially. Cancel is deliberately different
// for a vote (decline) and leaving a stalled match (keep waiting).
class RoomChoice {
    std::array<HudRect,2> buttons{};
    int selection = 0, pressed = -1;
    bool neutral = false, pointer = false;

    int Hit(float x, float y) const {
        for (int i = 0; i != 2; ++i) if (buttons[i].Contains(x,y)) return i;
        return -1;
    }

public:
    // Keep capture until release but never transfer a press to new controls.
    void Disarm() {
        neutral = false;
        pressed = -1;
        selection = 0;
        buttons = {};
    }
    void CancelInput() { Disarm(); pointer = false; }

    int Navigate(std::uint16_t held, std::uint16_t edge, RoomMenuBindings keys, int cancel) {
        if (!buttons[0].max.x) return -1;
        const auto left = keys.left | keys.up, right = keys.right | keys.down;
        const auto actions = left | right | keys.confirm | keys.cancel;
        if (!(held & actions)) neutral = true;
        if (!neutral || !(edge & actions)) return -1;
        pressed = -1;
        if (held & (left | right)) {
            if (bool(held & left) != bool(held & right)) selection = (held & right) ? 1 : 0;
        } else if (bool(held & keys.confirm) != bool(held & keys.cancel)) {
            return (held & keys.cancel) ? cancel : selection;
        }
        return -1;
    }

    bool BeginPointer(float x, float y) {
        pressed = Hit(x,y);
        return pointer = pressed >= 0;
    }
    bool Captured() const { return pointer; }
    int UpdatePointer(float x, float y, bool up, bool cancelled) {
        if (cancelled || Hit(x,y) != pressed) pressed = -1;
        if (!up) return -1;
        pointer = false;
        return std::exchange(pressed,-1);
    }

    void Draw(ImFont* font, float cx, float top, float unit, const char* left, const char* right) {
        auto& draw = *ImGui::GetForegroundDrawList();
        for (int i = 0; i != 2; ++i) {
            const float x = cx + (i ? 80.f : -80.f) * unit;
            auto& r = buttons[i];
            r = {{x-76*unit,top},{x+76*unit,top+40*unit}};
            draw.AddRectFilled(r.min,r.max,i ? IM_COL32(111,49,60,255) : IM_COL32(24,94,81,255),5*unit);
            if (i == (pressed >= 0 ? pressed : selection))
                draw.AddRect(r.min,r.max,IM_COL32(255,241,186,255),5*unit,0,2*unit);
            const auto label = i ? right : left;
            const auto extent = font->CalcTextSizeA(18,FLT_MAX,0,label);
            draw.AddText(font,18*unit,{x-extent.x*.5f*unit,top+11*unit},IM_COL32_WHITE,label);
        }
    }
};

}
