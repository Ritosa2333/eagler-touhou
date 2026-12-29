#pragma once

namespace th01 {
constexpr int MenuKey(unsigned edge, int menu) {
    return edge&16 ? 0 : edge&32 ? 1 : edge&1 ? 2 : edge&2 ? 3 :
           edge&64 ? (menu==12 ? 6 : 4) : edge&4 ? 4 : edge&(8|128) ? 5 : -1;
}

constexpr unsigned PlayButtons(unsigned input) {
    return (input & 15) | ((input & 4096) ? 16 : 0) | (input & 0xffff8000u);
}

struct Solo {
    enum { None = -1, Opening = -2, Pause = -3, Continue = -4 };
    unsigned previous = 0, blocked = 0;
    double resultSince = -1;

    bool Ready(double now) const { return resultSince >= 0 && now - resultSince >= 450; }

    // The browser samples menu gestures on display ticks. A press during
    // an opening or fade cannot launch a ball on the first gameplay tick.
    int Sample(int menu, int phase, unsigned input, unsigned local, bool opening,
               bool scene, bool waiting, double now) {
        if (phase==2 && !menu) {
            if (resultSince<0) resultSince=now;
        } else resultSince=-1;
        const auto edge = input & ~previous;
        previous=input;
        if (opening || scene) blocked=local;
        else blocked &= PlayButtons(input) & 31;
        if (opening) return edge ? Opening : None;
        if (scene || waiting) return None;
        if (menu) return MenuKey(edge,menu);
        if (edge&128) return Pause;
        if ((edge&(4|64)) && phase>=2 && (phase!=2 || Ready(now))) return Continue;
        return None;
    }
};
}
