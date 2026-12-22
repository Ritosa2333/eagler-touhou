#pragma once
#include "practice_panel.hpp"
#include "practice_tools_panel.hpp"
#include "session.hpp"
#include "store.hpp"

namespace soew {
struct PracticeController {
    // An active drag points into this controller's own windows.
    PracticeController()=default;
    PracticeController(const PracticeController &)=delete;
    PracticeController &operator=(const PracticeController &)=delete;

    PracticeMenu menu;
    PracticePanel panel;
    PracticeAssist assist;
    PracticeToolsPanel tools;
    PracticeDrag drag;
    std::optional<PracticeStore> store;
    std::optional<PracticeSession> session;
    std::optional<std::uint32_t> last_seed;
    bool visible=false,result=false,escape=false;
    int choice=0;

    // A removed v4 Road Only entry loads as StageStart for format migration.
    // Keep the original file until the player chooses a replacement.
    std::string target_error()const{
        if(store&&store->removed_section&&menu.spec.stage==store->saved.stage&&menu.spec.section==store->saved.section)
            return "Target not implemented";
        return validate_practice(menu.spec,menu.capabilities);
    }
    enum class Command { None, Start, ReturnToShot, Save };
    template<class Generator>
    Command update(unsigned input,Generator generate){
        const auto before=menu.spec;
        using A=PracticeMenu::Action;
        const auto page=panel.page;
        const auto action=panel.update(menu,input,store&&store->has_saved_target());
        if(action==A::Back){visible=false;return Command::ReturnToShot;}
        if(action==A::NewSeed)menu.spec.seed=generate();
        const bool opened=page!=panel.page&&panel.page==PracticePanel::Page::Setup;
        if(opened||before!=menu.spec||action==A::Start){
            const auto error=target_error();
            if(!error.empty()){menu.warning=error;return Command::None;}
            if(opened||before.section!=menu.spec.section||before.chapter_id!=menu.spec.chapter_id||
               before.boss_phase!=menu.spec.boss_phase)menu.warning.clear();
        }
        if(action==A::Start)return Command::Start;
        return menu.spec==before?Command::None:Command::Save;
    }
    bool save(){
        if(!store)return true;
        if(auto error=target_error();!error.empty()){menu.warning=error;return false;}
        if(store->save(menu.spec))return true;
        menu.warning=store->warning;
        return false;
    }
    void enter(const PracticeSpec &recipe,std::uint32_t seed){
        session.emplace(recipe,seed);
        result=escape=visible=false;
    }
    void leave(bool title){
        session.reset();
        assist.tools=0;
        result=escape=false;
        visible=!title;
        if(visible)panel.open(menu,PracticePanel::Page::Setup);
        menu.allowed=false;
    }
    void reject(const std::string &warning){
        leave(false);
        choice=0;
        menu.warning=warning;
    }
    bool captured()const{return drag.window||panel.slider_drag||tools.slider_drag;}
    bool release_pointer(){
        drag.end();
        tools.slider_drag.reset();
        return panel.end_slider(menu);
    }
};
}
