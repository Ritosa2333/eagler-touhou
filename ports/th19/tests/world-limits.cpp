#include "GameWorld.hpp"
#include "ChargeAttack.hpp"
#include "ChargeGauge.hpp"
#include "PlayerDamage.hpp"
#include "PlayerBomb.hpp"
#include "WorldCheckpoint.hpp"
#include "ReplayInput.hpp"
#include <cassert>
#include <iostream>
int main(){
 // Native terminal11551: MSG pulls the dead-side charge point at full speed,
 // while Dead still forbids awarding the nearby item to the player.
 {th19::GameWorld world;world.pickup_speed=5;
  th19::Pickup p;p.active=true;p.type=9;p.state=4;
  p.x=-1.47179794f;p.y=991.599182f;p.speed=5.f/3.f;world.pickups.push_back(p);
  world.tick_pickups(0,999,true,false,false);
  assert(world.pickups.size()==1&&world.pickups[0].state==3);
  assert(std::abs(world.pickups[0].x-(-.496547818f))<.0003f);
  assert(std::abs(world.pickups[0].y-996.503174f)<.0003f);
  assert(world.collected==0&&world.pending_energy==0);
 }

 // Retail 7781 retains a 31.73-unit remainder after trimming 16 from 47.73.
 // Whole-sample rounding would retire it and miss the next frame's cancel.
 {th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser ray;ray.id=1;ray.straight=true;ray.phase=2;ray.age=40;ray.motion_frame=0;ray.rectangle_clear_registered=true;
  ray.x=35.1585388f;ray.y=398.370148f;ray.angle=.667703032f;
  ray.length=ray.straight_target=47.7299957f;ray.width=16;
  world.lasers.push_back(ray);
  assert(world.cancel_lasers_rect(-140,380,392.960022f,98.2400055f,2.9670589f)==1);
  assert(world.lasers[0].active&&std::abs(world.lasers[0].length-31.7299957f)<.001f);
 }

 // Original Tsukasa 7732: the cancelled accelerated beam spawns a tail
 // using its constructor heading/speed, rather than its current motion.
 {th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser ray;ray.id=1;ray.straight=true;ray.phase=2;
  ray.x=-114.859375f;ray.y=355.49176f;ray.angle=1.21725273f;
  ray.length=ray.straight_target=160;ray.width=16;ray.age=40;ray.motion_frame=0;ray.rectangle_clear_registered=true;
  ray.source.angle=-1.21725273f;ray.source.speed=5.3f;
  ray.straight_birth_speed=2.2f;
  world.lasers.push_back(ray);
  assert(world.cancel_lasers_rect(-140,429,111.936394f,27.9840984f,-1.30899704f)==1);
  assert(world.lasers.size()==2);
  const auto& tail=world.lasers.back();
  assert(tail.angle==-1.21725273f&&tail.source.speed==2.2f&&tail.age==0);
  assert(tail.length==128);
 }

 // Retail second corner route is already above the top edge. Its finite ray
 // has no top-edge intersection, so 4d38f0 retains the reflection origin.
 {th19::InfiniteLaser ray;ray.straight=true;ray.phase=2;
  ray.x=-148;ray.y=-.433959961f;ray.angle=-.760997057f;
  ray.length=24;ray.straight_target=160;ray.width=16;
  ray.source.length=24;ray.source.max_length=160;ray.source.width=16;ray.source.speed=1;
  auto& change=ray.source.changes[0];change.flags=0x40;
  change.integers[0]=1;change.integers[1]=1;change.floats[0]=1;
  std::vector<th19::InfiniteLaser> children;ray.tick(0,400,&children);
  // tick is the first actual manager visit, so reflection is already published.
  assert(children.size()==1&&children[0].x==ray.x&&children[0].y==ray.y);
  assert(ray.source.angle==children[0].angle&&ray.straight_birth_speed==1.f);
 }

 // Retail Tsukasa corner reflection: a top-edge child born outside the left
 // boundary clips to (-148,+0.434) on its first actual manager visit.
 {th19::InfiniteLaser ray;ray.straight=true;ray.phase=2;
  ray.x=-147.544312f;ray.y=0;ray.angle=2.38059568f;
  ray.length=24;ray.straight_target=160;ray.width=16;
  ray.source.length=24;ray.source.max_length=160;ray.source.width=16;ray.source.speed=1;
  auto& change=ray.source.changes[0];change.flags=0x40;
  change.integers[0]=1;change.integers[1]=4;change.floats[0]=1;
  std::vector<th19::InfiniteLaser> children;ray.tick(0,400,&children);
  // tick is the first actual manager visit, so reflection is already published.
  assert(children.size()==1&&children[0].x==-148.f);
  assert(std::abs(children[0].y-.43397522f)<.002f);
 }

 // Retail protected straight-laser overlap still permits positive Aura graze.
 for(bool protectedContact:{false,true}){
  th19::GameWorld world;world.reward_mode=2;world.player_x=80;world.player_y=100;
  auto& region=world.charge_region;region.character=1;region.held=true;
  region.x=80;region.radius=14;region.origin={80,100};
  th19::InfiniteLaser laser;laser.id=1;laser.straight=true;laser.phase=2;
  laser.x=0;laser.y=100;laser.length=160;laser.width=16;laser.age=5;
  world.lasers.push_back(laser);world.finish_laser_graze(true,3,protectedContact);
  assert(world.grazed_bullets==int(protectedContact));
 }

 // Retail pl08 BossCard1: wait(60) at time 0 precedes events at 30 and 90.
 // Waiting must delay the script clock as well as the next instruction.
 {th19::EclProgram program;program.subs.push_back({"WaitTimeline",0,68});
  program.bytecode.resize(68);
  auto header=[&](int offset,int time,int opcode,int size){
   auto& b=program.bytecode;b[offset]=time;b[offset+4]=opcode;
   b[offset+6]=size;b[offset+10]=255;
  };
  header(0,0,23,20);program.bytecode[16]=60;
  header(20,30,0,16);header(36,90,0,16);header(52,90,10,16);
  th19::EclVm vm;vm.attach_program(program);assert(vm.start("WaitTimeline"));
  vm.step();assert(vm.current_time()==-60&&vm.instruction_offset()==20);
  for(int i=0;i<89;++i)vm.step();
  assert(vm.current_time()==29&&vm.instruction_offset()==20);
  auto restored=vm;vm.step();restored.step();
  assert(vm.current_time()==30&&vm.instruction_offset()==36);
  assert(restored.current_time()==30&&restored.instruction_offset()==36);
  for(int i=0;i<59;++i)vm.step();assert(!vm.finished());
  vm.step();assert(vm.finished()&&!vm.error()&&vm.current_time()==90);
 }

 // Retail Seiran seed1802985292 frame15277: protected overlap is contact 1,
 // not graze. Its extra jitter draws otherwise seed a different next round.
 {const auto oldPrimary=th19::AnmVm::random_checkpoint(true);
  const auto oldSecondary=th19::AnmVm::random_checkpoint(false);
  th19::GameWorld world;world.reward_mode=2;
  th19::Bullet bullet;bullet.kind=13;bullet.color=4;bullet.state=2;bullet.age=13;
  bullet.x=-84.6451569f;bullet.y=140.97699f;
  bullet.graze.stock=0;bullet.graze.outsideFrames=59;bullet.graze.contactFrames=5;
  world.bullets.push_back(bullet);th19::AnmVm::seed_random(765622332u);
  world.tick_graze(-80.96875f,140.203125f,3.f);
  assert(th19::AnmVm::random_checkpoint()==765622332u);
  assert(world.bullets[0].graze.stock==0&&world.bullets[0].graze.outsideFrames==59);
  assert(world.bullets[0].graze.contactFrames==0);
  world.tick_graze(500.f,500.f,3.f);
  assert(world.bullets[0].graze.outsideFrames==61&&world.bullets[0].graze.stock==1);
  // A genuine graze retains both visits; flag0x200 suppresses only the second.
  for(unsigned flags:{0u,0x200u}){
   auto& b=world.bullets[0];b=bullet;b.flags=flags;b.x=-60.96875f;b.y=140.203125f;
   b.graze.outsideFrames=0;b.graze.contactFrames=0;
   th19::AnmVm::seed_random(765622332u);world.tick_graze(-80.96875f,140.203125f,3.f);
   assert(b.graze.contactFrames==(flags?1:2));
   assert(th19::AnmVm::random_checkpoint()==(flags?19131534u:412084749u));
  }
  th19::AnmVm::restore_random(oldPrimary,true);th19::AnmVm::restore_random(oldSecondary,false);
 }
 // Native second-round9601 still freezes ordinary fire at the C2 tail.
 {th19::ChargeAttack attack;assert(attack.release_skill(2));
  for(int i=0;i<70;++i)attack.tick(true);
  assert(attack.busy_for_charge(true));attack.tick(true);
  // Native clears the C2 busy flag before arming the next charge input.
  assert(attack.frame==71&&!attack.firing()&&!attack.busy_for_charge(true));
  th19::ChargeGauge gauge;gauge.tick(true,attack.busy_for_charge(true),true);
  assert(gauge.input_primed&&gauge.charge==0);attack.tick(true);assert(attack.frame==-1);
  gauge.tick(true,attack.busy_for_charge(true),true);assert(gauge.charge==10);
  assert(attack.release_skill(2));for(int i=0;i<71;++i)attack.tick(false);assert(attack.frame==-1);
 }

 // Player-contact cuts defer child contacts; bomb rectangles and ECL circles
 // register their children for same-tick contacts.
 for(int phase:{0,1,2,3}){
  const bool rectangle=phase!=0,beforeWorldTick=phase==1||phase==3,contactCut=phase==3;
  th19::GameWorld world;world.reward_mode=2;world.battle_frame=10;
  world.player_x=120;world.player_y=25;
  th19::InfiniteLaser laser;laser.id=1;laser.straight=true;laser.phase=2;
  laser.length=laser.straight_target=160;laser.width=8;laser.age=5;laser.motion_frame=beforeWorldTick?11:10;
  world.next_id=2;world.lasers.push_back(laser);
  auto cut=[](float x,float){return x>=48&&x<80;};
  if(rectangle)world.cancel_lasers_region(cut,true,[](float x,float,float){return x>=48&&x<80;},contactCut?1u:0u);
  else world.cancel_lasers_region(cut);
  assert(world.lasers.size()==2);
  world.battle_frame=11;world.finish_new_lasers();world.finish_laser_graze(true,3);
  assert(world.lasers[1].graze_clock==(contactCut?0u:1u));
  if(contactCut){world.battle_frame=12;world.finish_new_lasers();world.finish_laser_graze(true,3);assert(world.lasers[1].graze_clock==1);}

 }
 // Two clears may touch the same retiring controller before its next visit.
 {th19::GameWorld world;world.reward_mode=2;world.battle_frame=10;
  th19::InfiniteLaser laser;laser.id=1;laser.straight=true;laser.phase=2;
  laser.length=laser.straight_target=160;laser.width=8;laser.age=5;
  world.next_id=2;world.lasers.push_back(laser);
  world.cancel_lasers_region([](float,float){return true;});
  assert(world.lasers[0].cancel_pending);
  world.cancel_lasers_region([](float x,float){return x>=64&&x<96;});
  assert(world.lasers.size()==2);
  assert(world.lasers[0].cancel_pending&&!world.lasers[1].cancel_pending);
  world.player_x=120;world.player_y=25;world.battle_frame=11;world.finish_new_lasers();world.finish_laser_graze(true,3);
  // The late manager retires the cancelled parent; the child is now the sole controller.
  assert(world.lasers.size()==1&&world.lasers[0].graze_clock==1);
 }
 {th19::PlayerDamage damage;damage.state=th19::PlayerDamage::Pending;damage.frame=2;
  damage.rescue();assert(damage.controllable()&&damage.frame==60);
  int lives=3,invulnerable=40;assert(damage.tick(lives,invulnerable)==th19::PlayerDamage::None);
  assert(lives==3&&damage.state==th19::PlayerDamage::Playing);
 }

 // A newly registered fixed laser is cleared before its first growth visit.
 {th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser laser;laser.id=1;laser.source.type=38;
  laser.source.max_length=512;laser.source.speed=8;laser.source.warning=30;
  laser.length=512;laser.clock=-1;world.lasers.push_back(laser);
  world.tick_wave(false,{},true);assert(world.lasers[0].age==0);
  world.cancel_lasers_circle(0,0,640);
  assert(world.lasers[0].length==0);
  world.finish_new_lasers();assert(world.lasers[0].age==1&&world.lasers[0].length==8);
 }
 // Respawn's forced clear bypasses a curve lock and remains effective on update.
 {th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser laser;laser.id=1;laser.curved=true;laser.phase=2;laser.width=24;laser.cancel_lock=300;
  std::array<th19::BulletChange,24> changes{};
  assert(laser.curve.initialize(0,224,1.570796327f,4,32,changes));
  world.lasers.push_back(laser);
  world.cancel_lasers_circle(0,400,640,true,true);assert(world.lasers[0].active);
  world.cancel_lasers_circle(0,400,640,false,true);assert(!world.lasers[0].active);
  world.tick_wave(false,{},true);
  assert(world.lasers.empty());
 }
 // Native curve+0x85c remains300 past path clock301: Bomb must respect
 // the retained ECL lock while a forced respawn clear can bypass it.
 {th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser laser;laser.curved=true;laser.phase=2;laser.width=24;laser.cancel_lock=300;
  std::array<th19::BulletChange,24> changes{};
  assert(laser.curve.initialize(0,224,0,.1f,32,changes));
  for(int i=0;i<301;++i)laser.tick();
  assert(laser.active&&laser.cancel_lock==300);
  world.lasers.push_back(laser);
  world.cancel_lasers_circle(0,224,640,true,false);assert(world.lasers[0].active);
  world.cancel_lasers_circle(0,224,640,false,true);assert(!world.lasers[0].active);
 }
 // Native12796: newborn curves remain clearable until their first manager visit.
 {th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser laser;laser.curved=true;laser.phase=2;laser.width=24;
  laser.source.changes[0].flags=0x80;laser.source.changes[0].integers[0]=300;
  assert(laser.curve.initialize(117.72f,.32f,0,.1f,26,laser.source.changes));
  world.lasers.push_back(laser);
  assert(world.cancel_lasers_circle(0,128,640,true,false)==26);
  assert(!world.lasers[0].active&&world.bullet_cancels.size()==3);
  laser.tick();assert(laser.cancel_lock==300);
  for(int i=0;i<301;++i)laser.tick();assert(laser.cancel_lock==300);
 }
 // Native525270 keeps the first run in its old controller but allocates
 // later runs with lock0 and a sealed change cursor (no parent lock replay).
 {th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser laser;laser.id=1;laser.curved=true;laser.phase=2;laser.width=24;
  laser.cancel_lock=300;laser.curve_changes_initialized=true;
  laser.source.changes[0].flags=0x80;laser.source.changes[0].integers[0]=300;
  laser.curve.time=30;laser.curve.segments={{0,999999,{0,224,0,1},0,0}};
  for(int i=0;i<21;++i)laser.curve.nodes.push_back(laser.curve.at(30.f-i));
  world.lasers.push_back(laser);
  world.cancel_lasers_circle(20,224,1.1f,false,false);
  assert(world.lasers.size()==2);
  assert(world.lasers[0].cancel_lock==300&&world.lasers[1].cancel_lock==0);
  world.lasers[1].tick();assert(world.lasers[1].cancel_lock==0);
  world.cancel_lasers_circle(0,224,640,true,false);
  assert(world.lasers[0].active&&!world.lasers[1].active);
 }
 // Two respawn circles visit the same retired curve before manager reclaim.
 {th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser laser;laser.curved=true;laser.phase=2;laser.width=24;
  std::array<th19::BulletChange,24> changes{};
  assert(laser.curve.initialize(0,224,0,.1f,26,changes));world.lasers.push_back(laser);
  assert(world.cancel_lasers_circle(0,224,640,false,true)==26);
  assert(!world.lasers[0].active);
  assert(world.cancel_lasers_circle(0,224,640,false,true)==26);
  assert(world.bullet_cancels.size()==6);
  world.tick_wave(false,{},true);assert(world.lasers.empty());
 }
 // Pending native first updates apply the ECL lock before player clears;
 // late registrations defer that first update and remain initially clearable.
 for(bool late:{false,true}){th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser laser;laser.curved=true;laser.phase=2;laser.width=24;
  laser.source.changes[0].flags=0x80;laser.source.changes[0].integers[0]=300;
  assert(laser.curve.initialize(0,224,0,.1f,26,laser.source.changes));
  laser.motion_frame=late?world.battle_frame+1:-1;world.lasers.push_back(laser);
  world.advance_vs_projectiles();
  const int hit=world.cancel_lasers_circle(0,224,640,true,true);
  assert(hit==(late?26:0));assert(world.lasers[0].cancel_lock==(late?0:300));
 }
 // Native path mode2 remains iterative for a zero-change ECL609 segment.
 // Its rounded per-tick coordinates feed curve contacts and barrier direction.
 {th19::CurveLaserPath::Segment segment{40,120,{-138.00999450683594f,92.30998229980469f,1.5707963705062866f,3.9999983310699463f},0,0,true};
  const auto point=th19::CurveLaserPath::sample(segment,120);
  // MinGW32 may retain a final expression in x87 registers; compare the
  // stored f32 fields, matching native SSE and WebAssembly state storage.
  volatile float x=point.x,y=point.y;
  assert(x==-138.00999450683594f&&y==412.3099670410156f);
 }
 // Native524070 emits global-clear feedback every3 nodes; circle cuts use10.
 for(bool global:{false,true}){
  th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser laser;laser.curved=true;laser.phase=2;laser.width=24;
  std::array<th19::BulletChange,24> changes{};
  assert(laser.curve.initialize(0,224,0,.1f,26,changes));
  world.lasers.push_back(laser);
  if(global)world.cancel_all_lasers();else world.cancel_lasers_circle(0,224,640);
  assert(!world.lasers[0].active);
  assert(world.bullet_cancels.size()==(global?9u:3u));
 }
 // A static curve leaves native bounds before early global-clear callbacks.
 // Its old draw cache remains visible but the pending contact sample is not.
 {th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser laser;laser.curved=true;laser.phase=2;laser.width=24;
  laser.curve.time=196;laser.curve.segments={{0,999999,{0,224,0,1},0,0}};
  for(int i=0;i<26;++i)laser.curve.nodes.push_back(laser.curve.at(195.f-i));
  world.lasers.push_back(laser);world.advance_vs_projectiles();world.cancel_all_lasers();
  assert(!world.lasers[0].active&&world.bullet_cancels.empty());
 }
 // Native0x4eeda0/402690: the Aura-slowed preservation timer expires
 // at remaining0.5, whose integer timer component is already zero.
 {th19::BulletChanges changes;auto& a=changes.actions[6];a.active=true;
  a.record.flags=0x100;a.record.integers[0]=2;a.record.integers[1]=0;
  float vx=0,vy=0,x=0,y=224;
  changes.tick(vx,vy,x,y,0,400,.5f);assert(changes.preserves_bounds());
  changes.tick(vx,vy,x,y,0,400,.5f);assert(changes.preserves_bounds());
  changes.tick(vx,vy,x,y,0,400,.5f);assert(!changes.preserves_bounds());
 }
 // Respawn clears use the native current curve sample, not the draw cache.
 // A one-node cut must address index30 and publish its every-tenth feedback;
 // the stale cache would cut index28 and silently lose that feedback.
 for(bool registeredOnly:{false,true}){th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser laser;laser.active=true;laser.phase=2;laser.curved=true;
  laser.age=40;laser.width=24;laser.source.color=4;laser.curve.time=120;
  laser.curve.segments={{0,999999,{133,0,1.57079632679f,4},0,0}};
  for(int i=0;i<33;++i)laser.curve.nodes.push_back(laser.curve.at(119.f-i));
  world.lasers.push_back(laser);world.advance_vs_projectiles();
  world.cancel_lasers_circle(133,364,.01f,false,registeredOnly);
  assert(world.lasers[0].curve.nodes.size()==30);
  assert(world.bullet_cancels.size()==1);
  assert(std::abs(world.bullet_cancels[0].y-364)<.001f);
 }
 // Original Mamizou second round10322 keeps an x=-289 spawning bullet
 // through both manager passes; the fourth update can still cancel it.
 for(bool clearDuringGrace:{false,true}){
  th19::GameWorld world;world.reward_mode=2;
  std::unordered_map<th19::i32,std::array<float,2>> sizes{{2,{8,8}}};
  world.bullet_sprite_sizes=&sizes;
  auto& b=world.spawn_bullet();b.scripted=true;b.state=2;b.kind=13;b.color=10;
  b.sprite=2;b.x=-289.f;b.y=-22.3099995f;b.vy=1.52499998f;
  for(int frame=0;frame<4;++frame){
   world.advance_vs_projectiles();world.tick_wave(false,{},true);
   assert(world.bullets.size()==1&&world.bullets.front().state==2&&
          "VS birth grace survives both manager passes");
  }
  if(clearDuringGrace)assert(world.cancel_bullets_circle(0,400,640)==1);
  else{
   world.advance_vs_projectiles();world.tick_wave(false,{},true);
   assert(world.bullets.size()==1);
   world.advance_vs_projectiles();world.tick_wave(false,{},true);
   assert(world.bullets.empty());
  }
 }
 // Bounds retire a contact-canceled slot before its pending ANM dispatch.
 // Its replacement retains the unconsumed interrupt and spawn-release value.
 {th19::GameWorld world;world.reward_mode=2;
  std::unordered_map<th19::i32,std::array<float,2>> sizes{{2,{8,8}}};
  world.bullet_sprite_sizes=&sizes;
  auto& old=world.spawn_bullet();old.sprite=2;old.kind=1;old.color=2;
  old.y=451.872894f;old.vy=4.83542109f;old.native_timer=0;
  old.state=th19::Bullet::Canceling;old.contact_cancel=true;
  old.contact_interrupt_pending=true;old.animation.ivar[0]=1;
  const auto slot=old.native_slot;
  world.advance_vs_projectiles();assert(world.bullets.empty());
  auto saved=world;
  auto& replacement=world.spawn_bullet();
  assert(replacement.native_slot==slot&&replacement.contact_interrupt_pending);
  assert(replacement.animation.ivar[0]==1&&replacement.motion_advanced);
  world=saved;auto& replayed=world.spawn_bullet();
  assert(replayed.native_slot==slot&&replayed.contact_interrupt_pending&&replayed.animation.ivar[0]==1);
  world.clear_bullets();auto& fresh=world.spawn_bullet();
  assert(!fresh.contact_interrupt_pending&&fresh.animation.ivar[0]==0);
 }
 // A full pool returns a culled slot before arrivals, not at the later ECL pass.
 {th19::GameWorld world;world.reward_mode=2;
  std::unordered_map<th19::i32,std::array<float,2>> sizes{{2,{8,8}}};
  world.bullet_sprite_sizes=&sizes;
  for(size_t i=0;i<th19::GameWorld::bullet_capacity;++i){
   auto& b=world.spawn_bullet();b.reflected=true;b.sprite=2;b.x=i?0.f:200.f;b.y=100;b.native_timer=0;
  }
  const auto retiredSlot=world.bullets.front().native_slot;
  world.advance_vs_projectiles();assert(world.bullets.size()==1999);
  auto& arrival=world.spawn_bullet();arrival.reflected=true;arrival.x=125;arrival.y=13;
  assert(arrival.native_slot==retiredSlot);
  th19::LaserShooter emitter;emitter.type=0;emitter.count1=emitter.count2=1;
  assert(world.fire_bullets(emitter,0,100));
  assert(world.bullets.size()==2000&&world.dropped_bullets==1);
  assert(world.bullets.back().x==125&&world.bullets.back().y==13);
 }
 th19::ReplayInput replay;bool physical[512]{},restored[512]{};th19::u8 injected[512]{};
 physical[29]=true;replay.begin();for(int i=0;i<120;i++)replay.capture(physical,injected,0,0,false);
 assert(replay.frames==120&&replay.records.size()==1&&replay.records[0].ticks==120);
 replay.transfer.resize(80);std::memcpy(replay.transfer.data(),replay.records.data(),80);assert(replay.load(80));
 float x=0,y=0;bool direct=false;for(int i=0;i<120;i++){assert(replay.next(restored,injected,x,y,direct));assert(restored[29]);}
 assert(!replay.next(restored,injected,x,y,direct));
 replay.transfer[76]=2;assert(!replay.load(80));
 th19::GameWorld w;th19::LaserShooter shot;shot.type=0;shot.count1=64;shot.count2=64;
 shot.speed=shot.speed2=0;
 assert(w.fire_bullets(shot,0,100));
 assert(w.bullets.size()==th19::GameWorld::bullet_capacity);
 assert(w.dropped_bullets==4096-th19::GameWorld::bullet_capacity);
 for(int i=0;i<30;++i)assert(w.fire_bullets(shot,0,100));
 assert(w.bullets.size()==th19::GameWorld::bullet_capacity);
 for(auto&b:w.bullets)b.state=4;
 w.tick_wave();assert(w.bullets.empty());
 assert(w.fire_bullets(shot,0,100));assert(w.bullets.size()==th19::GameWorld::bullet_capacity);
 for(int wave=0;wave<30;++wave){
  for(int i=0;i<500;++i){auto&e=w.spawn_enemy("",0,0,1,0,0);e.active=false;}
  w.tick_wave();assert(w.enemies.empty());
 }
 th19::GameWorld right;th19::EclVm leftVm,rightVm;
 th19::AnmVm::restore_random(123);th19::AnmVm::restore_random(456,true);
 th19::WorldCheckpoint snapshot(w,leftVm,right,rightVm);
 th19::AnmVm draw;draw.read_var_f(10011);draw.read_var_f(10031);
 w.bullets[0].x=90;snapshot.restore(w,leftVm,right,rightVm);
 assert(th19::AnmVm::random_checkpoint()==123&&th19::AnmVm::random_checkpoint(true)==456);
 th19::AnmVm::restore_random(789);th19::AnmVm::restore_random(987,true);
 snapshot.capture(w,leftVm,right,rightVm);draw.read_var_f(10011);draw.read_var_f(10031);
 snapshot.restore(w,leftVm,right,rightVm);
 assert(th19::AnmVm::random_checkpoint()==789&&th19::AnmVm::random_checkpoint(true)==987);
 assert(w.bullets[0].x!=90);assert(w.bullets.size()==2000);
 // C2 shares the native 100-slot release queue without reserving credit.
 // Its completed timer therefore makes the signed reserved count negative.
 {
  th19::GameWorld sender,target;sender.reward_mode=2;
  for(int i=0;i<101;++i)sender.register_native_extra_release();
  assert(sender.native_extra_reservations.size()==100);
  for(int i=0;i<238;++i)sender.send_native_extra_credit(target,{},1,20000+i,false);
  assert(sender.native_extra_reserved_count==0);
  sender.send_native_extra_credit(target,{},1,20238,false);
  assert(sender.native_extra_reserved_count==-100);
  assert(sender.native_extra_reservations.empty());
 }
 // Result-state Sanae EX dispatch keeps reserved slots but never constructs
 // flights: two provisional edge draws per reservation, no duration/tangents.
 {
  th19::GameWorld sender,target;sender.reward_mode=2;sender.difficulty=3;
  sender.pending_native_attack_credit=160;
  th19::AnmVm::restore_random(123456,true);
  for(int i=0;i<4;++i)th19::AnmVm::rand_integer(true);
  const auto expected=th19::AnmVm::random_checkpoint(true);
  th19::AnmVm::restore_random(123456,true);
  assert(sender.send_native_extra_credit(target,{},2,14090,true)==2);
  assert(sender.pending_native_attack_credit==0&&sender.native_extra_reserved_count==2);
  assert(sender.native_extra_sequence==2&&sender.native_extra_reservations.empty());
  assert(target.extra_flights.empty()&&th19::AnmVm::random_checkpoint(true)==expected);
  sender.send_native_extra_credit(target,{},2,14091,true);
  assert(sender.native_extra_reserved_count==2&&th19::AnmVm::random_checkpoint(true)==expected);
 }
 // A deferred/nondeferred feedback transition must not lose a protection
 // tick. Native admits damage on the visit after the last held visit.
 for(bool feedbackBefore:{false,true}){
  th19::GameWorld protectedWorld;protectedWorld.reward_mode=2;
  auto& actor=protectedWorld.spawn_enemy("",0,100,210,0,0);
  actor.sprite=2;actor.invulnerability_time=1;actor.spawn_hold=1;
  auto contact=[](th19::Enemy&){return 40;};
  if(feedbackBefore)protectedWorld.finish_hit_feedback(0);
  protectedWorld.tick_wave(false,contact);
  if(!feedbackBefore)protectedWorld.finish_hit_feedback(0);
  assert(protectedWorld.enemies[0].life==210);
  assert(protectedWorld.enemies[0].invulnerability_time==0);
  protectedWorld.tick_wave(false,contact);
  assert(protectedWorld.enemies[0].life==170);
 }
 // Native held-spirit arrival: the registered shot is consumed even though
 // HP stays protected. A later shot is admitted when movement resumes.
 for(unsigned spiritType:{0x100000u,0x180000u,0x200000u,0x400000u}){
  th19::GameWorld arrival;arrival.reward_mode=2;
  auto& actor=arrival.spawn_enemy("",0,100,800,0,0);
  actor.sprite=2;actor.status_flags=spiritType;actor.invulnerability_time=0;
  actor.arrival_motion=th19::Enemy::ArrivalMotion::HoldScriptUpdated;
  int consumed=0;
  auto contact=[&](th19::Enemy&){++consumed;return 40;};
  arrival.tick_wave(false,contact);
  assert(consumed==1);
  assert(arrival.enemies[0].life==800);
  assert(!(arrival.enemies[0].flags&0x10u));
  arrival.tick_wave(false,contact);
  assert(consumed==2);
  assert(arrival.enemies[0].life==760);
 }
 // Native ECL525 visits hosts retired by an earlier clear until the next
 // enemy-list visit. Two clears dispatch twice; a later-frame clear cannot revive them.
 {th19::GameWorld world;world.reward_mode=2;world.battle_frame=10;
  auto& enemy=world.enemies.emplace_back();enemy.id=1;enemy.sprite=2;enemy.life=10;
  th19::EclProgram program;program.subs.push_back({"Clear",0,32});
  program.bytecode.resize(32);
  for(int offset:{0,16}){program.bytecode[offset+4]=13;program.bytecode[offset+5]=2;
   program.bytecode[offset+6]=16;program.bytecode[offset+10]=255;}
  th19::AnmVm::seed_random(31);
  th19::EclVm first;first.attach_program(program);first.attach_world(&world);
  assert(first.start("Clear"));first.step();
  assert(!first.error()&&world.defeated==2&&world.deaths.size()==2);
  assert(!world.enemies[0].active&&(world.enemies[0].status_flags&0x200));
  const auto rng=th19::AnmVm::random_checkpoint(true);
  th19::EclVm leftRoot,rightRoot;th19::GameWorld right;
  th19::WorldCheckpoint saved(world,leftRoot,right,rightRoot);
  world.enemies[0].clear_retirement_frame=-1;saved.restore(world,leftRoot,right,rightRoot);
  assert(world.enemies[0].clear_retirement_frame==10);
  ++world.battle_frame;th19::EclVm later;later.attach_program(program);later.attach_world(&world);
  assert(later.start("Clear"));later.step();
  assert(!later.error()&&world.defeated==2&&th19::AnmVm::random_checkpoint(true)==rng);
 }
 // A retaining death callback cannot revive an ECL525-retired host on
 // its next manager visit (retail 0x50b321, Orin default frame6817).
 {th19::GameWorld world;world.reward_mode=2;
  auto& enemy=world.enemies.emplace_back();enemy.id=1;enemy.sprite=3;
  enemy.active=true;enemy.status_flags=0x08000200u;enemy.life=100;
  enemy.death_callback="BossGirlDead";
  const auto rng=th19::AnmVm::random_checkpoint(true);
  world.tick_wave(false);
  assert(world.enemies.empty());
  assert(world.defeated==0&&world.deaths.empty());
  assert(th19::AnmVm::random_checkpoint(true)==rng);
 }
 // Read-only retail Orin bomb centres, default seed frames6784..6848.
 // Cover the acceleration boundary and accumulated centi-grid displacement.
 {th19::PlayerBomb bomb;int stock=1;
  assert(bomb.start(7,2335,stock,-21.91f,432.f));
  const std::array<std::pair<int,float>,7> centres={{{39,355.95f},{60,283.5f},
    {61,279.58f},{62,275.69f},{101,151.56f},{102,149.08f},{103,146.63f}}};
  for(const auto& point:centres){
   while(bomb.frame<point.first)bomb.advance(-21.91f,432.f);
   assert(std::abs(bomb.x+21.91f)<.0001f);
   assert(std::abs(bomb.y-point.second)<.0001f);
  }
 }
 // Retail default frame7065: a left-wall input retains the -6 degree
 // Orin aura heading even though the clamped player x remains -140.
 {th19::ChargeRegion region;
  for(int i=0;i<6;++i)region.tick(7,true,-140.f,432.f,100.f,-1.f);
  assert(std::abs(region.x+140.81f)<.0001f);
  assert(std::abs(region.y-424.5f)<.0001f);
  assert(std::abs(region.radius-48.7455978f)<.0001f);
 }
 std::cout<<"2000 bullet slots, recycling, 15000 retired enemies, checkpoint, held-arrival HP/contact, feedback order and signed EX 100-slot release: PASS\n";
}
