#pragma once
#include "Core.hpp"
#include "Presentation.hpp"
#include "multiplayer/State.hpp"
#include <optional>

namespace th01 {
class Session {
    enum class Scene { None, Opening, Out, In, Miss };
    Core game_;
    Solo solo_{};
    std::optional<RoomState> room_;
    std::optional<Presentation> presentation_;
    const std::uint32_t* pixels_=nullptr;
    Scene scene_=Scene::None;
    bool compensation_=true;
    std::uint64_t tick_=0;
    int age_=0, menuWait_=0, pauseWait_=0;
    void Start();
    void Menu(int menu,int key);
    void AdvanceSolo(unsigned input);
public:
    Session(const std::filesystem::path& root,const std::filesystem::path& save,bool coop,
            unsigned players=2,unsigned balls=2,unsigned rank=1);
    void Advance(unsigned first,unsigned second);
    bool Playing();
    bool Paused();
    RoomState& State() { return *room_; }
    void Render(int seat) { pixels_=game_.Render(seat); }
    Core& Game() { return game_; }
    const std::uint32_t* Pixels() const { return pixels_; }
};
}
