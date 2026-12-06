#include "Th143Game.hpp"
#include <cmath>
namespace th143 { namespace { constexpr float kPi=3.14159265358979323846f; constexpr float kPlayerSpeed=3.5f; constexpr float kFocusSpeed=1.75f; } }
namespace th143 {
void Game::reset() noexcept { state_=State{}; input_=Input{}; for(auto& bullet:bullets_) bullet=Bullet{}; }
void Game::start() noexcept { reset(); state_.mode=1; state_.player_x=320; state_.player_y=420; }
void Game::set_input(Input input) noexcept { input_=input; }
void Game::spawn_ring(std::uint32_t count,float speed) noexcept { if(!count)return; for(auto& bullet:bullets_) { if(bullet.active)continue; const auto index=state_.frame%count; const float angle=(2*kPi*static_cast<float>(index))/static_cast<float>(count)+static_cast<float>(state_.frame%360)*0.008f; bullet.x=320; bullet.y=110; bullet.vx=std::cos(angle)*speed; bullet.vy=std::sin(angle)*speed; bullet.radius=3; bullet.active=1; bullet.color=static_cast<std::uint8_t>((state_.frame/30)%4); return; } }
void Game::update_player() noexcept { const float speed=input_.focus?kFocusSpeed:kPlayerSpeed; const float dx=static_cast<float>(input_.right)-static_cast<float>(input_.left); const float dy=static_cast<float>(input_.down)-static_cast<float>(input_.up); state_.player_x+=dx*speed; state_.player_y+=dy*speed; if(state_.player_x<24)state_.player_x=24; if(state_.player_x>616)state_.player_x=616; if(state_.player_y<24)state_.player_y=24; if(state_.player_y>456)state_.player_y=456; state_.focus=input_.focus; }
void Game::update_bullets() noexcept { std::uint16_t count=0; for(auto& bullet:bullets_) { if(!bullet.active)continue; bullet.x+=bullet.vx; bullet.y+=bullet.vy; if(bullet.x<-16||bullet.x>656||bullet.y<-16||bullet.y>496){bullet.active=0;continue;} ++count; const float dx=bullet.x-state_.player_x,dy=bullet.y-state_.player_y; if(dx*dx+dy*dy<144){bullet.active=0; if(state_.lives>0)--state_.lives; if(state_.lives==0)state_.mode=3;} } state_.bullet_count=count; }
void Game::step() noexcept { if(state_.mode!=1)return; ++state_.frame; update_player(); if(state_.frame%18==0)spawn_ring(24,1.65f); if(input_.bomb&&state_.bombs>0){--state_.bombs; for(auto& bullet:bullets_)bullet.active=0;} update_bullets(); state_.score+=static_cast<std::uint32_t>(input_.action!=0); }
}
