#include <eagler/netplay/RoomRestartVote.hpp>
#include "PauseMenu.hpp"

namespace th13 {

bool PauseMenu::check(bool ok, const char* reason) {
    if (!ok && error.empty()) error = reason;
    return ok;
}

bool PauseMenu::interrupt(u32 handle, i32 label, bool immediate) {
    return check(animations.interrupt(handle, label, immediate), "Pause animation interrupt failed");
}

bool PauseMenu::child(i32 script, i32 label) {
    auto* root = animations.registry.find(state.menu_animation);
    if (!root) {
        state.menu_animation = 0;
        return true;
    }
    auto* vm = animations.registry.find_child_script(*root, script, 0);
    return !vm || interrupt(animations.registry.handle(*vm), label);
}

bool PauseMenu::navigate(u32 pressed, u32 repeated, i32 label) {
    auto& menu = state.menu;
    menu.previous = menu.cursor;
    if ((pressed | repeated) & 0x10) menu.move(-1);
    if ((pressed | repeated) & 0x20) menu.move(1);
    if (!menu.error.empty()) return check(false, "Pause cursor movement failed");
    return menu.previous == menu.cursor ||
           (interrupt(state.menu_animation, i32(i16(menu.cursor)) + label) && host.sound(10));
}

// front132: 120/121/122/154/123；front133: 124/125/126（槽 0/1/4）；
// front134: 127/128（槽 1/4）；
// front142: 137/138/139/140/141。槽号同时决定 interrupt 7+slot。
i32 PauseMenu::entry_script(i32 entry) const {
    if (state.screen == PauseScreen::GameOver) return 137 + entry;
    if (state.screen == PauseScreen::PracticeEnd) return entry == 4 ? 128 : 127;
    if (state.practice) return entry == 4 ? 126 : 124 + entry;
    constexpr i32 scripts[] = {120, 121, 122, 154, 123};
    return scripts[entry];
}

bool PauseMenu::configure_entries() {
    auto& menu = state.menu;
    // 0x440960 态 0x17/0x18 共用三项菜单（0x19）：0 标题 / 1 录像保存 /
    // 2 重试。态 0x18（BGameOver）在 0x15030(0) 之后追加 0x15030(2)，默认
    // 光标落重试；没有续关项，不能 Continue。
    if (state.screen == PauseScreen::ExtraEnd || state.screen == PauseScreen::BGameOver) {
        menu.count=3; menu.wrapping=true; menu.disabled_count=0;
        if (!state.can_save_replay && !menu.disable(1)) return false;
        menu.select(state.screen == PauseScreen::BGameOver ? 2 : 0);
        return true;
    }
    menu.count = 5;
    menu.wrapping = true;
    menu.disabled_count = 0;
    // 43e780 disables save/options in practice; 43fa90 disables save after
    // a continue. PracticeEnd cannot resume.
    for (i32 entry : {2, 3}) {
        if ((entry == 2 && state.can_save_replay && !state.practice) ||
            (entry == 3 && state.can_open_options && !state.practice && state.screen != PauseScreen::PracticeEnd)) continue;
        if (!menu.disable(entry) ||
            (((!state.practice && state.screen != PauseScreen::PracticeEnd) ||
              state.screen == PauseScreen::GameOver) &&
             !child(entry_script(entry), 14))) return false;
    }
    if ((state.screen == PauseScreen::PracticeEnd ||
         (state.screen == PauseScreen::GameOver && !state.can_continue)) &&
        (!menu.disable(0) || !child(entry_script(0), 14))) return false;
    menu.select((state.screen == PauseScreen::PracticeEnd ||
                 (state.screen == PauseScreen::GameOver && !state.can_continue)) ? 1 : 0);
    return true;
}

bool PauseMenu::close() {
    return interrupt(state.menu_animation, 1) &&
           interrupt(state.snapshot_animation, 1);
}

bool PauseMenu::open_replay_slots() {
    // 0043fd04: hide the Game Over menu tree while the replay overlay owns input.
    if (!check(animations.pause(state.menu_animation, true), "Replay menu hide failed"))
        return false;
    state.replay_slot = 1;
    state.replay_name.clear();
    state.name_is_result = false;
    state.select_phase(17);
    return true;
}

bool PauseMenu::update(u32 pressed, u32 repeated) {
    if (!error.empty()) return false;
    auto& menu = state.menu;
    const i32 age = state.age.current;
    auto phase = [&](i32 next) { state.select_phase(next); };
    switch (state.phase) {
    case 0:  // 入场延迟后展开菜单
        if (age <= 9) break;
        if ((state.screen == PauseScreen::ExtraEnd || state.screen == PauseScreen::GameOver) && state.result_needs_name) {
            state.name_is_result=true;
            seed_result_name(host.last_result_name(), state.replay_name, state.name_cursor);
            state.result_needs_name=false; phase(18); break;
        }
        phase(6);
        if (!interrupt(state.menu_animation, 3, true) || !configure_entries()) return false;
        return
               interrupt(state.menu_animation, i32(i16(menu.cursor)) + 7);
    case 6:
        if (!navigate(pressed, repeated, 7)) return false;
        if (pressed & 0x80001) {
            if (!host.sound(7)) return false;
            if (state.screen == PauseScreen::ExtraEnd || state.screen == PauseScreen::BGameOver) {
                // 440960 state19: title, replay, retry (shared by 0x17/0x18).
                if (menu.cursor == 2 && Netplay::RequestRoomRestart()) return true;
                state.selected_action = menu.cursor == 0 ? 1 : menu.cursor == 1 ? 2 : 4;
                if (menu.cursor == 1) return open_replay_slots();
                if (!close()) return false;
                phase(16); return true;
            }
            if (state.screen == PauseScreen::Pause && menu.cursor == 4 && Netplay::RequestRoomRestart()) return true;
            state.selected_action = menu.cursor;
            if (state.screen == PauseScreen::GameOver && menu.cursor == 2)
                return open_replay_slots();
            if (menu.cursor == 0 || state.screen == PauseScreen::GameOver) {
                if (menu.cursor != 2 && menu.cursor != 3 && !close()) return false;
                phase(16);
            } else {
                if (!child(entry_script(menu.cursor), 6)) return false;
                // 43e97e/43ea10: flash the selected child with label6 even
                // for GameInf+74 != 0; that mode skips the Yes/No phase.
                phase(state.practice ? 16 : 8);
            }
            return true;
        }
        // 43e780 state 3: R selects retry and Q selects title directly.
        if (state.screen == PauseScreen::Pause &&
            (pressed & (0x10000u | 0x200000u))) {
            if (!(pressed & 0x10000u) && Netplay::RequestRoomRestart()) return true;
            state.selected_action = (pressed & 0x10000u) ? 1 : 4;
            menu.select(state.selected_action);
            if (!host.sound(7) || !close()) return false;
            phase(16);
            return true;
        }
        if ((pressed & 0x100) && state.screen == PauseScreen::Pause) {
            if (!close()) return false;
            state.selected_action = 0;
            phase(16);
        } else if ((pressed & 0x102) && (state.screen == PauseScreen::GameOver || state.screen == PauseScreen::PracticeEnd)) {
            // GameOver 与 PracticeEnd 不能用 Esc 恢复一个已经结束的对局。
            menu.select(1);
            return interrupt(state.menu_animation, 8) && host.sound(9);
        }
        break;
    case 8:
        if (age < 20) break;
        if (!interrupt(state.menu_animation, 14, true)) return false;
        menu.count = 2;
        menu.disabled_count = 0;
        menu.select(1);  // 原版默认 No，不能误触重开/回标题。
        if (!interrupt(state.menu_animation, 16)) return false;
        phase(9);
        break;
    case 9:
        if (!navigate(pressed, repeated, 15)) return false;
        if (pressed & 0x80001) {
            if (!child(menu.cursor == 0 ? 130 : 131, 6) ||
                !host.sound(menu.cursor == 0 ? 7 : 9)) return false;
            phase(10);
        } else if (pressed & 0x102) {
            if (!host.sound(9)) return false;
            if (menu.cursor == 0) {
                menu.select(1);
                return interrupt(state.menu_animation, 16);
            }
            if (!child(131, 6)) return false;
            phase(10);
        }
        break;
    case 10:
        if (age < 20) break;
        if (menu.cursor == 0) {
            if (state.selected_action != 2 && state.selected_action != 3 && !close()) return false;
            phase(16);
        } else {
            const i32 selected = state.selected_action;
            if (!interrupt(state.menu_animation, 3, true) || !configure_entries()) return false;
            menu.select(selected);
            if (!interrupt(state.menu_animation, 7 + selected)) return false;
            phase(6);
        }
        break;
    case 16:  // 动画收场后执行所选动作
        if (age < 12) break;
        if (state.selected_action == 2) {
            return open_replay_slots();
        }
        if (state.selected_action == 3) {
            state.option_row = 0; phase(19); break;
        }
        if (!check(host.finish_selection(state.selected_action), "Pause selected action failed"))
            return false;
        if (state.selected_action == 2 || state.selected_action == 3) {
            const i32 selected = state.selected_action;
            if (!interrupt(state.menu_animation, 3, true) || !configure_entries()) return false;
            menu.select(selected);
            if (!interrupt(state.menu_animation, 7 + selected)) return false;
            phase(6);
            break;
        }
        state.select(PauseScreen::Inactive);
        break;
    case 17: { // 43e780 state9: select one of 25 replay slots.
        if (age <= 9) break;
        const i32 previous_slot = state.replay_slot;
        if ((pressed | repeated) & 0x10) state.replay_slot = (state.replay_slot + 23) % 25 + 1;
        if ((pressed | repeated) & 0x20) state.replay_slot = state.replay_slot % 25 + 1;
        if (state.replay_slot != previous_slot && !host.sound(10)) return false;
        if (pressed & 0x80001) {
            if (!host.sound(7)) return false;
            seed_result_name(host.last_result_name(), state.replay_name, state.name_cursor);
            phase(18);
        }
        else if (pressed & 0x102) {
            if (!host.sound(9)) return false;
            if (state.screen == PauseScreen::ExtraEnd ||
                state.screen == PauseScreen::BGameOver ||
                state.screen == PauseScreen::GameOver) {
                // 0043ff97: restore the same menu and its Save Replay selection.
                if (!check(animations.pause(state.menu_animation, false), "Replay menu restore failed"))
                    return false;
                menu.select(state.screen == PauseScreen::GameOver ? 2 : 1);
                if (!interrupt(state.menu_animation, 7 + menu.cursor)) return false;
                phase(6); break;
            }
            if (!close()) return false;
            state.selected_action=1; phase(16);
        }
        break;
    }
    case 18: { // Name entry, up to eight characters.
        if (age <= 9) break;
        constexpr i32 count = 91;
        const i32 previous_cursor = state.name_cursor;
        if ((pressed | repeated) & 0x10) state.name_cursor=(state.name_cursor+count-13)%count;
        if ((pressed | repeated) & 0x20) state.name_cursor=(state.name_cursor+13)%count;
        if ((pressed | repeated) & 0x40) state.name_cursor=(state.name_cursor+(state.name_cursor%13 == 0 ? 12 : count-1))%count;
        if ((pressed | repeated) & 0x80) state.name_cursor=(state.name_cursor+(state.name_cursor%13 == 12 ? count-12 : 1))%count;
        // 光标有位移即 sound(10)：0x43fa90 态 0x13（0x4403e3 先存 +0x114 旧值，
        // 位移才 0x4403f1）/态 0x12（0x44010c）/0x43e780 态 10（0x43f0fb）三路同式。
        if (state.name_cursor != previous_cursor && !host.sound(10)) return false;
        if (pressed & 0x80001) {
            if (state.name_cursor == 89) {
                // 网格 DEL 非空名：计分命名（态 0x13）走共享尾 0x43ff55 → sound(7)；
                // 回放保存命名（态 0x12 0x440217 / 0x43e780 态 10 0x43f205）→
                // sound(9)。空名两路都无操作也无音效（0x4404a3/0x44020a/0x43f1f8）。
                if (!state.replay_name.empty()) {
                    state.replay_name.pop_back();
                    if (!host.sound(state.name_is_result ? 7 : 9)) return false;
                }
            } else if (state.name_cursor == 90) {
                // END：计分命名（态 0x13）名字落榜后直接落入 LAB_00440520 建续关
                // 菜单，无音效；回放保存命名（态 0x12 0x440244 / 0x43e780 态 10
                // 0x43f231：lea edx,[eax-0x49] = 0x5a-0x49 = 17）保存前 sound(17)。
                if (!state.name_is_result && !host.sound(17)) return false;
                if (state.name_is_result) {
                    // LAB_00440520（0x43fa90 态 0x13 END 路径）：录入完成才建
                    // 菜单脚本 142（进榜路径 open() 延迟未建）→ 态 0xf 续关菜单。
                    if (!state.menu_animation) {
                        state.menu_animation = animations.create(
                            state.front_bank, kGameOverMenuScript, -1, 4);
                        if (!state.menu_animation)
                            return check(false, animations.error.c_str());
                        if (auto* vm = animations.registry.find(state.menu_animation))
                            vm->visual.render_flags &= ~0xc000u;
                    }
                    if (!host.record_result_name(state.replay_name) ||
                        !interrupt(state.menu_animation,3,true) || !configure_entries()) return false;
                    phase(6); break;
                }
                if (!host.save_replay_slot(state.replay_slot,state.replay_name)) return false;
                phase(17);
            } else {
                const char ch=state.name_cursor == 88 ? ' ' : kResultNameCharacters[state.name_cursor];
                if (state.replay_name.size() < 8) state.replay_name += ch;
                else state.replay_name[7]=ch;
                if (state.replay_name.size() >= 8) state.name_cursor=90;
                // 字符/空格录入：三路共尾 sound(7)（0x43ff55 / 0x440174 / 0x43f162）。
                if (!host.sound(7)) return false;
            }
        } else if (pressed & 0x102) {
            // Esc：计分命名（态 0x13 0x4405b7）非空名退格才 sound(9)，空名原地
            // 不动；回放保存命名（态 0x12 0x44018e / 0x43e780 态 10 0x43f17c）
            // 先 sound(9)（空名也响），空名退回选槽。
            if (state.name_is_result) {
                if (!state.replay_name.empty()) {
                    state.replay_name.pop_back();
                    if (!host.sound(9)) return false;
                }
            } else {
                if (!host.sound(9)) return false;
                if (!state.replay_name.empty()) state.replay_name.pop_back();
                else phase(17);
            }
        }
        break;
    }
    case 19:
        if ((pressed | repeated) & 0x30) state.option_row ^= 1;
        if ((pressed | repeated) & 0x40) { if (!host.change_option(state.option_row,-5)) return false; }
        if ((pressed | repeated) & 0x80) { if (!host.change_option(state.option_row,5)) return false; }
        if (pressed & (0x80001|0x102)) { if (!configure_entries()) return false; phase(6); }
        break;
    }
    return true;
}

}  // namespace th13
