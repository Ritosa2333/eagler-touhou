#include "cpp/sdl/BrowserRuntime.cpp"
#include "TouchPredictionBudget.hpp"

namespace th17::sdl {
namespace {
struct Scenario;
Scenario* scenario=nullptr;

struct Scenario final : RoomRuntime {
 ~Scenario() override{if(scenario==this)scenario=nullptr;}
 u32 input_frame=0;
 u32 ghost_seat=3;
 bool story_selected=false;
 bool scripted_extra=true;
 u32 cancel_frame=Netplay::INVALID_FRAME;
 u32 cancel_end=0,cancel_minimum=0;
 bool cancelled=false;
 mutable multiplayer::TouchPredictionBudget touch_budget;
 mutable std::array<u32,4> touch_budget_stats{};
 u32 touch_begin=0,touch_end=0;
 bool touch_budgeted=false;

 bool can_predict(bool missing_touch=false) const override{
  if(!missing_touch)return RoomRuntime::can_predict();
  const auto frame=session.next_frame();
  if(frame<touch_begin||frame>=touch_end)return false;
  if(!touch_budgeted)return true;
  using Decision=multiplayer::TouchPredictionBudget::Decision;
  const auto decision=app->graphics.backend.presentation_pending()?Decision::Deadline:
      touch_budget.reserve(runtime_milliseconds(),refresh_deadline,tick_cost_ms+2.);
  ++touch_budget_stats[static_cast<u32>(decision)];
  return decision==Decision::Predict;
 }
 bool capture(u32 frame) override{
  const bool reuse=restored_checkpoint==frame;
  if(!RoomRuntime::capture(frame))return false;
  if(!reuse&&cancel_minimum)state(frame).image.save(cancelled);
  return true;
 }
 bool simulate_frame(u32 number,Frame& output) override{
  u32 cleared=0;
  if(auto* scene=app->scene();scene&&(scene->battle.stage==7||story_selected)){
   for(u32 seat=0;seat<scene->battle.pilot_count();++seat)scene->battle.pilot(seat).life.invulnerability.set(2);
  }
  if(!cancelled&&number>=cancel_frame&&number<=cancel_end){
   if(auto* scene=app->scene();scene&&scene->active()){
    auto& bullets=*scene->battle.bullet_scene;
    u32 active=0;
    bullets.manager.each_occupied([&](u32 index){
     const auto phase=bullets.manager.state(index)->phase;
     active+=phase!=0&&phase!=3&&phase!=4;
     return true;
    });
    if(active>=cancel_minimum){
     if(!bullets.cancel_all(0)){
      app->room_sounds=nullptr;
      return app->fail(bullets.error);
     }
     cleared=active;
     // Exact-frame fixtures are restored and run again at the same frame.
     // Windowed fixtures carry this flag in each speculative image.
     cancelled=cancel_minimum!=0;
    }
   }else if(!cancel_minimum){
    app->room_sounds=nullptr;
    return app->fail("Cancellation fixture needs an active stage");
   }
  }
  if(number==800&&ghost_seat<setup.seats){
   auto* scene=app->scene();
   if(!scene||!scene->active()){
    app->room_sounds=nullptr;
    return app->fail("Ghost fixture needs an active stage");
   }
   auto& pilot=scene->battle.pilot(ghost_seat);
   pilot.session.extra_lives=0;
   if(!pilot.life.hit()){app->room_sounds=nullptr;return app->fail(pilot.life.error);}
  }
  if(!RoomRuntime::simulate_frame(number,output))return false;
  if(trace)output.snapshot[54]=cleared;
  return true;
 }
 bool capture_physical(u32 held,const PlayerTouch& touch) override{
  if(setup.difficulty==4&&scripted_extra){
   // Use the physical capture index so real network pacing and corrections
   // do not change the input sequence between benchmark builds.
   const u32 n=input_frame++;
   const u32 seat=setup.local;
   const bool move=seat==1&&n>=600&&!(n>=900&&n<952);
   const bool left=(seat==0&&n>=120&&n<170)||(move&&n%96>=48&&n%96<60)||(seat==1&&n>=900&&n<952);
   const bool right=(seat==1&&n>=120&&n<170)||(seat==0&&n>=300&&n<350)||(move&&n%96<12);
   const bool up=seat==2&&n>=120&&n<150;
   const bool fire=(n>=140&&n<260)||(n>=900&&n%240<180);
   const bool skip=seat==0&&n>=1400&&n%120<100;
   const bool bomb=seat==1&&n>=185&&n<193;
   const auto sample=Netplay::FrameInput(u16(fire|bomb*2|up*0x10|left*0x40|right*0x80|skip*0x200));
   return session.capture_input(sample,now_ms)||app->fail(session.error());
  }
  return RoomRuntime::capture_physical(held,touch);
 }
 bool update(bool advance) override{
  const bool repairing=touch_budget_stats[0]&&session.repair_pending();
  const bool ok=RoomRuntime::update(advance);
  if(repairing){
   const double now=runtime_milliseconds();
   if(now>refresh_deadline){
    touch_budget.repair_overran(now);
    ++touch_budget_stats[3];
   }
  }
  return ok;
 }
};
}
}

