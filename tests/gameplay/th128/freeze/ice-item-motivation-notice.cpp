#include "runtime/WorldExports.cpp"
#include "../ecl-fixture.hpp"
#include <fstream>
#include <iostream>
#include <iterator>
#include <stdexcept>

static unsigned assertions=0,cases=0;
static void require(bool condition,const std::string& message){++assertions;if(!condition)throw std::runtime_error(message);}
static unsigned scriptCount(int script){const auto s=perfectHud->snapshots();return std::count_if(s.begin(),s.end(),[&](const auto& row){return row.state.script==script;});}
static std::vector<std::uint8_t> read(const char* path){std::ifstream f(path,std::ios::binary);return {std::istreambuf_iterator<char>(f),{}};}
int main(int argc,char** argv){try{
 require(argc==5, "front, bullet, enemy ANMs and type8 profile required");
 const auto front=read(argv[1]),bullet=read(argv[2]),enemy=read(argv[3]),profile=read(argv[4]);
 const auto stage=ecl_fixture::program({{"main",ecl_fixture::instruction(0,{},1000)}});
 std::string error;
 auto reset = [&]{
 th128_world_reset();
 require(th128_world_load("st_a1_1.ecl",11,stage.data(),unsigned(stage.size())),th128_world_error());
 require(th128_world_start("st_a1_1.ecl",11,1,34772),th128_world_error());
 require(th128_world_load_enemy_anm(1,enemy.data(),unsigned(enemy.size())),th128_world_error());
 require(th128_world_enable_bullets(profile.data(),unsigned(profile.size()),bullet.data(),unsigned(bullet.size()),0,400),th128_world_error());
 require(perfectHud->load(front,error),error);
 require(perfectHud->boot(0,error),error);
 perfectHudConfigured=true;
 playerFireConfigured=true;
 require(itemHost->enableIceItems(5,error),error);
 };
 reset();
 auto collect=[&](int value,int flag,int initialScore,std::size_t journalSize=0){
  motivationRaw=value;motivationFlag=flag;scoreRaw=initialScore;grazeSounds.assign(journalSize,{99,0});error.clear();
  require(itemHost->spawn(9,{24,400,0},0,0,error),error);
  ++cases;
  for(unsigned tick=0;tick<6;++tick){
   if(!itemHost->tick({24,400,0},1,false,error))return false;
  }
  require(itemHost->snapshots().empty(),"collected original ANM item released");
  return true;
 };
 require(collect(29999,0,100),error);
 require(motivationRaw==30000&&scoreRaw==101,"threshold motivation and original score increment");
 require(grazeSounds.size()==2&&grazeSounds[0].identifier==18&&grazeSounds[0].positionX==0
  &&grazeSounds[1].identifier==38&&std::abs(grazeSounds[1].positionX-24)<.001f,"original notice sound18 precedes positioned collection sound38");
 require(scriptCount(49)==1&&scriptCount(47)==0,"item threshold uses original front49");
 require(perfectHud->notice(error),error);require(scriptCount(47)==1&&scriptCount(49)==0,"charge notification owns shared original slot");
 require(collect(39999,0,10),error);require(scriptCount(49)==1&&scriptCount(47)==0,"item notice replaces charge47 at shared handle");
 require(collect(49999,0,20),error);require(scriptCount(49)==1,"repeated threshold does not duplicate notice");
 require(collect(99999,0,30),error);require(motivationRaw==100000&&grazeSounds.size()==2,"threshold before100000 cap");
 require(collect(100000,0,40),error);require(motivationRaw==100000&&grazeSounds.size()==1&&grazeSounds[0].identifier==38,"saturation does not retrigger threshold");
 require(collect(29998,0,50),error);require(motivationRaw==29999&&grazeSounds.size()==1,"below threshold only collection sound");
 require(collect(29999,1,60),error);require(motivationRaw==29999&&scoreRaw==61&&grazeSounds.size()==1,"motivation disable flag preserves collection reward");
 require(collect(50000,0,999999999),error);require(scoreRaw==999999999,"score saturation preserved");
 perfectHudConfigured=false;require(!collect(29999,0,80),"missing real HUD owner must reject");require(grazeSounds.empty()&&scoreRaw==80,"missing HUD cannot issue receipt or final collection reward");
 reset();require(!collect(29999,0,90,65535),"both required sounds must fit journal");require(grazeSounds.size()==65535&&scoreRaw==90,"journal budget rejects before partial audio batch");
 reset();playerFireConfigured=false;require(!collect(100,0,100),"unbound player/ice context remains rejected");require(grazeSounds.empty()&&scoreRaw==100,"unbound context has no reward");playerFireConfigured=true;
 for(unsigned tick=0;tick<60;++tick)require(perfectHud->tick(error),error);
 require(cases==11,"all ice-item cases reached");
 std::cout<<"ice-item motivation cases "<<cases<<", checks "<<assertions<<'\n';
 return 0;
 }catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}}
