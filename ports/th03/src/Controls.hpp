#pragma once

#include <array>
#include <cstdint>

namespace th03::host {

struct FireControl {
    bool held = false, charging = false, selectionHeld = false;
    unsigned selectionDelay = 0, selectionRemaining = 0;
    std::uint64_t next = 0;

    // Selection can miss a short tap during the other player's confirmation.
    bool Select(bool pressed) {
        if (pressed && !selectionHeld) {
            selectionDelay = 4;
            selectionRemaining = 60;
        }
        selectionHeld = pressed;
        held = charging = false;
        if (selectionDelay) {
            --selectionDelay;
            return false;
        }
        if (selectionRemaining) {
            --selectionRemaining;
            return true;
        }
        return pressed;
    }

    bool Sample(bool rapid, bool charge, std::uint64_t frame, bool enabled) {
        selectionHeld = false;
        selectionDelay = selectionRemaining = 0;
        if (!enabled) {
            *this = {};
            return rapid || charge;
        }
        if (charge) {
            held = false;
            charging = true;
            return true;
        }
        // Three released frames are required, also after releasing charge.
        const bool shot = !charging && rapid && (!held || frame >= next);
        if (charging) next = frame + 3;
        if (shot) next = frame + 4;
        charging = false;
        held = rapid;
        return shot;
    }
};

struct Input {
    std::uint16_t first = 0, second = 0, system = 0;
    std::uint8_t charge = 0;
};

struct SoloControls {
    FireControl fire;
    bool playing = false;
    std::uint64_t frame = 0;

    Input Prepare(unsigned buttons, int scene, unsigned options) {
        if (playing != (scene == 9)) {
            playing = scene == 9;
            fire = {};
        }
        const bool shot = fire.Sample(buttons & 512, buttons & 32, frame++, playing && (options & 1));
        Input input;
        input.first = (buttons & 31) | (shot ? 32 : 0);
        input.system = input.first | (buttons & 128 ? 0x1000 : 0) | (buttons & 256 ? 0x2000 : 0);
        input.charge = (buttons & 32) != 0;
        return input;
    }
};

struct PauseMenu {
    int owner = -1;
    unsigned choice = 0;
    bool allowed = false;
    std::array<unsigned, 2> previous{};

    struct Result {
        int seat = -1;
        unsigned action = 0; // resume, forfeit round, forfeit match
        bool restartRequested = false;
    };

    Result Advance(const std::array<unsigned, 2>& buttons, int scene, bool canSurrender, bool restartVote) {
        std::array<unsigned, 2> edge{};
        for (int i = 0; i < 2; ++i) {
            const auto value = buttons[i] & 4095;
            edge[i] = value & ~previous[i];
            previous[i] = value;
        }
        if (owner < 0) {
            if (scene == 9 && ((edge[0] | edge[1]) & 128)) {
                owner = (edge[0] & 128) ? 0 : 1;
                choice = 0;
                allowed = canSurrender;
            }
            return {};
        }
        const unsigned value = previous[owner], pressed = edge[owner];
        unsigned action = 0;
        if (pressed & 128) action = 1;
        else if (value & 2048) {
            const unsigned selected = value & 3;
            if (selected == 1 || allowed) action = selected;
        } else if (allowed && (pressed & 1)) choice = (choice + 2) % 3;
        else if (allowed && (pressed & 2)) choice = (choice + 1) % 3;
        else if (pressed & (512 | 256)) action = choice + 1;
        if (!action) return {};
        if (action == 3 && restartVote) return {owner, 0, true};
        const auto seat = owner;
        owner = -1;
        return {seat, action};
    }
};

struct MatchControls {
    std::array<FireControl, 2> fire{};
    PauseMenu pause;

    struct Frame {
        Input input;
        PauseMenu::Result menu;
    };

    Frame Prepare(std::array<unsigned, 2> buttons, std::uint64_t frame, int scene,
                  bool canSurrender, bool restartVote) {
        Frame prepared{};
        prepared.menu = pause.Advance(buttons, scene, canSurrender, restartVote);
        if (pause.owner >= 0 || prepared.menu.action) {
            fire = {};
            return prepared;
        }
        auto lane = [&](int seat) -> std::uint16_t {
            const auto bits = buttons[seat];
            const bool rapid = bits & 512, charge = bits & 32;
            const bool shot = scene == 3 ? fire[seat].Select(rapid || charge)
                : fire[seat].Sample(rapid, charge, frame, !(bits & 1024));
            return (bits & 31) | (shot ? 32 : 0);
        };
        auto& input = prepared.input;
        input.first = lane(0);
        input.second = lane(1);
        input.system = input.first | (scene != 9 && (buttons[0] & 128) ? 0x1000 : 0)
                       | (buttons[0] & 256 ? 0x2000 : 0);
        input.charge = (buttons[0] & 32 ? 1 : 0) | (buttons[1] & 32 ? 2 : 0);
        return prepared;
    }
};

} // namespace th03::host