extern "C" {
EMSCRIPTEN_KEEPALIVE const unsigned* th17_room_benchmark_draw(){return th17::sdl::room_benchmark_draw.data();}
EMSCRIPTEN_KEEPALIVE const unsigned* th17_room_benchmark_renderer(){
 using namespace th17::sdl;
 static std::array<unsigned,2> value{};
 value=app?std::array<unsigned,2>{app->graphics.backend.stats.calls,app->graphics.backend.stats.batches}:std::array<unsigned,2>{};
 return value.data();
}
EMSCRIPTEN_KEEPALIVE const unsigned* th17_room_benchmark_history(){
 static const std::array<unsigned,4> empty{};
 return th17::sdl::room?th17::sdl::room->benchmark_history.data():empty.data();
}
EMSCRIPTEN_KEEPALIVE const unsigned* th17_room_benchmark_memory(){
 using namespace th17::sdl;
 using Image=th17::multiplayer::FrameImage;
 static std::array<unsigned,7+Image::PayloadCount> value{};
 value.fill(0);
 const auto* scene=app?app->scene():nullptr;
 if(!room||!scene||!room->trace)return value.data();
 const auto& battle=scene->battle;
 value[0]=room->session.next_frame();
 value[1]=battle.bullet_scene->manager.visible_count;
 value[2]=battle.spell.flags&1?unsigned(battle.spell.id):UINT32_MAX;
 value[3]=unsigned(mallinfo().uordblks);
 value[4]=battle.laser_scene->manager.count();
 for(const auto& frame:room->history){
  if(frame.image.empty())continue;
  ++value[5];
  value[6]+=frame.image.unused_capacity;
  for(unsigned i=0;i<Image::PayloadCount;++i)value[7+i]+=frame.image.payload[i];
 }
 return value.data();
}
EMSCRIPTEN_KEEPALIVE int th17_room_fixture_open(const unsigned* words,unsigned count,const char* url,const char* spectator_id){
 using namespace th17::sdl;
 if(!open_room<Scenario>(words,count,url,spectator_id))return 0;
 scenario=static_cast<Scenario*>(room.get());
 return 1;
}
EMSCRIPTEN_KEEPALIVE int th17_room_fixture_story_stage(unsigned stage){
 using namespace th17::sdl;
 if(!scenario||room->setup.difficulty>=4||room->entered||stage<1||stage>6)return 0;
 scenario->start_stage=stage;
 scenario->story_selected=true;
 return 1;
}
EMSCRIPTEN_KEEPALIVE int th17_room_fixture_ghost(unsigned seat){
 using namespace th17::sdl;
 if(!scenario||room->setup.difficulty>=4||seat>=room->setup.seats||room->session.next_frame()>=800)return 0;
 scenario->ghost_seat=seat;
 return 1;
}
EMSCRIPTEN_KEEPALIVE int th17_room_fixture_live_extra(){
 using namespace th17::sdl;
 if(!scenario||room->setup.difficulty!=4||room->entered)return 0;
 scenario->scripted_extra=false;
 return 1;
}
EMSCRIPTEN_KEEPALIVE int th17_room_fixture_cancel_at(unsigned frame){
 using namespace th17::sdl;
 if(!scenario||!frame||room->entered)return 0;
 scenario->cancel_frame=scenario->cancel_end=frame;
 scenario->cancel_minimum=0;
 return 1;
}
EMSCRIPTEN_KEEPALIVE int th17_room_fixture_cancel_between(unsigned first,unsigned last,unsigned minimum){
 using namespace th17::sdl;
 if(!scenario||room->entered||!first||last<first||last==Netplay::INVALID_FRAME||
    !minimum||minimum>th17::BulletManager::capacity)return 0;
 scenario->cancel_frame=first;
 scenario->cancel_end=last;
 scenario->cancel_minimum=minimum;
 return 1;
}
EMSCRIPTEN_KEEPALIVE int th17_room_fixture_predict_touch(unsigned first,unsigned end,int budgeted){
 using namespace th17::sdl;
 if(!scenario||room->entered||!room->setup.rollback||first>=end)return 0;
 scenario->touch_begin=first;
 scenario->touch_end=end;
 scenario->touch_budgeted=budgeted!=0;
 return 1;
}
EMSCRIPTEN_KEEPALIVE unsigned th17_room_benchmark_story_status_size(){return th17::sdl::RoomRuntime::Status{}.size();}
EMSCRIPTEN_KEEPALIVE const unsigned* th17_room_benchmark_touch_budget(){
 static const std::array<unsigned,4> empty{};
 return th17::sdl::scenario?th17::sdl::scenario->touch_budget_stats.data():empty.data();
}
}
