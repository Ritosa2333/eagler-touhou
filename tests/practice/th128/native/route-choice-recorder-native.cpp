#include "player-hosts.hpp"
int main(int argc,char**argv){try{check(argc==3,"resources");const std::string home=argv[1];
 for(bool bind:{false,true}){startBossPractice(home,5);const auto msg=read(home+"/st_a1.msg"),text=read(home+"/text.anm"),player=read(home+"/pl00.anm"),boss=read(home+"/boss01.anm"),front=read(home+"/front.anm");
 check(th128_world_enable_messages(msg.data(),unsigned(msg.size()),text.data(),unsigned(text.size()),player.data(),unsigned(player.size()),boss.data(),unsigned(boss.size()))==1,th128_world_error());
 check(th128_world_enable_message_front(front.data(),unsigned(front.size()))==1,th128_world_error());
 if(bind)check(th128_world_enable_route_choice(front.data(),unsigned(front.size()),1,0,0)==1,th128_world_error());
 check(!messages->recordAuxiliaryLive().has_value(),"actual MSG contains routechoice requiring owning host");
 check(th128_world_thprac_replay_begin(10)==1&&th128_world_thprac_replay_clock(10+1./60,60)==1,th128_world_error());const auto advanced=th128_world_tick();
 if(bind){check(advanced==1&&world->frame()==1,th128_world_error());check(thpracReplay.record->frames()==1&&normalRecord==nullptr&&normalReplay==nullptr,"actual routechoiceknownfalse recorded withoutnormalqualification");}
 else check(advanced==0&&world->frame()==0&&std::string(th128_world_error()).find("auxiliary ownership unknown")!=std::string::npos,"unknown routechoice owner remains rejected");}
 std::cout<<"{\"passed\":true,\"checks\":"<<checks<<",\"actualWorldExportsStartCalls\":"<<starts<<",\"wholeWorldExportsCpp\":true,\"Factories\":0}\n";return 0;}catch(const std::exception&e){std::cerr<<"FIRST_FAILURE "<<e.what()<<" checks="<<checks<<" starts="<<starts<<"\n";return 1;}}
