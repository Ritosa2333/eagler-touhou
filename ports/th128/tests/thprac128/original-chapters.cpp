#include "ecl/EclVm.hpp"
#include "../ecl-fixture.hpp"
#include <fstream>
#include <iostream>
#include <sstream>
#include <algorithm>
#include "thprac_th128.cpp"
using namespace th128::ecl;using namespace ecl_fixture;
static unsigned checks=0,chapters=0,branches=0,actualVmBranches=0,entryTrampolines=0;
void check(bool b,const std::string& name){require(b,name);++checks;}
Bytes readBytes(const std::string& file){std::ifstream s(file,std::ios::binary);require(s.good(),"actual ECL input missing");return Bytes(std::istreambuf_iterator<char>(s),{});}
bool same(const Instruction&a,const Instruction&b){return a.offset==b.offset&&a.time==b.time&&a.opcode==b.opcode&&a.size==b.size&&a.parameterMask==b.parameterMask&&a.rankMask==b.rankMask&&a.parameterCount==b.parameterCount&&a.stackOffset==b.stackOffset&&a.rawWords==b.rawWords;}
int main(int argc,char**argv){try{
 check(argc==2,"owned original fixture directory required");
 const std::string home=argv[1];std::ifstream plans(home+"/plans.tsv");check(plans.good(),"independent pinned upstream plans");
 unsigned stage,chapter,count;std::string name;unsigned a,b,t,u,a2,b2,t2,u2;
 while(plans>>stage>>chapter>>name>>count>>a>>b>>t>>u>>a2>>b2>>t2>>u2){
  const auto raw=readBytes(home+"/"+name);Program original,prepared;std::string error;
  check(original.load(raw.data(),raw.size(),error),error);const auto old=original;
  const std::vector<Program::PracticeBranch> expected=count==0?std::vector<Program::PracticeBranch>{}:count==1?std::vector<Program::PracticeBranch>{{a,b,int(t),int(u)}}:std::vector<Program::PracticeBranch>{{a,b,int(t),int(u)},{a2,b2,int(t2),int(u2)}};
  namespace purple = THPrac::TH128;
  check(stage >= 1 && stage <= 16 && purple::stageNames[stage-1]==name,"stage and source mapping");
  const auto& counts=purple::THGuiPrac::mChapterSetup[stage-1];
  check(chapter && chapter<=unsigned(counts[0]+counts[1]),"original stage chapter bounds");
  prepared=original;
  purple::CodeImage image;
  check(image.init(original),"decode chapter resource");
  std::span<uint8_t> files[]{image.bytes};
  THPrac::ECLHelper ecl;
  ecl.SetBaseAddr(files);
  std::vector<THPrac::VFile::WriteRange> writes;
  ecl.writes=&writes;
  purple::thPracParam.Reset();
  purple::thPracParam.mode=1;
  purple::thPracParam.stage=stage-1;
  purple::thPracParam.section=10000+stage*100+chapter;
  purple::THSectionPatch(ecl);
  check(ecl.valid&&image.publish(prepared,writes,error),error);
  check(prepared.resource().bytes==raw&&original.resource().bytes==raw,"original DAT resource bytes stay exact");
  check(prepared.subroutines().size()==original.subroutines().size(),"subroutine topology preserved");
  for(std::size_t s=0;s<original.subroutines().size();++s){
   const auto &before=original.subroutines()[s],&after=prepared.subroutines()[s];check(before.name==after.name&&before.fileOffset==after.fileOffset&&before.codeSize==after.codeSize&&before.instructions.size()==after.instructions.size(),"all original subroutine identities/bounds");
   for(std::size_t i=0;i<before.instructions.size();++i){const auto &oi=before.instructions[i],&pi=after.instructions[i];const auto absolute=before.fileOffset+16+oi.offset;
    const auto found=std::find_if(expected.begin(),expected.end(),[&](const auto& patch){return patch.sourceOffset==absolute;});
    if(found==expected.end())check(same(oi,pi),"every unpatched original instruction unchanged");
    else{check(pi.opcode==12&&pi.size==24&&pi.parameterMask==0&&pi.rankMask==255&&pi.parameterCount==2&&pi.stackOffset==0&&pi.time==found->eclTime&&pi.offset==oi.offset&&pi.rawWords==std::vector<std::uint32_t>{found->targetOffset-found->sourceOffset,unsigned(found->targetTime)},"exact real parsed jump instruction");++branches;}
    check(same(oi,old.subroutines()[s].instructions[i]),"prior snapshot remains original");
   }
  }
  if(!expected.empty()){
   const auto& first=expected.front();const Subroutine* sub=nullptr;
   for(const auto& s:prepared.subroutines())if(first.sourceOffset>=s.fileOffset+16&&first.sourceOffset<s.fileOffset+16+s.codeSize)sub=&s;
   check(sub!=nullptr,"original chapter first site belongs to a real subroutine");
   Program execution=prepared;Limits limit;limit.maxInstructionsPerTick=1;
   if(sub->fileOffset+16!=first.sourceOffset){
    // Component-only entry trampoline bypasses game initialization; not a whole game start proof.
    auto isolated=expected;isolated.push_back({sub->fileOffset+16,first.sourceOffset,0,first.eclTime});
    check(original.withPracticeBranches(raw,isolated,execution,error),error);
    limit.maxInstructionsPerTick=2;++entryTrampolines;
   }
   Vm vm(execution,limit);check(vm.start(sub->name),"actual original ECL Vm start");
   if(limit.maxInstructionsPerTick==1)for(int n=0;n<first.eclTime;n++)check(vm.runTick().status==VmStatus::Running,"original chapter jump waits actual eclTime");
   const auto tick=vm.runTick();const auto state=vm.threads();
   // Stop exactly after one real instruction; intentional budget fault prevents game/host side effects.
   check(tick.instructions==limit.maxInstructionsPerTick&&tick.status==VmStatus::Faulted&&vm.error().code==ErrorCode::InstructionBudget,"intentional one-instruction stop at real target");
   check(state.size()==1&&state[0].subroutine==sub->name&&state[0].offset==first.targetOffset-sub->fileOffset-16&&state[0].time==first.targetTime,"actual original Vm relative PC/time reaches upstream chapter destination");
   ++actualVmBranches;
  }
  ++chapters;
 }
 check(chapters==126&&branches==143&&actualVmBranches==110,"all126chapters/143ops/110actualfirstbranches covered");
 std::cout<<"{\"passed\":true,\"checks\":"<<checks<<",\"chapterChoices\":"<<chapters<<",\"upstreamBranchOps\":"<<branches<<",\"actualVmFirstBranches\":"<<actualVmBranches<<",\"intentionalBudgetStop\":true,\"Worlds\":0}\n";return 0;
 }catch(const std::exception&e){std::cerr<<"FIRST_FAILURE "<<e.what()<<" checks="<<checks<<"\n";return 1;}}
