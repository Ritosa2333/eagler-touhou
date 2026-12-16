#include "practice/Thprac128Web.hpp"
#include "game/StageWorld.hpp"
#include "../ecl-fixture.hpp"
#include <fstream>
#include <iostream>
#include <concepts>
using namespace ecl_fixture;static unsigned checks=0,starts=0;
void check(bool v,const std::string& e){require(v,e);++checks;}
Bytes read(const std::string& p){std::ifstream f(p,std::ios::binary);require(f.good(),"missing owned source");return Bytes(std::istreambuf_iterator<char>(f),{});}
void load(th128::StageWorld& w,const std::string& p){std::ifstream f(p+"/files.txt");std::string n,e;while(std::getline(f,n)){const auto b=read(p+"/"+n);require(w.load(n,b.data(),b.size(),e),e);}}
template<class W>concept Sections=requires(W&w,std::string&e){THPrac::TH128::prepare(w,{1u,0,1,true,THPrac::TH128::ThpracInitial{},4u,0u,false},e);};
template<class W>void feature(const std::string&home){
 if constexpr(!Sections<W>)check(false,"actual complete TH128 section/Boss/phase StageWorld consumer is missing");
 else{
  std::string e;for(const auto variant:{"ja","zh"})for(unsigned id=1;id<=156;++id){W w;load(w,home+"/"+variant);
   unsigned stage=0;std::ifstream rows(home+"/section-stages.txt");unsigned k=0,s=0;while(rows>>k>>s)if(k==id)stage=s;
   check(THPrac::TH128::prepare(w,{stage,0,stage==16?4:1,true,THPrac::TH128::ThpracInitial{},id,0,false},e),std::string(variant)+" section"+std::to_string(id)+": "+e);
  }
  W boss;load(boss,home+"/ja");check(THPrac::TH128::prepare(boss,{1,0,1,true,THPrac::TH128::ThpracInitial{},4,0,false},e),e);
  ++starts;check(boss.start("st_a1_1.ecl",1,34772),boss.error());
  const auto profile=read(home+"/bullet-profile-8.bin");
  check(boss.configureBullets(profile.data(),profile.size(),{0,200,0},[](const th128::bullet::Birth&,std::string&){return false;},e),e);
  check(boss.setMessageHost([](int,std::string&){return true;},[](std::string&)->std::optional<bool>{return false;},[](const th128::bullet::Birth&,std::string&){return true;},e),e);
  check(boss.tick(),boss.error());check(boss.spawnCount()==1&&boss.entities().at(1).entry=="Boss","actual original Boss spawned by upstream non-dialogue entry");
 }
}
int main(int argc,char**argv){try{check(argc==2,"owned fixtures");
 {th128::StageWorld w;std::string e;const auto b=program({{"main",join({instruction(0,{},100),instruction(10)})}});check(w.load("control.ecl",b.data(),b.size(),e)&&w.start("control.ecl",1,34772)&&w.tick(),"actual ordinary World before feature RED");++starts;}
 feature<th128::StageWorld>(argv[1]);std::cout<<"{\"passed\":true,\"checks\":"<<checks<<",\"WorldStarts\":"<<starts<<"}\n";return 0;
}catch(const std::exception&e){std::cerr<<"FIRST_FAILURE "<<e.what()<<" checks="<<checks<<" starts="<<starts<<"\n";return 1;}}
