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

    enum class Command { None, Start, ReturnToShot, Save };
    template<class Generator>
    Command update(unsigned input,Generator generate){
        const auto before=menu.spec;
        using A=PracticeMenu::Action;
        switch(panel.update(menu,input)){
        case A::Start:return Command::Start;
        case A::Back:visible=false;return Command::ReturnToShot;
        case A::NewSeed:menu.spec.seed=generate();return Command::Save;
        default:return menu.spec==before?Command::None:Command::Save;
        }
    }
    bool save(){
        if(!store||store->save(menu.spec))return true;
        menu.warning=store->warning;
        return false;
    }
    void enter(const PracticeSpec &recipe,std::uint32_t seed){
        session.emplace(recipe,seed);
        result=escape=visible=false;
    }
    void leave(bool title){
        session.reset();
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
