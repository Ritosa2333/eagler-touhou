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
 // Retail 0x4d26a0/0x4d2a10: this absolute-coordinate vertex seam
 // cancels a bullet beyond Yachie's polygon. A convex half-plane test
 // rejects it, retaining an obstacle that changes the later CPU path.
 assert(th19::nativePolygonContactAt(-140.00006103515625f,90.24002075195312f,
     -140.f,413.19000244140625f,153.47731018066406f,-1.5707963705062866f,6,2.4000000953674316f));
 assert(th19::nativePolygonContactAt(32.f,64.f,32.f,64.f,48.f,0.f,6,2.4f));
 assert(!th19::nativePolygonContactAt(300.f,64.f,32.f,64.f,48.f,0.f,6,2.4f));


 // Retail20751: polygon cancellation visits the newest registered bullet first
 // even when physical slot numbers have been recycled out of that order.
 for(int mode:{0,2}){
  th19::GameWorld w;w.reward_mode=mode;const unsigned slots[]={3,0,2,1};
  for(int i=0;i<4;++i){auto& b=w.spawn_bullet();b.x=-3.f+2*i;b.y=128;b.kind=10;b.color=10;b.state=1;b.native_slot=slots[i];}
  assert(w.cancel_bullets_polygon(0,128,40,0,6)==4);assert(w.bullet_cancels.size()==4);
  for(int i=0;i<4;++i)assert(w.bullet_cancels[i].x==(mode==2?3.f-2*i:-3.f+2*i));
 }



 // Retail16710: invisible controllers born just inside the left edge
 // remember entry before drifting out; outside births remain unentered.
 for(bool inside:{false,true}){
  th19::EclProgram program;
  auto word=[&](unsigned n,int bytes){for(int i=0;i<bytes;++i)program.bytecode.push_back((n>>(8*i))&255);};
  auto instruction=[&](int op,std::initializer_list<unsigned> args){word(0,4);word(op,2);word(16+4*args.size(),2);word(0,2);word(255,1);word(args.size(),1);word(0,4);for(auto arg:args)word(arg,4);};
  auto bits=[](float x){unsigned v;std::memcpy(&v,&x,4);return v;};
  word(0,4);word(300,2);word(48,2);word(0,2);word(255,1);word(6,1);word(0,4);
  word(8,4);for(auto c:std::array<unsigned char,8>{'E','d','g','e',0,0,0,0})word(c,1);
  word(bits(inside?-147.67f:-149.67f),4);word(bits(296.32f),4);word(10,4);word(0,4);word(0,4);
  instruction(1,{});const unsigned boundary=program.bytecode.size();
  instruction(23,{1000});instruction(1,{});
  program.subs.push_back({"Parent",0,boundary});program.subs.push_back({"Edge",boundary,unsigned(program.bytecode.size())-boundary});
  std::vector<const th19::EclProgram*> programs{&program};th19::GameWorld w;w.reward_mode=2;
  auto* vm=w.spawn_enemy("Parent",0,0,1,0,0,&programs).vm.get();vm->step();
  auto it=std::find_if(w.enemies.begin(),w.enemies.end(),[](const auto& e){return e.x<-100;});assert(it!=w.enemies.end());
  assert(bool(it->status_flags&1u)==inside);
  if(inside){const auto id=it->id;it->vm.reset();it->vx=-2;
   for(int i=0;i<3;++i)w.tick_wave(false);
   for(const auto& e:w.enemies)assert(e.id!=id||!e.active);
  }
 }



 // Retail1486: ECL303 binds emitter98 in slot1 before its host retires.
 // Its random child must construct even without a subsequent render visit.
 {th19::EclProgram program;
  auto word=[&](unsigned n,int bytes){for(int i=0;i<bytes;++i)program.bytecode.push_back((n>>(8*i))&255);};
  auto instruction=[&](int op,std::initializer_list<int> args){
   word(0,4);word(op,2);word(16+4*args.size(),2);word(0,2);word(255,1);word(args.size(),1);word(0,4);
   for(auto arg:args)word(arg,4);
  };
  instruction(302,{2});instruction(303,{1,98});instruction(1,{});
  program.subs.push_back({"Bind",0,unsigned(program.bytecode.size())});
  const th19::u8 emitter[]={244,1,12,0,0,0,0,0,94,0,0,0,3,0,8,0,0,0,0,0};
  const th19::u8 puff[]={45,1,16,0,0,0,0,0,128,0,0,0,8,0,0,0,3,0,8,0,0,0,0,0};
  std::unordered_map<th19::i32,th19::AnmScriptLoc> bank;
  bank[98]={emitter,sizeof(emitter),nullptr};bank[94]={puff,sizeof(puff),nullptr};
  std::vector<const th19::EclProgram*> programs{&program};
  th19::GameWorld w;w.reward_mode=2;w.enemy_scripts=&bank;
  auto& e=w.spawn_enemy("Bind",0,128,1,0,0,&programs);
  th19::AnmVm::restore_random(961425711);
  e.vm->step();
  assert(th19::AnmVm::random_checkpoint()==1858884011u);
  assert(w.initialized_enemy_animations.count((th19::u64(e.id)<<4)|1));
 }


 // Retail16442: the first shield contact survives and still queries Aura.
 // Protection alone and an ordinary vulnerable overlap award no graze.
 for(bool protectedContact:{false,true})for(bool aura:{false,true}){
  th19::GameWorld w;w.reward_mode=2;w.player_x=0;w.player_y=128;
  w.charge_region.character=10;w.charge_region.held=aura;
  w.charge_region.x=0;w.charge_region.y=128;w.charge_region.radius=40;
  auto& b=w.spawn_bullet();b.state=1;b.kind=10;b.color=10;b.x=0;b.y=128;
  th19::AnmVm::restore_random(76917841,true);
  w.tick_graze(0,128,3,true);
  w.finish_bullet_graze(true,3,false,0,{},protectedContact);
  assert(w.grazed_bullets==int(protectedContact&&aura));
  assert((th19::AnmVm::random_checkpoint(true)!=76917841u)==(protectedContact&&aura));
 }

 // Retail y94 B3 seed1780921827, round2 8145..8210: Pending contact
 // returns zero and advances outside time; ordinary protected hit does not.
 for(bool ignoredContact:{false,true}){
  th19::GameWorld w;w.reward_mode=2;w.player_x=0;w.player_y=128;
  auto& b=w.spawn_bullet();b.state=1;b.kind=10;b.color=10;b.x=0;b.y=128;
  b.graze.stock=0;b.graze.elapsed=1;b.graze.previous=0;b.graze.outsideFrames=59;
  th19::AnmVm::restore_random(236792180,true);
  w.tick_graze(0,128,3,true);
  w.finish_bullet_graze(true,3,false,0,{},true,{},[&]{return ignoredContact;});
  assert(w.grazed_bullets==0&&th19::AnmVm::random_checkpoint(true)==236792180u);
  assert(b.graze.outsideFrames==59+int(ignoredContact));
  assert(b.graze.stock==int(ignoredContact));
  w.player_x=40;w.tick_graze(40,128,3,true);
  w.finish_bullet_graze(true,3);
  assert(w.grazed_bullets==int(ignoredContact));
  assert((th19::AnmVm::random_checkpoint(true)!=236792180u)==ignoredContact);
 }

 // Native4f5bf1: high-bank wait tests the integer countdown before
 // decrement. Half-speed remaining0.5 releases the following cancel.
 for(float step:{.5f,1.f}){
  th19::BulletChanges c;c.records[0].flags=0x40000001u;c.records[0].integers[0]=2;
  c.records[1].flags=0x400;c.begin(.04f,0);
  float vx=.04f,vy=0,x=0,y=224;
  const int visits=step==.5f?3:2;
  for(int i=0;i<visits;++i){c.tick(vx,vy,x,y,0,400,step);assert(c.immediate_events.empty());}
  c.tick(vx,vy,x,y,0,400,step);
  assert(c.immediate_events.size()==1&&c.immediate_events[0].flags==0x400);
 }

 // Retail422d27: Yachie's terminal bomb callback ends before Y drift,
 // interpolation and damage-area publication; its protection tail continues.
 {th19::PlayerBomb b;int stock=1;assert(b.start(10,620,stock,138.94f,430.8f));
  while(b.frame+1<b.duration)b.advance(138.94f,430.8f);
  const float y=b.y,r=b.radius;assert(b.active());
  b.advance(138.94f,430.8f);
  assert(b.frame==b.duration&&!b.active()&&b.occupied());
  assert(b.y==y&&b.radius==r);
 }

 // Retail12380 polygon clear admits a previously registered state2 age0
 // bullet. Only the explicit registration cutoff excludes later births.
 {th19::GameWorld w;w.reward_mode=2;
  const th19::u8 cancelVm[]={3,0,8,0,0,0,0,0};
  auto setup=[&](th19::Bullet& b){b.state=2;b.scripted=true;b.kind=12;b.color=10;
   b.x=0;b.y=128;b.age=0;b.animation.bind_entry(cancelVm,sizeof(cancelVm),nullptr);};
  setup(w.spawn_bullet());const auto cutoff=w.next_id;setup(w.spawn_bullet());
  assert(w.cancel_bullets_polygon(0,128,40,0,6,cutoff)==1);
  assert(w.bullets[0].state==th19::Bullet::Canceling&&w.bullets[1].state==2);
  assert(w.cancel_bullets_polygon(0,128,40,0,6)==1);
  assert(w.bullets[1].state==th19::Bullet::Canceling);
 }

 // Retail Yachie11003: Aura replaces the first EX At context before its
 // aim draw. Outside the Aura the same script must still draw normally.
 for(bool inside:{false,true}){
  th19::EclProgram program;
  const th19::u8 code[]={0,0,0,0,44,0,20,0,1,0,255,1,0,0,0,0,0,12,28,198,
    0,0,0,0,23,0,20,0,0,0,255,1,0,0,0,0,232,3,0,0,
    0,0,0,0,1,0,16,0,0,0,255,0,0,0,0,0,
    0,0,0,0,23,0,20,0,0,0,255,1,0,0,0,0,232,3,0,0,
    0,0,0,0,1,0,16,0,0,0,255,0,0,0,0,0};
  program.bytecode.assign(code,code+sizeof(code));
  program.subs.push_back({"Enable",0,56});program.subs.push_back({"Disable",56,36});
  std::vector<const th19::EclProgram*> programs{&program};
  th19::GameWorld world;world.reward_mode=2;world.charge_region.character=10;
  world.charge_region.held=inside;world.charge_region.x=0;world.charge_region.y=128;world.charge_region.radius=100;
  auto& e=world.spawn_enemy("Enable",0,128,1600,0,0,&programs);
  e.age=1;e.status_flags=0x500000;e.attack_entry=th19::Enemy::AttackEntry::StepScript;e.callbacks[0]="Disable";
  th19::AnmVm::restore_random(1059086047,true);
  world.advance_guarded_enemy_scripts();
  assert(th19::AnmVm::random_checkpoint(true)==(inside?1059086047u:146874255u));
  assert(bool(world.enemies[0].status_flags&0x80000u)==inside);
  if(inside){
   assert(world.enemies[0].vm->current_time()==-1000);
   world.tick_wave(false);
   assert(world.enemies[0].vm->current_time()==-999);
   assert(th19::AnmVm::random_checkpoint(true)==1059086047u);
  }

 }

 // Retail Yachie8615: C1 precedes enemy emission. A normal late-born bullet
 // survives the current clear, rewards contact, and joins the next callback.
 {th19::GameWorld world;world.reward_mode=2;
  const th19::u8 cancelVm[]={3,0,8,0,0,0,0,0};
  auto setup=[&](th19::Bullet& b){b.state=1;b.scripted=true;b.kind=1;b.color=3;
   b.x=b.y=0;b.age=1;b.animation.bind_entry(cancelVm,sizeof(cancelVm),nullptr);};
  setup(world.spawn_bullet());const auto before=world.next_id;
  setup(world.spawn_bullet());
  assert(world.cancel_bullets_polygon(0,0,40,0,6,before)==1);
  assert(world.bullets[0].state==th19::Bullet::Canceling&&world.bullets[1].state==1);
  assert(world.cancel_bullets_polygon(0,0,40,0,6,world.next_id)==1);
  assert(world.bullets[1].state==th19::Bullet::Canceling);
 }
 // The same callback boundary excludes late registered laser controllers.
 {th19::GameWorld world;world.reward_mode=2;
  th19::InfiniteLaser ray;ray.id=world.next_id++;ray.active=true;ray.phase=2;ray.age=5;
  ray.source.type=38;ray.x=0;ray.y=128;ray.angle=0;ray.length=64;ray.width=16;
  world.lasers.push_back(ray);const auto before=world.next_id;
  ray.id=world.next_id++;ray.age=0;world.lasers.push_back(ray);
  auto inside=[](float,float){return true;};
  assert(world.cancel_lasers_region(inside,true,{},0,false,false,0,false,before)>0);
  assert(world.lasers[0].length==0&&world.lasers[1].length==64);
  assert(world.cancel_lasers_region(inside,true,{},0,false,false,0,false,world.next_id)>0);
  assert(world.lasers[1].length==0);
 }

 // Retail round2 8050: state5 EX-disable has 0.03 units left inside the
 // previous CPU body, while its current shrinking body is already outside.
 // CPU registration retains it; a guard using current bounds would retire it.
 {th19::GameWorld world;world.reward_mode=2;world.enemies.emplace_back();
  auto& e=world.enemies.back();e.active=true;e.id=1;e.age=790;
  e.status_flags=0x580001u;e.set_absolute_position(-61.3899994f,475.769989f);
  e.body_half_width=39.5999985f;e.body_half_height=26.3999996f;
  e.cpu_body_half_width=41.6999969f;e.cpu_body_half_height=27.7999992f;
  world.advance_guarded_enemy_scripts();assert(world.enemies[0].active);
  assert(world.enemies[0].body_half_height==26.3999996f);
  e.cpu_body_half_width=e.cpu_body_half_height=-1;
  world.advance_guarded_enemy_scripts();assert(!world.enemies[0].active);
 }

 // A newly constructed VS script bullet keeps its full-rate timer even
 // inside Aura; the following manager visit first applies half-rate motion.
 // Retail round2 frame5007: applying Aura at birth shifts script400 by one frame.
 {th19::GameWorld world;world.reward_mode=2;
  world.charge_region.character=10;world.charge_region.held=true;
  world.charge_region.x=0;world.charge_region.y=128;world.charge_region.radius=100;
  auto& b=world.spawn_bullet();b.scripted=true;b.state=1;b.kind=10;
  b.x=0;b.y=128;b.vx=0;b.vy=2;b.changes.speed=2;
  b.changes.records[0].flags=0x40000001u;b.changes.records[0].integers[0]=10;
  b.changes.begin(2,1.570796327f);
  world.tick_wave(false);
  assert(world.bullets[0].age==1&&world.bullets[0].y==130);
  assert(world.bullets[0].changes.actions[4].elapsed==1);
  auto restored=world;
  world.advance_vs_projectiles();restored.advance_vs_projectiles();
  assert(world.bullets[0].y==131&&restored.bullets[0].y==131);
  assert(world.bullets[0].animation_clock_step==.5f);
  assert(world.bullets[0].changes.actions[4].elapsed==1.5f);
 }

 // Retail script400 retains native state4 as a stationary CPU obstacle.
 // Cancel contributes a half-step, then the entering ordinary visit finishes;
 // Aura scales both. Parameter1 suppresses the separate root, not the slot.
 for(bool slowed:{false,true})for(bool disableRoot:{false,true}){
  th19::GameWorld world;world.reward_mode=2;
  world.charge_region.character=10;world.charge_region.held=slowed;
  world.charge_region.x=0;world.charge_region.y=128;world.charge_region.radius=100;
  auto& b=world.spawn_bullet();const auto slot=b.native_slot;
  b.scripted=true;b.state=1;b.kind=10;b.color=10;b.cancel_script=16;b.age=1;
  b.x=0;b.y=128;b.vx=0;b.vy=.04f;b.changes.speed=.04f;
  // Case1 starts at native time6; synchronous dispatch plus the manager
  // tail publishes time7 at full speed, time6 after two Aura half-visits.
  // The slowed cancellation therefore keeps the physical slot one visit longer.
  const th19::u8 cancelVm[]={3,0,8,0,0,0,0,0,5,0,12,0,6,0,0,0,1,0,0,0,
                           44,1,12,0,6,0,0,0,77,0,0,0,
                           0,0,8,0,6,0,0,0,1,0,8,0,23,0,0,0};
  b.animation.bind_entry(cancelVm,sizeof(cancelVm),nullptr);
  th19::BulletChange cancel;cancel.flags=0x400;cancel.integers[0]=disableRoot;
  b.changes.immediate_events.push_back(cancel);
  world.advance_vs_projectiles();
  assert(world.bullets.size()==1&&world.bullets[0].state==th19::Bullet::Canceling);
  assert(world.bullets[0].animation.time==(slowed?6:7));
  assert(world.bullets[0].animation.sprite==77);
  const float expected=128.f+(slowed?.03f:.06f);
  assert(std::abs(world.bullets[0].y-expected)<.00003f);
  assert(!world.bullets[0].cancel_halfstep_origin&&world.bullets[0].native_slot==slot);
  assert(world.bullet_cancels.size()==size_t(!disableRoot));
  assert(world.sound_events.size()==1&&world.sound_events[0]==71);
  world.tick_wave(false);
  for(int i=1;i<16+int(slowed);++i){
   world.advance_vs_projectiles();assert(world.bullets.size()==1);
   world.tick_wave(false);
  }
  world.advance_vs_projectiles();
  assert(world.bullets.empty());assert(world.spawn_bullet().native_slot==slot);
 }

 // Script400 mode1 keeps its disabled root through a later result clear.
 // Lazy type resolution on a fresh slot must not resurrect that -1 descriptor.
 {th19::GameWorld world;world.reward_mode=2;
  const th19::u8 vm[]={3,0,8,0,0,0,0,0,5,0,12,0,6,0,0,0,1,0,0,0,
                      0,0,8,0,6,0,0,0,1,0,8,0,23,0,0,0};
  auto& b=world.spawn_bullet();b.kind=10;b.color=10;b.scripted=true;
  b.animation.bind_entry(vm,sizeof(vm),nullptr);
  th19::BulletChange cancel;cancel.flags=0x400;cancel.integers[0]=1;
  b.changes.immediate_events.push_back(cancel);world.advance_vs_projectiles();
  assert(world.bullets[0].cancel_script==-1&&world.bullet_cancels.empty());
  assert(world.sound_events.size()==1);
  auto restored=world;restored.cancel_all_bullets();
  assert(restored.bullets[0].cancel_script==-1&&restored.bullet_cancels.empty());
  assert(restored.sound_events.size()==2);
  world.cancel_all_bullets();assert(world.bullet_cancels.empty());
  auto& fresh=world.spawn_bullet();fresh.kind=10;fresh.color=10;
  assert(fresh.cancel_script==th19::Bullet::UninitializedCancelScript);
  world.cancel_all_bullets();assert(world.bullet_cancels.size()==1);
  assert(fresh.cancel_script>=0&&world.bullet_cancels[0].script==fresh.cancel_script);
  assert(world.sound_events.size()==4);
 }

 // Retail pl10 BossCard1_AtEt 7731..7733: invisible controllers use the
 // zero-size viewport body too and retire before the next ECL emission.
 {th19::GameWorld world;world.reward_mode=2;
  world.enemies.emplace_back();auto& emitter=world.enemies.back();
  emitter.id=1;emitter.active=true;emitter.sprite=-1;emitter.life=10;
  emitter.flags=0x120;emitter.body_half_width=emitter.body_half_height=0;
  emitter.set_absolute_position(-145.86f,143.16f);emitter.vx=-1.47f;emitter.vy=-.88f;
  world.tick_wave(false);assert(world.enemies.size()==1);
  assert(world.enemies[0].status_flags&1u);
  world.tick_wave(false);assert(world.enemies.empty());
 }

 // Retail Yachie 7569/7570: a late normal emitter reuses a moved slot.
 // It skips displacement on birth, clears the inherited movement bit in
 // the wrapper tail, and moves once before the following CPU collection.
 for(bool alreadyMoved:{false,true}){
  th19::GameWorld world;world.reward_mode=2;world.player_y=400;
  auto& prior=world.spawn_bullet();const auto slot=prior.native_slot;
  prior.motion_advanced=alreadyMoved;world.retire_bullet(prior);world.discard_retired_bullets();
  world.enemies.emplace_back();auto& enemy=world.enemies.back();
  enemy.id=100;enemy.active=true;enemy.sprite=0;enemy.life=100;
  enemy.set_absolute_position(0,128);
  bool emitted=false;
  world.tick_wave(false,[&](th19::Enemy&){
   if(!emitted){th19::LaserShooter shot;shot.type=10;shot.color=10;
    shot.aim_mode=3;shot.count1=shot.count2=1;shot.angle=1.58446431f;
    shot.speed=.04f;shot.speed2=1;assert(world.fire_bullets(shot,0,128));emitted=true;}
   return 0;
  });
  assert(emitted&&world.bullets.size()==1);
  const float vx=-.000546702358f,vy=.0399962626f;
  const float birthX=alreadyMoved?0:vx,birthY=alreadyMoved?128.f:128.f+vy;
  assert(world.bullets[0].native_slot==slot);
  assert(std::abs(world.bullets[0].x-birthX)<.0000001f);
  assert(std::abs(world.bullets[0].y-birthY)<.00002f);
  world.advance_vs_projectiles();
  assert(std::abs(world.bullets[0].x-(birthX+vx))<.0000001f);
  assert(std::abs(world.bullets[0].y-(birthY+vy))<.00002f);
 }

 // Retail 0x4ee640: a polygon clear includes the bullet type's full radius
 // and keeps its physical slot occupied until the cancellation animation ends.
 {th19::GameWorld world;world.reward_mode=2;
  th19::Bullet b;b.state=1;b.kind=1;b.color=3;b.x=41.5f;b.y=0;b.hit_width=0;b.native_slot=17;
  const th19::u8 cancelAnimation[]={3,0,8,0,0,0,0,0};
  b.animation.bind_entry(cancelAnimation,sizeof(cancelAnimation),nullptr);
  world.bullets.push_back(b);
  assert(world.cancel_bullets_polygon(0,0,40,0,6)==1);
  assert(world.bullets.size()==1&&world.bullets[0].native_slot==17);
  assert(world.bullets[0].state==th19::Bullet::Canceling);
  world.discard_retired_bullets();assert(world.bullets.size()==1);
 }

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
 // Late ECL Yachie flights miss the birth flight-manager visit; credit
 // flights registered before that visit advance immediately.
 for(bool credit:{false,true}){
  th19::GameWorld w;w.reward_mode=2;w.extra_frame=91;
  th19::GameWorld::ExtraFlight f;f.character=10;f.duration=108;f.birth_frame=91;f.credit_birth=credit;
  w.extra_flights.push_back(f);w.tick_wave();
  assert(w.extra_flights[0].age==(credit?1:0));
  ++w.extra_frame;w.tick_wave();
  assert(w.extra_flights[0].age==(credit?2:1));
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
