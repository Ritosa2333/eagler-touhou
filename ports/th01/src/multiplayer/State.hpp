#pragma once
#include "../Menus.hpp"

namespace th01 {
struct Rules {
    unsigned players = 2, host = 0;
    bool compensation = false, restartVote = false, qa = false;
};

// Everything here belongs to the simulation clock. Rendering and delivery
// of sound or scores are separate and are never called by a replayed step.
struct RoomState {
    unsigned frame = 0, resultFrames = 0;
    int pauseWait = 0;
    unsigned previous[3]{};

    template<class Game>
    bool Step(Game& game, const Rules& rules, const unsigned (&input)[3]) {
        const int menu = game.Get(50), phase = game.Get(0);
        if (phase!=2 || menu) resultFrames=0;
        const unsigned edge = input[rules.host] & ~previous[rules.host];
        bool pause = false;
        for (unsigned i=0; i<rules.players; ++i) {
            pause |= bool(input[i] & ~previous[i] & 128);
            previous[i]=input[i];
        }
        ++frame;
        if (pauseWait) {
            const bool quit = pauseWait<0;
            pauseWait += quit ? 1 : -1;
            if (!pauseWait) {
                if (quit) game.Open(4,rules.compensation);
                game.Overlay(false);
            }
            return false;
        }
        bool handled = false, vote = false;
        if (!menu && pause) {
            game.Open(3,rules.compensation);
            handled=true;
        } else if (menu) {
            // Only the host navigates menus. Continue selects Yes, with
            // confirmation on a separate key edge.
            const int key = (edge&256) && menu==9 ? 0 : MenuKey(edge,menu);
            if (key>=0) {
                const int action = game.Select(key);
                if (menu==3 && (action==2 || game.Get(50)==4)) {
                    pauseWait = action==2 ? 20 : -20;
                    if (action!=2) game.Open(0,rules.compensation);
                    game.Overlay(true);
                }
                if (action==1) {
                    if (rules.restartVote) vote=true;
                    else {
                        pauseWait=0;
                        resultFrames=0;
                        game.Reset();
                    }
                }
                if (action==3) game.Open(1,rules.compensation);
                handled=true;
            }
        } else if (phase==2 && resultFrames>=24 && (edge&(4|64))) {
            game.Continue();
            handled=true;
        }
        if (rules.qa && !menu) game.Debug(edge,rules.players);
        if (!handled) game.Step(PlayButtons(input[0]),PlayButtons(input[1]),PlayButtons(input[2]));
        if (!menu && phase==2 && game.Get(0)==2) ++resultFrames;
        return vote;
    }

    unsigned Checksum(unsigned hash, unsigned players) const {
        const auto add = [&](unsigned value) {
            for (unsigned i=0; i<4; ++i) hash = (hash ^ ((value >> (8*i)) & 255)) * 16777619u;
        };
        add(frame);
        add(resultFrames);
        add(unsigned(pauseWait));
        if (frame) for (unsigned i=0; i<players; ++i) add(previous[i]);
        return hash;
    }
};
}
