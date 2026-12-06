#pragma once
#include <cstdint>
namespace th143 {
struct Input { std::uint8_t left=0,right=0,up=0,down=0,focus=0,action=0,bomb=0; };
struct Bullet { float x=0,y=0,vx=0,vy=0,radius=3; std::uint8_t active=0,color=0; };
struct State { float player_x=320,player_y=420; std::uint32_t frame=0,score=0; std::uint16_t lives=3,bombs=2,bullet_count=0; std::uint8_t mode=0,focus=0; };
class Game {
public:
 static constexpr std::uint32_t kWidth=640,kHeight=480,kMaxBullets=512;
 void reset() noexcept; void start() noexcept; void set_input(Input input) noexcept; void step() noexcept;
 const State& state() const noexcept { return state_; } const Bullet* bullets() const noexcept { return bullets_; }
private:
 void spawn_ring(std::uint32_t count,float speed) noexcept; void update_player() noexcept; void update_bullets() noexcept;
 Input input_{}; State state_{}; Bullet bullets_[kMaxBullets]{};
};
}
