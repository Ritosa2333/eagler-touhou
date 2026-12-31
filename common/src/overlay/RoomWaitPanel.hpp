#pragma once

#include "RoomChoice.hpp"
#include <SDL3/SDL.h>
#include <algorithm>

namespace eagler::overlay::detail {

class RoomWaitPanel {
    struct Text {
        const char *question, *wait, *end, *sending, *failed;
    };
    static constexpr Text labels[]{
        {"将结束全队本局", "继续等待", "确认退出", "正在通知全队…", "未收到确认，请重试"},
        {"End this run for everyone?", "Keep waiting", "End for all", "Notifying the team…", "No reply. Please retry."},
        {"全員のプレイを終了しますか？", "待機を続ける", "終了する", "全員に通知中…", "応答なし。再試行してください"}
    };
    enum class State { Waiting, Asking, Confirmed, Sending, Failed };
    State state = State::Waiting;
    RoomChoice controls;
    int language = 0;

    void Choose(int choice) {
        if (!Asking() || choice < 0) return;
        state = choice == 1 ? State::Confirmed : State::Waiting;
        controls.Disarm();
    }

public:
    static void AppendGlyphs(std::string& glyphs) {
        for (auto& t : labels)
            for (auto text : {t.question,t.wait,t.end,t.sending,t.failed}) glyphs += text;
    }
    bool Asking() const { return state == State::Asking; }
    bool Pending() const { return state == State::Confirmed || state == State::Sending; }
    const char* Notice(const char* waiting) const {
        const auto& t = labels[language];
        return Pending() ? t.sending : state == State::Failed ? t.failed : waiting;
    }
    void Ask(int locale) {
        if (Pending() || Asking()) return;
        language = locale;
        state = State::Asking;
        controls.Disarm();
    }
    void CancelInput() {
        controls.CancelInput();
        if (Asking()) state = State::Waiting;
    }
    // Recovery dismisses an unanswered question. A request already sent to
    // the room remains that run's responsibility until it gets a reply.
    void Resume() {
        controls.Disarm();
        if (state != State::Sending) state = State::Waiting;
    }
    bool Take() {
        if (state != State::Confirmed) return false;
        state = State::Sending;
        return true;
    }
    void Resolve(bool delivered) {
        if (state == State::Sending) state = delivered ? State::Waiting : State::Failed;
    }
    void Navigate(std::uint16_t held, std::uint16_t edge, RoomMenuBindings keys) {
        Choose(controls.Navigate(held,edge,keys,0));
    }
    // Titles without a menu action mapper deliver SDL events. Only a fresh
    // down event can operate a visible choice, never key repeat or release.
    void KeyDown(SDL_Scancode key) {
        constexpr RoomMenuBindings keys{1,2,4,8,16,32};
        std::uint16_t action;
        switch (key) {
        case SDL_SCANCODE_UP: case SDL_SCANCODE_LEFT: action = keys.left; break;
        case SDL_SCANCODE_DOWN: case SDL_SCANCODE_RIGHT: action = keys.right; break;
        case SDL_SCANCODE_Z: case SDL_SCANCODE_RETURN: case SDL_SCANCODE_KP_ENTER:
        case SDL_SCANCODE_SPACE: action = keys.confirm; break;
        case SDL_SCANCODE_X: case SDL_SCANCODE_ESCAPE: action = keys.cancel; break;
        default: return;
        }
        Navigate(0,0,keys);
        Navigate(action,action,keys);
    }
    bool BeginPointer(float x, float y) {
        return Asking() && controls.BeginPointer(x,y);
    }
    bool UpdatePointer(float x, float y, bool up, bool cancelled = false) {
        if (!controls.Captured()) return false;
        Choose(controls.UpdatePointer(x,y,up,cancelled));
        return true;
    }
    void Draw(HudRect canvas, float scale, ImFont* face) {
        if (!face) face = ImGui::GetFont();
        const float unit = std::min({scale,(canvas.max.x-canvas.min.x)/348,(canvas.max.y-canvas.min.y)/116});
        if (unit <= 0) return;
        const auto& t = labels[language];
        const float x = (canvas.min.x+canvas.max.x)*.5f;
        const float y = (canvas.min.y+canvas.max.y)*.5f;
        auto& draw = *ImGui::GetForegroundDrawList();
        draw.AddRectFilled(canvas.min,canvas.max,IM_COL32(0,0,0,120));
        draw.AddRectFilled({x-166*unit,y-54*unit},{x+166*unit,y+54*unit},IM_COL32(19,22,30,250),7*unit);
        const auto extent = face->CalcTextSizeA(20,FLT_MAX,0,t.question);
        draw.AddText(face,20*unit,{x-extent.x*.5f*unit,y-35*unit},IM_COL32(255,238,185,255),t.question);
        controls.Draw(face,x,y+4*unit,unit,t.wait,t.end);
    }
};

}
