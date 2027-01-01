#pragma once

#include "RoomChoice.hpp"
#include <eagler/overlay/RoomRestartVote.hpp>
#include <SDL3/SDL.h>
#include <algorithm>
#include <cfloat>
#include <utility>

namespace eagler::overlay::detail {

// The host supplies the same mapped actions for keyboard and gamepad.
// A touch is a separate choice, never a synthetic game key.
class RoomRestartPanel {
    struct Text {
        const char *question, *tally, *yes, *no, *countdown, *rejected, *expired, *cancelled;
    };
    static constexpr Text labels[]{
        {"重新开始本局？", "%u/%u 人同意    剩余 %u 秒", "同意", "拒绝", "%u 秒后重新开始",
         "有玩家拒绝，继续本局", "重开投票超时", "重开投票已取消"},
        {"Restart this game?", "%u/%u agreed    %u s left", "Accept", "Decline", "Restarting in %u s",
         "Restart declined", "Restart vote timed out", "Restart vote cancelled"},
        {"最初からやり直しますか？", "%u/%u 人が賛成    残り %u 秒", "賛成", "反対", "%u 秒後に再開",
         "反対票があり、やり直しません", "投票時間が終了しました", "投票が取り消されました"}
    };

    RoomRestartVote vote;
    std::optional<RoomRestartBallot> ballot;
    int language = 0;
    bool submitted = false, focused = true;
    RoomChoice controls;

    bool Eligible() const {
        return vote.canVote && vote.status == "voting" && SDL_GetTicks() < vote.deadlineMs;
    }
    void Submit(int choice) {
        if (focused && WantsInput() && choice >= 0) {
            ballot = RoomRestartBallot{vote.id, choice == 0};
            submitted = true;
            Disarm();
        }
    }

public:
    static void AppendGlyphs(std::string& glyphs) {
        for (auto& t : labels)
            for (auto text : {t.question,t.tally,t.yes,t.no,t.countdown,t.rejected,t.expired,t.cancelled})
                glyphs += text;
    }
    void Disarm() { controls.Disarm(); }
    void CancelInput() { controls.CancelInput(); }
    void Focus(bool active) {
        focused = active;
        CancelInput();
    }
    void Set(RoomRestartVote next, int (*resolve)(int)) {
        if (next.id != vote.id || next.status != vote.status || next.canVote != vote.canVote) {
            Disarm();
            ballot.reset();
        }
        if (next.id != vote.id) submitted = false;
        if (!next.id.empty() && (next.id != vote.id || next.locale != vote.locale))
            language = resolve(next.locale);
        vote = std::move(next);
    }
    std::optional<RoomRestartBallot> Take() {
        if (!Eligible()) ballot.reset();
        return std::exchange(ballot,std::nullopt);
    }
    bool Visible() const {
        return !vote.id.empty() && (vote.status == "voting" || vote.status == "countdown" ||
            ((vote.status == "rejected" || vote.status == "expired" || vote.status == "cancelled") &&
             SDL_GetTicks() < vote.deadlineMs));
    }
    bool WantsInput() const { return !vote.id.empty() && !submitted && Eligible(); }

    void Navigate(std::uint16_t held, std::uint16_t edge, RoomMenuBindings keys) {
        if (focused) Submit(controls.Navigate(held,edge,keys,1));
    }

    bool BeginPointer(float x, float y) {
        return focused && WantsInput() && controls.BeginPointer(x,y);
    }
    bool UpdatePointer(float x, float y, bool up, bool cancelled = false) {
        if (!controls.Captured()) return false;
        Submit(controls.UpdatePointer(x,y,up,cancelled));
        return true;
    }

    void Draw(HudRect canvas, float scale, ImFont* bold, bool waiting, bool menu) {
        if (!Visible()) return;
        const bool voting = vote.status == "voting";
        const bool interactive = !menu && focused && WantsInput();
        if (!interactive) Disarm();
        const auto now = SDL_GetTicks();
        const auto seconds = now >= vote.deadlineMs ? 0u : unsigned(1 + (vote.deadlineMs - now - 1) / 1000);
        const auto& text = labels[language];
        char progress[128];
        if (voting) SDL_snprintf(progress,sizeof(progress),text.tally,vote.accepted,vote.players,seconds);
        else if (vote.status == "countdown") SDL_snprintf(progress,sizeof(progress),text.countdown,seconds);
        const auto title = voting ? text.question : vote.status == "countdown" ? progress :
                           vote.status == "rejected" ? text.rejected :
                           vote.status == "expired" ? text.expired : text.cancelled;
        auto& draw = *ImGui::GetForegroundDrawList();
        auto* regular = ImGui::GetFont();
        if (!bold) bold = regular;
        const float unit = std::min({scale,(canvas.max.x - canvas.min.x) / 348,
                                   (canvas.max.y - canvas.min.y) / 192});
        if (unit <= 0) return;
        const float cx = (canvas.min.x + canvas.max.x) * .5f;
        const float y = canvas.min.y + (waiting ? 82 : 24) * unit;
        const float height = interactive ? 104 : voting ? 58 : 38;
        draw.AddRectFilled({cx-166*unit,y},{cx+166*unit,y+height*unit},IM_COL32(19,22,30,246),7*unit);
        auto center = [&](ImFont* font, const char* label, float size, float x, float top, ImU32 color) {
            auto extent = font->CalcTextSizeA(size,FLT_MAX,0,label);
            draw.AddText(font,size*unit,{cx+(x-extent.x*.5f)*unit,y+top*unit},color,label);
        };
        center(bold,title,19,0,9,IM_COL32(255,238,185,255));
        if (voting) center(regular,progress,16,0,33,IM_COL32(234,238,246,255));
        if (interactive) controls.Draw(bold,cx,y+56*unit,unit,text.yes,text.no);
    }
};

}
