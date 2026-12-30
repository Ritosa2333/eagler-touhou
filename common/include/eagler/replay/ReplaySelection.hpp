#pragma once
#include "SdlRecording.hpp"
#include <cstdint>

namespace eagler::replay {

// Only used by local result menus. The original name editor still owns the
// final write. It receives one confirm edge after the slot has been checked.
class ReplaySelection {
    static constexpr std::uint32_t confirm = 0x80001, cancel = 0x102, directions = 0xf0;
public:
    enum class Notice { None, Prompt, Dismiss, Changed, Failed };

    void Reset() { *this = {}; }

    // Overlay ownership can hide a physically held button. Ignore the
    // resulting false release, then wait for neutral after the handoff.
    template<class Input, class Catalog, class Gestures>
    Notice FilterWithTouch(int slot, bool editing, Input& input, Catalog catalog,
                           bool editorVisible, Gestures& gestures, bool captured) {
        if (slot >= 0 && captured) {
            release_ = true;
            gestures.cancel();
            input.held = input.pressed = input.repeated = 0;
            return Notice::None;
        }
        if (slot >= 0 && ((editing && !editorVisible) || (input.pressed & (confirm | cancel))
                         || ((input.pressed | input.repeated) & directions)))
            gestures.cancel_menu_tap();
        const auto notice = Filter(slot,editing,input,catalog,editorVisible);
        if (notice != Notice::None) gestures.cancel();
        return notice;
    }

    // Pass a copy of the menu input. Keep the physical edge detector intact
    // so a held key or touch cannot also confirm, type or submit a name.
    template<class Input, class Catalog>
    Notice Filter(int slot, bool editing, Input& input, Catalog catalog, bool editorVisible = true) {
        if (slot < 0 || slot >= 25 || (slot_ >= 0 && slot != slot_)) {
            const bool hide = prompting_;
            Reset();
            if (hide) input.held = input.pressed = input.repeated = 0;
            return hide ? Notice::Dismiss : Notice::None;
        }
        const auto accept = input.pressed & confirm;
        const bool reject = (input.pressed & cancel) != 0;
        const auto consume = [&] { input.held = input.pressed = input.repeated = 0; };

        // Cancelled in the editor. Discard the old permission even when
        // the player immediately selects the same slot again.
        if (!editing && !prompting_ && slot_ >= 0) Reset();
        if (release_) {
            release_ = (input.held & (confirm | cancel)) != 0;
            consume();
            return Notice::None;
        }
        if (editing) {
            // Never submit a name before the grid is visible, or while a
            // direction is moving the cursor onto the final character.
            if (!editorVisible) consume();
            else if (reject || ((input.pressed | input.repeated) & directions)) input.pressed &= ~confirm;
            return Notice::None;
        }
        if (reject) {
            if (!prompting_) {
                input.pressed &= ~confirm;
                return Notice::None;
            }
            consume();
            Reset();
            release_ = true;
            return Notice::Dismiss;
        }
        if (!accept) {
            if (prompting_) consume();
            return Notice::None;
        }

        // Freeze the highlighted row, including simultaneous direction and
        // confirm. Inspect the directory only on selection or confirmation.
        consume();
        release_ = true;
        slot_ = slot;
        const auto choice = prompting_ ? catalog().Confirm(selection_) : catalog().Begin(slot,selection_);
        if (choice == SdlRecording::Choice::Occupied && !prompting_) {
            prompting_ = true;
            return Notice::Prompt;
        }
        if (choice != (prompting_ ? SdlRecording::Choice::Occupied : SdlRecording::Choice::Empty)) {
            Reset();
            release_ = true;
            return choice == SdlRecording::Choice::Failed ? Notice::Failed : Notice::Changed;
        }
        prompting_ = false;
        input.held = input.pressed = accept;
        return Notice::Dismiss;
    }

    SdlRecording::Result Save(SdlRecording& files, SdlRecording::Target& target, int slot,
                              const void* bytes, std::size_t length) {
        const auto result = files.Save(target,slot,bytes,length,selection_);
        Reset();
        release_ = true;
        return result;
    }

private:
    SdlRecording::Selection selection_{};
    int slot_ = -1;
    bool prompting_ = false, release_ = false;
};

} // namespace eagler::replay
