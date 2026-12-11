// 00454080/004555f0 capture globals before managers; 004554b0 captures
// Player after reset and before Main. Input itself is priority16, not UI input.
#pragma once
#include "NativeReplayConfig.hpp"
// Playback temporarily installs its own equipment into the shared stage/menu
// globals. Keep the viewer's selection across retries and restore it before
// rebuilding either menu; the replay snapshot must never become their loadout.
static bool replayEquipmentSaved=false;
static std::array<int,4> replayEquipment{};
static void replayRestoreEquipment(){
 if(!replayEquipmentSaved)return;
 state.primary=replayEquipment[0];state.secondary=replayEquipment[1];
 state.primaryId=replayEquipment[2];state.secondaryId=replayEquipment[3];
 replayEquipmentSaved=false;
}
static void replayPrepare(bool retry){
 if(replay::playback()){
  stage_replay::Snapshot snapshot;
  if(!stage_replay::decode(snapshot,replay::metadata.data(),replay::metadataSize,replay::scene.data(),replay::stageSize))return;
  if(!replayEquipmentSaved){replayEquipment={state.primary,state.secondary,state.primaryId,state.secondaryId};replayEquipmentSaved=true;}
  randomSeed=snapshot.seed();::randomSeed=randomSeed;
  state.primaryId=snapshot.primaryId();state.secondaryId=snapshot.secondaryId();
  state.primary=item_data::idToCell[state.primaryId];state.secondary=item_data::idToCell[state.secondaryId];
  runPrimaryCount=snapshot.primaryCount();runPrimaryParameter=snapshot.primaryParameter();runSecondaryEnabled=snapshot.secondaryEnabled()!=0;
  ui.score=snapshot.scoreRaw();ui.graze=snapshot.graze();
 }else{
  runSecondaryEnabled=progress::secondaryEnabled();auto info=progress::itemInfo(state.primaryId,runSecondaryEnabled&&state.secondaryId==8);runPrimaryCount=info.count;runPrimaryParameter=info.parameter;
  if(retry)::randomSeed=randomSeed; // native retry syncs ANM to battle, not a fixed seed
  std::array<uint8_t,replay::metadataSize> meta{};std::array<uint8_t,replay::stageSize> snapshot{};
  auto m=[&](int offset,uint32_t value){replay::write32(meta.data()+offset,value);};
  auto s=[&](int offset,uint32_t value){replay::write32(snapshot.data()+offset,value);};
  auto global=[&](uint32_t address,uint32_t value){s(0x14+address-0x004e46f0,value);};
  // 00434330 constructor defaults, with the settings the web runtime actually
  // exposes. Keep native fields not modeled by the web runtime at their real
  // constructor values rather than copying another player's configuration.
  auto config=native_replay_config::defaults();
  config[0x22]=uint8_t(state.bgm);config[0x23]=uint8_t(state.se);
  for(int k=0;k<4;++k){config[4+k*2]=uint8_t(keyButtons[k]);config[5+k*2]=uint8_t(uint32_t(keyButtons[k])>>8);}
  std::memcpy(meta.data()+0x20,config.data(),config.size());
  m(0x84,uint32_t(-1));m(0x88,state.page);m(0x8c,state.scene);m(0x90,sceneOrdinal()+1);
  m(0x94,state.primaryId);m(0x98,state.secondaryId);m(0x9c,runSecondaryEnabled);m(0xa0,runPrimaryCount);m(0xa4,runPrimaryParameter);
  s(0,uint32_t(sceneOrdinal()+1)|(uint32_t(randomSeed)<<16));
  global(0x004e46f8,ui.score);global(0x004e4708,ui.graze);global(0x004e470c,uint32_t(-1));
  global(0x004e4710,state.primaryId);global(0x004e4714,state.secondaryId);global(0x004e4718,state.page);global(0x004e471c,state.scene);
  global(0x004e4720,runPrimaryCount);global(0x004e4724,runPrimaryParameter);global(0x004e4728,runSecondaryEnabled);
  global(0x004e472c,state.primaryId);global(0x004e4730,state.secondaryId);global(0x004e4734,state.page);global(0x004e4738,state.scene);
  // Ordinary TH143 scene selection fixes character/shot/difficulty to zero
  // (00463435/441/462). Other legacy fields begin with 004343e0's zero block.
  // 00432614..43264a uses difficulty-zero tables 004c5858/004c5840.
  global(0x004e4740,1000000);global(0x004e4744,1000000);global(0x004e4748,10000000);
  // 0044bd00 forces SHT power-per-level to 100; pl00a's max level is zero.
  // 004326a5..4326cf starts power at that minimum; 00434190 starts lives at 3.
  global(0x004e4750,100);global(0x004e4754,0);global(0x004e4758,100);global(0x004e4768,3);
  for(uint32_t n=0;n<20;n++)s(0xb8+n*4,n*0xdeaddeadu);
  s(0x108,1);replay::record(meta.data(),snapshot.data());
 }
}
static void replayActivate(){
 if(replay::playback()){
  status.px=float(replay::playerX())/128.f;status.py=float(replay::playerY())/128.f;
  input=replay::read32(replay::scene.data()+0xb4)?64:0;
  if(player>=0){vms[player].offsetX=320+status.px;vms[player].offsetY=16+status.py;}
 }else replay::capturePosition(int(status.px*128.f),int(status.py*128.f),(input&64)?1:0);
 replay::begin();
}
