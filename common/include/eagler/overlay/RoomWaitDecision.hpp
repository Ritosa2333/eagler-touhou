#pragma once

#include <string>

namespace eagler::overlay {

// The renderer owns input focus and navigation. Only the room's receipt
// can complete an outstanding decision, even if gameplay resumes meanwhile.
class RoomWaitDecision {
    enum class State { Waiting, Asking, Confirmed, Sending, Failed };
    State state = State::Waiting;
    int language = 0;

public:
    struct Text {
        const char *question, *wait, *end, *sending, *failed;
    };
    static constexpr Text labels[]{
        {"将结束全队本局", "继续等待", "确认退出", "正在通知全队…", "未收到确认，请重试"},
        {"End this run for everyone?", "Keep waiting", "End for all", "Notifying the team…", "No reply. Please retry."},
        {"全員のプレイを終了しますか？", "待機を続ける", "終了する", "全員に通知中…", "応答なし。再試行してください"}
    };

    const Text& Labels() const { return labels[language]; }
    static void AppendGlyphs(std::string& glyphs) {
        for (auto& t : labels)
            for (auto text : {t.question,t.wait,t.end,t.sending,t.failed}) glyphs += text;
    }
    bool Asking() const { return state == State::Asking; }
    bool Pending() const { return state == State::Confirmed || state == State::Sending; }
    bool HasNotice() const { return Pending() || state == State::Failed; }
    const char* Notice(const char* waiting) const {
        const auto& t = Labels();
        return Pending() ? t.sending : state == State::Failed ? t.failed : waiting;
    }
    bool Ask(int locale) {
        if (Pending() || Asking()) return false;
        language = locale;
        state = State::Asking;
        return true;
    }
    bool Choose(int choice) {
        if (!Asking() || choice < 0) return false;
        state = choice == 1 ? State::Confirmed : State::Waiting;
        return true;
    }
    void CancelInput() {
        if (Asking()) state = State::Waiting;
    }
    void Resume() {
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
};

}
