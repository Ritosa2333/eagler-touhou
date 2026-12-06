#include "GameWorld.hpp"
#include "WorldCheckpoint.hpp"
#include "PlayerDamage.hpp"
#include <cassert>
#include <iostream>
#include <fstream>
int main(int argc,char**argv){
 using namespace th19;
 GameWorld w;Enemy host;host.id=100;host.x=0;host.y=100;
 const int from[]={0,1,4,5,8,9,18,2},to[]={4,4,18,18,20,31,33,2};
 for(int i=0;i<8;i++){auto&b=w.spawn_bullet();b.kind=from[i];b.color=6;b.x=0;b.y=100;b.age=21;b.vx=1;b.vy=2;}
 w.strengthen_tsukasa_bullets(host);
 for(int i=0;i<8;i++){const auto&b=w.bullets[i];assert(b.kind==to[i]);assert(b.color==(i<2||i==7?6:1));assert(b.vx==1&&b.vy==2&&b.age==21);assert(b.last_tsukasa_id==100);if(i!=7)assert(b.hit_width==nativeBulletContactRadius(to[i]));}
 w.strengthen_tsukasa_bullets(host);assert(w.bullets[0].kind==4);
 host.id=101;w.strengthen_tsukasa_bullets(host);assert(w.bullets[0].kind==18);
 host.id=102;w.strengthen_tsukasa_bullets(host);assert(w.bullets[0].kind==33);
 for(int age:{20,21})for(float x:{31.99f,32.f}){
  GameWorld t;auto&b=t.spawn_bullet();b.kind=0;b.age=age;b.x=x;b.y=100;t.strengthen_tsukasa_bullets(host);
  assert(b.kind==(age==21&&x<32?4:0));
 }
 GameWorld right;EclVm root,rr;WorldCheckpoint checkpoint(w,root,right,rr);
 w.bullets[0].age=0;w.bullets[0].last_tsukasa_id=0;checkpoint.restore(w,root,right,rr);
 assert(w.bullets[0].age==21&&w.bullets[0].last_tsukasa_id==102);
 // The native callback runs through the regular world tick, not just the helper.
 GameWorld t;auto&e=t.spawn_enemy("",0,100,200,0,0);e.native_update_callback=2;
 auto&b=t.spawn_bullet();b.kind=4;b.x=0;b.y=100;b.age=20;b.scripted=true;
 t.tick_wave();assert(t.bullets[0].kind==18&&t.bullets[0].age==21);
 // Retail12888: counter arrivals and script births expose different timer phases.
 for(bool counter:{false,true}){
  GameWorld v;v.reward_mode=2;auto&host=v.spawn_enemy("",0,100,200,0,0);host.native_update_callback=2;
  auto&shot=v.spawn_bullet();shot.kind=1;shot.x=0;shot.y=100;shot.age=20;
  shot.scripted=!counter;shot.reflected=counter;
  v.tick_wave();assert(v.bullets[0].age==21&&v.bullets[0].kind==(counter?1:4));
  v.tick_wave();assert(v.bullets[0].age==22&&v.bullets[0].kind==4);
 }
 // Retail second-round10973: birth strengthening samples the registered center,
 // before the first motion. The 0.05px shift crosses the strict32px boundary.
 {
  GameWorld birth;birth.reward_mode=2;
  auto&host=birth.spawn_enemy("",135.009995f,292.779999f,200,0,0);
  host.previous_x=135.050003f;host.previous_y=292.790009f;
  host.extra_birth_motion=true;host.native_update_callback=2;
  auto&shot=birth.spawn_bullet();shot.kind=9;shot.color=13;shot.age=90;
  shot.scripted=true;shot.x=142.350418f;shot.y=323.942841f;
  birth.tick_wave();assert(birth.bullets[0].kind==31);
  assert(birth.bullets[0].hit_width==4.f);
 }
 // Retail B2 seed2040366540 frame10392: arrival strengthening must precede
 // the death-chain scan. Both observed kind1 bullets survive as kind4.
 {
  EclProgram program;program.anims={"pl08b.anm"};
  const auto instruction=[&](u32 time,u16 id,i32 parameter){
   const u32 begin=u32(program.bytecode.size());program.bytecode.resize(begin+20);
   const auto word=[&](u32 offset,u32 value,int bytes){for(int i=0;i<bytes;++i)program.bytecode[begin+offset+i]=u8(value>>(8*i));};
   word(0,time,4);word(4,id,2);word(6,20,2);word(10,255,1);word(11,1,1);word(16,u32(parameter),4);
  };
  instruction(0,624,2);instruction(1000000,0,0);
  program.subs.push_back({"ExAttack",0,u32(program.bytecode.size())});
  GameWorld arrival;arrival.reward_mode=2;
  for(auto point:{std::pair{109.925522f,182.728775f},std::pair{138.061539f,219.347519f}}){
   auto&bullet=arrival.spawn_bullet();bullet.kind=1;bullet.color=10;bullet.age=40;
   bullet.scripted=true;bullet.x=point.first;bullet.y=point.second;
  }
  GameWorld::ExtraFlight flight;flight.id=100;flight.character=8;flight.age=flight.duration=1;
  flight.x=133.560608f;flight.y=194.251068f;flight.sub="ExAttack";flight.programs={&program};
  arrival.extra_flights.push_back(flight);arrival.resolve_marisa_extra_arrivals();
  assert(arrival.enemies.size()==1&&arrival.enemies[0].native_update_callback==2);
  assert(arrival.enemies[0].extra_birth_strengthening_visited);
  assert(arrival.bullets[0].kind==4&&arrival.bullets[1].kind==4);
  DeathChain chain;chain.x=111.730003f;chain.y=210.199997f;chain.duration=40;chain.age=4;chain.target=80;
  arrival.cancel_death_chain_bullets(chain,27.0761719f,10392);
  assert(arrival.cancelled_bullets==0&&arrival.chain_bullet_transits.empty());
  GameWorld other;EclVm l,r;WorldCheckpoint checkpoint(arrival,l,other,r);
  arrival.enemies[0].extra_birth_strengthening_visited=false;checkpoint.restore(arrival,l,other,r);
  assert(arrival.enemies[0].extra_birth_strengthening_visited);
  // A later arrival into the radius must not receive a duplicate birth visit.
  auto&later=arrival.spawn_bullet();later.kind=1;later.age=40;later.scripted=true;later.x=133;later.y=194;
  arrival.tick_wave();assert(arrival.bullets.back().kind==1);
  arrival.tick_wave();assert(arrival.bullets.back().kind==4);
 }
 // Birth strengthening precedes BombInf, while contact/motion and accounting
 // remain deferred. Restoring between those visits must not construct twice.
 {
  EclProgram program;program.anims={"pl08b.anm"};program.bytecode.resize(40);
  const auto word=[&](int offset,u32 value,int bytes){for(int i=0;i<bytes;++i)program.bytecode[offset+i]=u8(value>>(8*i));};
  word(4,624,2);word(6,20,2);word(10,255,1);word(11,1,1);word(16,2,4);
  word(20,1000000,4);word(26,20,2);word(30,255,1);program.subs.push_back({"ExAttack",0,40});
  GameWorld target;target.reward_mode=2;auto&bullet=target.spawn_bullet();bullet.kind=4;bullet.color=4;
  bullet.age=75;bullet.scripted=true;bullet.x=-120.150269f;bullet.y=163.639282f;
  GameWorld::ExtraFlight flight;flight.id=100;flight.character=8;flight.age=flight.duration=1;
  flight.x=-152.028625f;flight.y=161.665497f;flight.sub="ExAttack";flight.programs={&program};
  auto&outside=target.spawn_bullet();outside.kind=4;outside.color=4;outside.age=75;
  outside.scripted=true;outside.x=-145.f;outside.y=163.639282f;
  target.extra_flights.push_back(flight);target.prepare_tsukasa_birth_strengthening(-120.150269f,163.639282f,10,10,0);
  assert(target.bullets[1].kind==4&&target.bullets[1].last_tsukasa_id==0);
  assert(target.bullets[0].kind==18&&target.extra_arrivals==0&&target.enemies.empty());
  assert(target.last_spawned_id==0);

  assert(!target.extra_flights[0].arrival_registered&&target.extra_flights[0].prepared_birth_id!=0);
  GameWorld other;EclVm l,r;WorldCheckpoint saved(target,l,other,r);
  target.resolve_marisa_extra_arrivals();assert(target.enemies.size()==1&&target.extra_arrivals==1&&target.extra_flights.empty()&&target.bullets[1].kind==18);
  saved.restore(target,l,other,r);target.prepare_tsukasa_birth_strengthening(-120.150269f,163.639282f,10,10,0);
  target.resolve_marisa_extra_arrivals();assert(target.enemies.size()==1&&target.extra_arrivals==1&&target.extra_flights.empty()&&target.bullets[1].kind==18);
 }
 // Retail B2 seed303584975 frame10228: C3 leaves a 16px head,
 // but CPU must retain the previous 41.8175px rectangle until manager retirement.
 {
  GameWorld cut;cut.reward_mode=2;InfiniteLaser beam;beam.straight=true;
  beam.x=127.365982f;beam.y=448;beam.angle=-2.0789535f;
  beam.length=41.8175f;beam.straight_target=160;beam.width=16;beam.phase=2;beam.age=14;
  beam.source.speed=2.05000067f;cut.lasers.push_back(beam);
  cut.cancel_lasers_circle(111,410.779999f,24,true,false,0,true);
  assert(cut.lasers.size()==1&&cut.lasers[0].active&&cut.lasers[0].cancel_pending);
  assert(cut.lasers[0].length==16&&cut.lasers[0].contact_span().length==beam.length);
  cut.advance_vs_projectiles();
  assert(cut.lasers.empty()||!cut.lasers[0].active);
 }
 // A leading cut reaching exactly the native24px retirement threshold also
 // retains the registered shape, even though its live origin is shifted.
 {
  GameWorld cut;cut.reward_mode=2;InfiniteLaser beam;beam.straight=true;
  beam.x=0;beam.y=100;beam.angle=0;beam.length=40;beam.straight_target=100;
  beam.width=16;beam.phase=2;beam.age=14;cut.lasers.push_back(beam);
  cut.cancel_lasers_circle(8,100,1,true,false,0,true);
  assert(cut.lasers.size()==1&&cut.lasers[0].active&&cut.lasers[0].cancel_pending);
  assert(cut.lasers[0].x==16&&cut.lasers[0].length==24);
  assert(cut.lasers[0].contact_span().x==0&&cut.lasers[0].contact_span().length==40);
  assert(beam.hitsPlayer(20,100));
  assert(!cut.lasers[0].hitsPlayer(20,100)); // CPU span survives; physical hit does not.
 }
 // Retail B2 fifth17041: finite-line slope/intercept must preserve this
 // exact reflected origin; a 42e-6px ray error changes the repel grid at17044.
 {
  InfiniteLaser beam;beam.straight=true;beam.x=-148;beam.y=375.443451f;
  beam.angle=.509560823f;beam.length=149.959961f;beam.source.length=24;
  beam.straight_changes.reflecting=true;beam.straight_changes.reflect_edges=2;
  const auto children=beam.reflections();assert(children.size()==1);
  assert(children[0].x==-18.152416229248047f&&children[0].y==448.f);
  PlayerDamage damage;int invulnerable=0;
  const float cx=children[0].x+std::cos(children[0].angle)*25.0699997f*.5f;
  const float cy=children[0].y+std::sin(children[0].angle)*25.0699997f*.5f;
  damage.contact(true,-2.078125f,432.f,cx,cy,invulnerable);
  float x=-2.078125f,y=432.f;damage.moveRepelled(x,y);damage.frame=1;damage.moveRepelled(x,y);
  assert(x==-.265625f&&y==428.5f);
 }
 // Retail B3 seed2113712179: the contact-retired reflected segment still
 // grows from25.07 to26.21 before its final CPU export at13454.
 {
  GameWorld world;world.reward_mode=2;InfiniteLaser beam;beam.straight=true;
  beam.x=26.8108044f;beam.y=448;beam.angle=-1.04693627f;
  beam.length=25.0699997f;beam.straight_target=160;beam.source.max_length=160;
  beam.source.speed=1.1400001049f;beam.width=16;beam.phase=2;beam.age=1;
  beam.cancel_pending=true;beam.contact_retire_cpu_visit=true;world.lasers.push_back(beam);
  world.advance_vs_projectiles();
  assert(world.lasers.size()==1&&world.lasers[0].contact_retire_cpu_visit==2);
  const auto& registered=world.lasers[0];
  assert(registered.contact_span().length==26.21f);
  assert(!registered.hitsPlayer(38.921875f,432));
  world.cancel_lasers_circle(38.921875f,432,64);
  assert(world.cancelled_bullets==1); // The CPU rescue can clear the pending span again.
  world.finish_new_lasers();assert(world.lasers.empty());
 }
 // Native B3 second13684..13704, bullet at(-156.977722,385.03772):
 // Aura half-steps keep ANM41's large startup sprite through13703.
 // ANM41 sprite1(-1), jump(15 ->63), sprite0/stop(63) clock boundary.
 {
  std::vector<u8> code;
  const auto append=[&](u16 op,i16 time,std::initializer_list<u32> args){
   const size_t at=code.size();code.resize(at+8+args.size()*4);
   const auto word=[&](size_t off,u32 value,int n){for(int i=0;i<n;++i)code[at+off+i]=u8(value>>(i*8));};
   word(0,op,2);word(2,8+args.size()*4,2);word(4,u16(time),2);
   size_t off=8;for(auto value:args){word(off,value,4);off+=4;}
  };
  append(300,-1,{1});append(200,15,{28,63});append(300,63,{0});append(3,63,{});
  AnmVm vm;vm.bind(code.data(),code.size());vm.clock_after_execution=true;vm.stop_clock_when_halted=true;vm.time=-1;vm.tick();
  const float expected[]={1,2,3,4,5,6,7,7.5f,8.5f,9,9.5f,10,10.5f,11,11.5f,12,12.5f,13,14,15,63};
  float previous=0;
  for(size_t i=0;i<std::size(expected);++i){
   const float step=i+1==std::size(expected)?1.f:expected[i]-previous;
   vm.tick(nullptr,true,step);previous=expected[i];
   assert(float(vm.time)+vm.clock_fraction==expected[i]);
   assert(vm.sprite==(i+1==std::size(expected)?0:1));
  }
 }
 // Retail third7815..7816: an out-of-field reflection is born at the end
 // of the late list visit. Its next early CPU tick does not publish bit1.
 {
  GameWorld world;world.reward_mode=2;InfiniteLaser parent;parent.straight=true;
  parent.id=100;parent.x=0;parent.y=460;parent.angle=-.1f;parent.length=80;
  parent.straight_target=80;parent.width=16;parent.phase=2;parent.offscreen_grace=30;
  parent.source.x=0;parent.source.y=460;parent.source.angle=parent.angle;
  parent.source.length=parent.source.max_length=80;parent.source.width=16;parent.source.speed=1;
  parent.straight_changes.reflecting=true;parent.straight_changes.reflect_edges=2;
  parent.straight_changes.reflect_speed=1;parent.rectangle_clear_registered=true;
  world.lasers.push_back(parent);world.finish_new_lasers();assert(world.lasers.size()==2);
  const auto child=world.lasers.back();assert(!child.rectangle_clear_registered);
  world.lasers={child};world.advance_vs_projectiles();assert(world.lasers[0].age==1);
  world.cancel_lasers_rect(0,460,200,200,0);assert(world.cancelled_bullets==0);
  world.finish_new_lasers();assert(world.lasers[0].rectangle_clear_registered);
  world.cancel_lasers_rect(0,460,200,200,0);assert(world.cancelled_bullets>0);
 }
 // B4 seed296465585 / second14212: the straight laser that enters
 // Pending does not award Aura graze from the newly assigned six-tick protection.
 // Other protected beams and the following frame retain their own graze visit.
 {
  GameWorld world;world.reward_mode=2;world.battle_frame=14211;
  world.player_x=-124.6875f;world.player_y=432;
  world.charge_region.character=8;world.charge_region.held=true;
  world.charge_region.x=-124.69f;world.charge_region.y=432;
  world.charge_region.radius=50;world.charge_region.angle=0;
  InfiniteLaser beam;beam.id=12312;beam.straight=true;beam.phase=2;beam.age=33;
  beam.x=-145.229858f;beam.y=405.723755f;beam.angle=-2.42001987f;
  beam.length=28.8500061f;beam.width=16;beam.graze_clock=32;
  beam.cut_contact=InfiniteLaser::ContactSpan{-97.1807327f,448,92.8500061f};
  beam.player_hit_frame=world.battle_frame;world.lasers.push_back(beam);
  world.finish_laser_graze(true,3,true);
  assert(world.grazed_bullets==0&&world.lasers[0].graze_clock==32);
  world.lasers[0].player_hit_frame=-1;
  world.finish_laser_graze(true,3,true);
  assert(world.grazed_bullets==1&&world.lasers[0].graze_clock==33);
 }
 // Retail morph constructor publishes clock1. Early/late strengthening
 // must converge: the pending ordinary ANM pass cannot tick it twice.
 for(float step:{.5f,1.f})for(bool pending:{false,true}){
  std::vector<u8> code;
  const auto append=[&](u16 op,i16 time,std::initializer_list<u32> args){
   const size_t at=code.size();code.resize(at+8+args.size()*4);
   const auto word=[&](size_t off,u32 value,int n){for(int i=0;i<n;++i)code[at+off+i]=u8(value>>(i*8));};
   word(0,op,2);word(2,8+args.size()*4,2);word(4,u16(time),2);
   size_t off=8;for(auto value:args){word(off,value,4);off+=4;}
  };
  append(300,0,{1});append(300,15,{0});append(3,15,{});
  std::unordered_map<i32,AnmScriptLoc> scripts; scripts[41]={code.data(),u32(code.size()),nullptr};
  GameWorld world;world.reward_mode=2;world.bullet_scripts=&scripts;
  if(step==.5f){world.charge_region.character=8;world.charge_region.held=true;
   world.charge_region.x=0;world.charge_region.y=100;world.charge_region.radius=50;}
  auto& shot=world.spawn_bullet();shot.kind=1;shot.color=10;shot.age=30;
  shot.x=0;shot.y=100;shot.scripted=true;
  Enemy host;host.id=100;host.x=0;host.y=100;
  if(pending)world.advance_vs_projectiles();else world.tick_wave(false);
  world.strengthen_tsukasa_bullets(host);
  assert(world.bullets[0].animation.time==1);
  if(pending)world.tick_wave(false);
  assert(world.bullets[0].animation.time==1&&world.bullets[0].animation.clock_fraction==0);
  world.tick_wave(false);
  assert(float(world.bullets[0].animation.time)+world.bullets[0].animation.clock_fraction==1.f+step);
 }
 if(argc>1){
  std::ifstream f(argv[1],std::ios::binary);std::vector<u8>bytes((std::istreambuf_iterator<char>(f)),{});
  EclProgram p;assert(p.load(bytes.data(),bytes.size()));
  for(const char* name:{"ExAttack","ExAttack2"}){
   GameWorld a;a.attach_program(p);a.spawn_enemy(name,0,100,200,0,0);
   auto&shot=a.spawn_bullet();shot.kind=4;shot.age=21;shot.x=0;shot.y=100;
   a.tick_wave();assert(a.enemies[0].native_update_callback==2);
   assert(a.bullets[0].kind==18);assert(!a.unhandled_opcodes.count(624));
  }
 }
 std::cout<<"Tsukasa native morph boundaries, progression, world tick and rollback PASS\n";
}

