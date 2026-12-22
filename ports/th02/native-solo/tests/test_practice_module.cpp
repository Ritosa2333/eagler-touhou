#include "practice/controller.hpp"
#include "practice/tools_view.hpp"
#include <iostream>
#include <source_location>
#include <cstdlib>
#include <type_traits>

// Deliberately no native scene, menu, decoder or replay includes.
namespace alternate {
struct Scene {
    bool paused=true;
    unsigned frames=0,finishes=0;
    std::uint16_t input=0;
    soew::PracticeDialogue dialogue{};
};
struct Adapter {
    Scene &scene;
    bool paused()const{return scene.paused;}
    void begin_frame(soew::PracticeDialogue dialogue){scene.dialogue=dialogue;}
    bool failed(std::string &,bool &)const{return false;}
    bool completed()const{return scene.frames==2;}
    bool advance(std::uint16_t input,bool,bool,std::uint64_t){
        scene.input=input;
        ++scene.frames;
        return true;
    }
    void finish(){++scene.finishes;}
};
Adapter practice_adapter(Scene &scene){return {scene};}
}

int main(){
    using namespace soew;
    using Command=PracticeController::Command;
    auto check=[](bool ok,std::source_location loc=std::source_location::current()){
        if(!ok){
            std::cerr<<"Practice module contract failed at line "<<loc.line()<<'\n';
            std::exit(1);
        }
    };
    static_assert(!std::is_copy_constructible_v<PracticeController> && !std::is_move_constructible_v<PracticeController>);
    PracticeController practice;
    practice.menu.capabilities.allowed_sections[0]={PracticeSection::Chapter};
    practice.menu.capabilities.chapters[0]={{42,"CHAPTER 1"}};
    practice.menu.spec.seed_mode=PracticeSeedMode::Random;
    practice.panel.open(practice.menu);
    auto tap=[&](unsigned key){
        auto seed=[](){return 17u;};
        practice.update(0,seed);
        return practice.update(key,seed);
    };
    practice.menu.capabilities.allowed_sections[1]={PracticeSection::Chapter};
    practice.menu.capabilities.chapters[1]={{42,"CHAPTER 1"}};
    check(tap(PracticeMenu::confirm)==Command::Save);
    check(practice.menu.spec.chapter_id==42);
    check(tap(PracticeMenu::confirm)==Command::Start);
    check(tap(PracticeMenu::cancel)==Command::None);
    check(tap(PracticeMenu::up)==Command::None);
    check(tap(PracticeMenu::confirm)==Command::Save);
    check(practice.menu.spec.chapter_id==42);
    check(tap(PracticeMenu::confirm)==Command::Start);
    auto recipe=practice.menu.spec;
    practice.enter(recipe,17);
    alternate::Scene scene;
    auto &session=*practice.session;
    session.tick(scene,0);
    check(!session.samples()&&!scene.frames);
    scene.paused=false;
    session.tick(scene,Shot);
    check(scene.dialogue==recipe.dialogue&&scene.input==Shot);
    session.tick(scene,Left);
    session.tick(scene,Right);
    check(session.result()==PracticeSession::Result::Success&&session.samples()==2);
    check(scene.input==Left&&scene.finishes==1);
    practice.assist.toggle(PracticeTool::Invincible);
    practice.enter(recipe,18);
    check(practice.assist.enabled(PracticeTool::Invincible));
    check(practice.session->seed()==18&&!practice.session->samples()&&practice.menu.spec==recipe);
    practice.leave(false);
    check(!practice.assist.enabled(PracticeTool::Invincible));
    check(!practice.session&&practice.visible&&practice.panel.page==PracticePanel::Page::Setup);
    check(tap(PracticeMenu::cancel)==Command::None);
    check(tap(PracticeMenu::cancel)==Command::ReturnToShot&&!practice.visible);
}
