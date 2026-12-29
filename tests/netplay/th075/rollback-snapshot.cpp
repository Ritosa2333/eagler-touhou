// Exercise the private play loop and rollback journal in the same translation unit.
#include "sdl/Multiplayer.cpp"

extern "C" {
// Diagnostic-only restore equivalence gate. It never enters published Wasm.
EMSCRIPTEN_KEEPALIVE int th075_probe_rollback(unsigned span){
 using namespace th075::sdl::multiplayer;using namespace th075;using namespace th075::sdl;
 const unsigned phase=span>>8;span&=255;
 if(enabled||!app||!app->battle||span<1||span>16||phase>3)return 0;
 counts={};cancel={};frame=0;restarts=0;digest=0;app->collectRollbackSound=true;app->graphics.suppress(true);
 const auto run=[&](unsigned ticks,unsigned variant,std::vector<u32>* trace,bool draw=false){app->graphics.suppress(!draw);for(unsigned n=0;n<ticks;++n){
  std::array<Netplay::FrameInput,Netplay::MAX_PLAYERS> inputs{};
  for(unsigned side=0;side<2;++side){const auto t=frame+variant*7+side*13;inputs[side].buttons=u16(((t/19)%2?1:2)|((t%11<3)?(16u<<((t/11)%4)):0));}
  if(!play(inputs))return false;
  if(trace)trace->push_back(world_digest());++frame;
 }return true;};
 if(!run(phase==1?45:360,0,nullptr))return 0;
 if(phase==2){app->battle->simulation.rules.phase=BattlePhase::RoundKnockout;app->battle->simulation.rules.countdown=15;}
 if(phase==3){app->battle->simulation.rules.phase=BattlePhase::RoundRecovery;app->battle->simulation.rules.countdown=155;}
 auto checkpoint=app->capture_rollback();const auto initialCounts=counts;const auto initialCancel=cancel;const auto initialFrame=frame;
 std::vector<u32> expected,actual;
 if(!run(span,0,&expected,true))return 0;
 const ReplayRound expectedRecord=*app->battle->simulation.replay.round;
 const auto reset=[&]{if(!app->restore_rollback(*checkpoint))return false;counts=initialCounts;cancel=initialCancel;frame=initialFrame;return true;};
 if(!reset()||!run(span,1,nullptr)||!reset()||!run(span,0,&actual))return 0;
 const auto& record=*app->battle->simulation.replay.round;
 const bool same=expected==actual&&expectedRecord.playerInputs==record.playerInputs&&expectedRecord.randomValues==record.randomValues&&expectedRecord.auxiliaryInputs==record.auxiliaryInputs&&expectedRecord.events==record.events;
 app->collectRollbackSound=false;app->rollbackSounds.clear();app->graphics.suppress(false);
 return same?1:0;
}
}
