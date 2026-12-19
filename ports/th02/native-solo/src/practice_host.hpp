#pragma once
#include "menu.hpp"
#include "practice/controller.hpp"

namespace soew {
inline bool open_practice_from_shot(PracticePanel &panel,PracticeMenu &menu,Menu &native){
    if(!native.practice_shot_select()||!native.shot_confirmed)return false;
    panel.open(menu);
    panel.shot=native.shot;
    native.shot_screen=native.shot_confirmed=false;
    menu.allowed=false;
    return true;
}
inline constexpr std::array practice_settings={Menu::Option::Hitboxes,Menu::Option::Autofire};
static_assert(practice_settings.size()==PracticeToolsPanel::setting_count);
inline bool apply_practice_setting(Menu &menu,PracticeToolsPanel::Row item,int delta=1){
    using P=PracticeToolsPanel;
    if(item.kind==P::Kind::Language)menu.set_option(Menu::Option::Language,static_cast<int>(P::choices[item.index]));
    else if(item.kind==P::Kind::Setting)menu.adjust_option(practice_settings[item.index],delta);
    else return false;
    return true;
}
}
