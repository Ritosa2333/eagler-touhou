#include "Session.hpp"

namespace th01 {
Session::Session(const std::filesystem::path& root,const std::filesystem::path& save,bool coop,
                 unsigned players,unsigned balls,unsigned rank)
    : game_(save,!coop) {
    if (coop) {
        room_.emplace();
        game_.Start(players,balls,rank,false);
    } else {
        presentation_.emplace(root);
        game_.Start(1,1,1,true);
        game_.Open(1,true);
        game_.Overlay(true);
        if (presentation_->Opening()) scene_=Scene::Opening;
    }
    pixels_=game_.Render();
}

bool Session::Paused() {
    return game_.Get(50) || pauseWait_ || (room_ && room_->pauseWait);
}

bool Session::Playing() {
    return !Paused() && scene_==Scene::None && game_.Get(0)<=1 && !game_.Get(117);
}

void Session::Start() {
    compensation_=game_.Get(55)!=0;
    game_.Start(1,game_.Get(54),game_.Get(52),compensation_);
    game_.Overlay(false);
    menuWait_=pauseWait_=0;
}

void Session::Menu(int menu,int key) {
    if (menu==1 && !game_.Get(51) && key==4) {
        presentation_->Copy(pixels_);
        presentation_->Fade(0,false);
        scene_=Scene::Out;
        age_=0;
        return;
    }
    const int action=game_.Select(key),after=game_.Get(50);
    if (menu==3 && (action==2 || after==4)) {
        pauseWait_=after==4?-20:20;
        if (after==4) game_.Open(0,compensation_);
        return;
    }
    if ((menu==2 || menu==8) && after!=menu) menuWait_=15;
    if (action==1) Start();
    if (action==2) game_.Overlay(false);
    if (action==3 || action==4) game_.Overlay(true);
}

void Session::AdvanceSolo(unsigned input) {
    const int menu=game_.Get(50),phase=game_.Get(0);
    const auto local=PlayButtons(input);
    const int key=solo_.Sample(menu,phase,input,local,scene_==Scene::Opening,scene_!=Scene::None,
                               pauseWait_ || menuWait_,tick_*440000.0/24830);
    if (scene_==Scene::Opening) {
        if (presentation_->AdvanceOpening(key==Solo::Opening)) scene_=Scene::None;
        return;
    }
    if (scene_==Scene::Miss) {
        if (presentation_->Miss(age_++,game_.Get(30))) return;
        scene_=Scene::In;
        age_=0;
        presentation_->Copy(game_.Render());
    }
    if (scene_==Scene::Out || scene_==Scene::In) {
        if (age_==16) {
            if (scene_==Scene::In) { scene_=Scene::None; return; }
            game_.Select(4);
            Start();
            scene_=Scene::In;
            age_=0;
            presentation_->Copy(game_.Render());
        }
        presentation_->Fade(age_++,scene_==Scene::In);
        return;
    }
    if (menuWait_) { --menuWait_; return; }
    if (pauseWait_) {
        const bool quit=pauseWait_<0;
        pauseWait_+=quit?1:-1;
        if (!pauseWait_) {
            if (quit) game_.Open(4,compensation_);
            else game_.Overlay(false);
        }
        return;
    }
    if (key==Solo::Pause) {
        game_.Open(3,compensation_);
        game_.Overlay(true);
    } else if (key==Solo::Continue) game_.Continue();
    else if (key>=0) Menu(menu,key);
    else if (!menu) {
        game_.Step(local&~solo_.blocked,0,0);
        if (phase!=3 && game_.Get(0)==3) {
            presentation_->Copy(pixels_);
            presentation_->Fade(0,false);
            scene_=Scene::Miss;
            age_=0;
        }
    }
}

void Session::Advance(unsigned first,unsigned second) {
    ++tick_;
    if (room_) room_->Step(game_,Rules{},{first,second,0});
    else AdvanceSolo(first);
    if (!room_) game_.Save();
    if (!menuWait_) pixels_=scene_==Scene::None?game_.Render():presentation_->Pixels();
}
}
