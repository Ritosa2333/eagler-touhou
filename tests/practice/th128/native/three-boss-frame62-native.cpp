#include "player-hosts.hpp"
int main(int argc,char**argv){try{check(argc==3,"owned original resources");const std::string home=argv[1];unsigned ticks=0;
 for(const unsigned section:{18u,19u,21u,23u,25u,26u}){startBossPractice(home,section,30000);
 const auto msg=read(home+"/st_a1.msg"),text=read(home+"/text.anm"),player=read(home+"/pl00.anm"),boss=read(home+"/boss03.anm");
 check(th128_world_enable_messages(msg.data(),unsigned(msg.size()),text.data(),unsigned(text.size()),player.data(),unsigned(player.size()),boss.data(),unsigned(boss.size()))==1,th128_world_error());
 check(th128_world_thprac_tools_set(1,worldGeneration)==1,th128_world_error());
 for(unsigned step=0;step<240;++step){++ticks;check(th128_world_input(0,0,0)==1,th128_world_error());check(th128_world_tick()==1,"section="+std::to_string(section)+" step="+std::to_string(step)+" native="+th128_world_error());
 const std::string draws=th128_world_bullet_draws();check(presentationError.empty(),"section="+std::to_string(section)+" draw="+presentationError);check(draws.size()>2,"actualWorlddrawrecords");}
 check(world->frame()==240,"actualclock pastuserframe62");check(!normalRecord&&debugRunTainted,"practicequalifications remain isolated");}
 std::cout<<"{\"passed\":true,\"checks\":"<<checks<<",\"actualWorldStarts\":"<<starts<<",\"actualTicks\":"<<ticks<<",\"wholeWorldExports\":true,\"browser\":0,\"Factories\":0}\n";return 0;
 }catch(const std::exception&e){std::cerr<<"FIRST_FAILURE "<<e.what()<<" checks="<<checks<<" starts="<<starts<<"\n";return 1;}}
