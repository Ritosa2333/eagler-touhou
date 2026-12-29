#include "world-fixture.hpp"

#include <source_location>

static void check(bool ok, std::source_location where = std::source_location::current()) {
    if (!ok)
        throw std::runtime_error("continue carry line " + std::to_string(where.line()) + ": " + th128_world_error());
}

static void continuedSession() {
    world_fixture::start("st_a1_2.ecl", 0, 34772);
    const auto sourceGeneration = worldGeneration;
    world_fixture::start("st_a1_3.ecl", 0, 34772);
    normalRecord = std::make_shared<th128::record::NativeNormalRecord>(std::span<const std::uint8_t>{});
    normalReplay = std::make_shared<th128::record::NativeRunReplay>();
    stageCarry = {};
    stageCarry.valid = stageCarry.targetBound = stageCarry.preInitBound = true;
    stageCarry.gameRandomRestored = stageCarry.scalarRestored = true;
    stageCarry.sourceControlActionRecreate = stageCarry.sourceDestroyExisting = true;
    stageCarry.consumed = stageCarry.acknowledged = true;
    stageCarry.token = 7;
    stageCarry.sourceGeneration = sourceGeneration;
    stageCarry.restoredGeneration = stageCarry.scalarRestoredGeneration = worldGeneration;
    stageCarry.sourceTransitionSerial = 1;
    stageCarry.sourceCurrentId = 2;
    stageCarry.nextId = 3;
    stageCarry.sourceControlCurrent = stageCarry.sourceControlPending = 7;
    stageCarry.sourceWorldName = "st_a1_2.ecl";
    stageCarry.targetWorldName = worldStartedName;
    stageCarry.normalRecord = normalRecord;
    stageCarry.normalReplay = normalReplay;
    motivationRaw = -1;
    scoreRaw = 250000;
}

static void openContinue(){
 originalPauseMenu->open(true,originalContinueCount,true,world->frame(),false);
 for(unsigned i=0;i<10;++i)originalPauseMenu->tick({0,0});
 check(originalPauseMenu->state().ready);
 if(originalContinueCount<5){
  check(originalPauseMenu->state().selection==0&&!originalPauseMenu->state().disabled[0]);
  originalPauseMenu->tick({0,1});
  for(unsigned i=0;i<20&&originalPauseMenu->state().action!=th128::pause::Action::Continue;++i)originalPauseMenu->tick({0,0});
  check(originalPauseMenu->state().action==th128::pause::Action::Continue);
 }
 motivationRaw=-1;
}
int main(int argc,char** argv){
 try{
  if(argc!=2)throw std::runtime_error("pinned front required");
  const auto front = world_fixture::read(argv[1], 1993048);
  continuedSession();
  check(stageControl.sessionConstructed() && stageControl.current() == 7);
  check(stageControl.request(12).pending==12);check(stageControl.consume({true,0}).status==th128::stage::CommitStatus::Applied);
  check(stageControl.sessionConstructed()&&stageControl.sessionFlag()==0);
  originalPauseMenu=std::make_unique<th128::pause::Host>();originalPauseMenu->load(front);
  check(ordinaryCarrySessionPresent(true));unsigned accepted=1,rejected=0;
  for(unsigned count=1;count<=5;++count){
   openContinue();const auto serial=originalPauseMenu->state().serial;
   if(count==1){
    soundJournalWindowSerial=1;check(th128_world_pause_commit(2)==0);soundJournalWindowSerial=0;
    check(originalContinueCount==0&&ordinaryCarryContinue.pauseSerial==0);++rejected;
    motivationRaw=1;check(th128_world_pause_commit(2)==0);motivationRaw=-1;
    check(originalContinueCount==0&&ordinaryCarryContinue.pauseSerial==0);++rejected;
   }
   check(th128_world_pause_commit(2)==1);
   check(!originalPauseMenu->state().active&&originalContinueCount==int(count));
   check(stageCarry.originalContinueCount==0&&ordinaryCarryContinue.currentCount==int(count));
   check(ordinaryCarryContinue.pauseSerial==serial&&stageControl.sessionFlag()==0&&scoreRaw==0&&motivationRaw==20000);
   check(ordinaryCarrySessionPresent(true));++accepted;
   check(th128_world_pause_commit(2)==0&&ordinaryCarryContinue.currentCount==int(count));++rejected;
   originalContinueCount=int(count+1);check(!ordinaryCarrySessionPresent(true));originalContinueCount=int(count);++rejected;
   const auto proof=ordinaryCarryContinue;
   ordinaryCarryContinue={};check(!ordinaryCarrySessionPresent(true));ordinaryCarryContinue=proof;++rejected;
   const auto token=stageCarry.token;stageCarry.token=token+1;check(!ordinaryCarrySessionPresent(true));stageCarry.token=token;++rejected;
   const auto generation=ordinaryCarryContinue.generation;ordinaryCarryContinue.generation=generation+1;check(!ordinaryCarrySessionPresent(true));ordinaryCarryContinue.generation=generation;++rejected;
   auto record=normalRecord;normalRecord=std::make_shared<th128::record::NativeNormalRecord>(std::span<const std::uint8_t>{});
   stageCarry.normalRecord=normalRecord;check(!ordinaryCarrySessionPresent(true));normalRecord=record;stageCarry.normalRecord=record;++rejected;
   auto replay=normalReplay;normalReplay=std::make_shared<th128::record::NativeRunReplay>();
   stageCarry.normalReplay=normalReplay;check(!ordinaryCarrySessionPresent(true));normalReplay=replay;stageCarry.normalReplay=replay;++rejected;
  }
  openContinue();check(originalPauseMenu->state().disabled[0]&&originalPauseMenu->state().selection==1);
  const auto last=ordinaryCarryContinue.pauseSerial;check(th128_world_pause_commit(2)==0);
  check(originalContinueCount==5&&ordinaryCarryContinue.pauseSerial==last);++rejected;
  // A real menu commit cannot legitimize an unproven pre-existing count.
  originalPauseMenu=std::make_unique<th128::pause::Host>();originalPauseMenu->load(front);
  ordinaryCarryContinue={};originalContinueCount=1;check(!ordinaryCarrySessionPresent(true));
  openContinue();check(th128_world_pause_commit(2)==1);check(originalContinueCount==2&&!ordinaryCarrySessionPresent(true));
  check(ordinaryCarryContinue.pauseSerial==0);++rejected;
  std::cout << "continue carry accepted=" << accepted << " rejected=" << rejected << '\n';
  return 0;
 }catch(const std::exception& error){std::cerr<<error.what()<<'\n';return 1;}
}
