#include "player-hosts.hpp"
void setup(const std::string& home,unsigned section=10302,int charge=10000,unsigned carryToken=0){
 const unsigned stage=carryToken?unsigned(stageCarry.nextId):section<=7?1:section<=15?2:3;fresh(home);const std::array<std::int32_t,11> p{1,int(stage-1),int(section),0,0,1,123456789,54321,charge,6789,800};
 if(carryToken)check(th128_world_prepare_thprac_carry(carryToken)==1,th128_world_error());else check(th128_world_prepare_thprac128(p.data(),44)==1,th128_world_error());check(start(kStageEclNames[stage],1),th128_world_error());
 if(carryToken){const std::string name=kStageEclNames[stage];check(th128_world_bind_stage_carry_target(carryToken,name.data(),unsigned(name.size()),1)==1,th128_world_error());check(th128_world_restore_stage_carry_random(carryToken,int(stage),stageCarry.nextProgress,1)==1,th128_world_error());}
    installPracticeHosts(home, stage, charge);
    installBulletProfiles(home);
}
int main(int argc,char**argv){try{check(argc==3,"original assets and trace output");const std::string home=argv[1];setup(home,7,30000);
 const auto msg=read(home+"/st_a1.msg"),text=read(home+"/text.anm"),player=read(home+"/pl00.anm"),boss=read(home+"/boss01.anm"),front=read(home+"/front.anm");
 check(th128_world_enable_messages(msg.data(),unsigned(msg.size()),text.data(),unsigned(text.size()),player.data(),unsigned(player.size()),boss.data(),unsigned(boss.size()))==1,th128_world_error());
 check(th128_world_enable_message_front(front.data(),unsigned(front.size()))==1,th128_world_error());check(th128_world_enable_route_choice(front.data(),unsigned(front.size()),1,0,0)==1,th128_world_error());
 check(th128_world_enable_stage_transition(front.data(),unsigned(front.size()),1,0,0,0,1,0)==1,th128_world_error());check(th128_world_thprac_tools_set(1,worldGeneration)==1,th128_world_error());
 unsigned previous=0,ticks=0;std::ofstream trace(argv[2]);
 while(!stageTransition->state().requested){check(ticks<10000,"actual natural lastcard→routechoice→MSG21 bounded10000");unsigned held=messages->state().active?(ticks%2?1u:0u):512u;
 if(routeChoice->status().phase==th128::routechoice::Phase::Select){held=routeChoice->status().message74!=2?32:1;}
 else if(const auto enemy=world->bossEntity(0)){const auto x=world->playerAimPosition().x;if(enemy->x>x+4.5f)held|=128;else if(enemy->x<x-4.5f)held|=64;}
 check(th128_world_input(held,held&~previous,previous&~held)==1,th128_world_error());previous=held;const auto tick=th128_world_tick();++ticks;
 if(!tick||ticks%100==0||stageTransition->state().requested)trace<<"frame="<<world->frame()<<" phase="<<int(routeChoice->status().phase)<<" message="<<messages->state().entry<<":"<<messages->state().clock<<" error="<<th128_world_error()<<"\n";
 check(tick==1,"actual firstlastcard tick="+std::to_string(ticks)+" "+th128_world_error());
 const std::string draws=th128_world_bullet_draws();check(presentationError.empty(),presentationError);
 }
 const auto t=stageTransition->state();check(t.nextId>=2&&t.nextId<=4&&t.controlActionRecreate,"original confirmed route planned actual next stage");
 const auto token=th128_world_capture_stage_carry();check(token>0,th128_world_error());check(!normalRecord&&!normalReplay&&debugRunTainted,"practice never acquired ordinary score or replay owner");
 // This branch is compiled only once the actual product bridge exists.
 const auto saved=stageCarry;setup(home,0,30000,token);
 const auto nextMessage=read(home+"/"+stageRecordForId(saved.nextId)->message),nextBoss=read(home+"/boss01.anm");
 check(th128_world_enable_messages(nextMessage.data(),unsigned(nextMessage.size()),text.data(),unsigned(text.size()),player.data(),unsigned(player.size()),nextBoss.data(),unsigned(nextBoss.size()))==1,th128_world_error());
 check(th128_world_enable_message_front(front.data(),unsigned(front.size()))==1,th128_world_error());
 check(th128_world_enable_stage_transition(front.data(),unsigned(front.size()),saved.nextId,saved.nextProgress,0,0,1,0)==1,th128_world_error());
 check(th128_world_restore_stage_carry(token)==1,th128_world_error());check(th128_world_acknowledge_stage_transition(token)==1,th128_world_error());
 check(world->thpracChapter()&&world->thpracChapter()->stageId==unsigned(saved.nextId)&&debugRunTainted&&!normalRecord&&!normalReplay,"actualnextWorldprivatepracticeidentity");
 check(scoreRaw==saved.scoreRaw&&motivationRaw==saved.motivationRaw&&grazeGlobals.powerRaw==saved.powerRaw&&grazeGlobals.grazeCount==saved.grazeCount&&cumulativeFrozenArea==saved.cumulativeFrozenArea&&playerWindowControl.perfectCharge4b4d70==saved.perfectCharge,"exactrealcarryresourcesretained");
 check(th128_world_records_restore(0,0)==0,"practicecarrycannotbecomeordinaryrecord");
 check(th128_world_prepare_thprac_carry(token)==0,"consumedcarrycannotprepareagain");for(unsigned step=0;step<3;++step){check(th128_world_input(0,0,0)==1,th128_world_error());const auto tick=th128_world_tick();check(tick==1,th128_world_error());++ticks;}
 trace<<"actualtargetstage="<<saved.nextId<<" targetframe="<<world->frame()<<" preservedtaint="<<debugRunTainted<<"\n";
 std::cout<<"{\"passed\":true,\"checks\":"<<checks<<",\"actualWorldStarts\":"<<starts<<",\"actualTicks\":"<<ticks<<"}\n";return 0;
 }catch(const std::exception&e){std::cerr<<"FIRST_FAILURE "<<e.what()<<" checks="<<checks<<" starts="<<starts<<"\n";return 1;}}
