// 00446c00/00446f00, priority11 owner, original notice/congra ANM scripts.
// Images are preloaded from th143.dat before menu input is enabled.
#pragma once
namespace notice {
static int id=-1,state=0,phase=0,root=-1,panel=-1,congra=-1;static GameClock timer;
static bool busy(){return id>=0;}
static bool available(int value){return (value>=1&&value<=21)||(value>=25&&value<=27)||(value>=30&&value<=39);}
static void reset(){story::kill(root);story::kill(panel);story::kill(congra);id=root=panel=congra=-1;state=phase=0;timer.set();}
static void remap(const VMIndexMap&map){for(int*p:{&root,&panel,&congra})if(*p>=0)*p=map[*p];}
static bool start(int value){if(busy()||!available(value))return false;id=value;state=phase=0;timer.set();return true;}
static void tick(unsigned pressed,bool allowStart=true){
 if(!busy()&&allowStart){int next=progress::peekHint();if(next>=0&&start(next))progress::popHint();}
 if(!busy())return;
 if(state==0)state=1;
 else if(state==1)switch(phase){
  case 0:soundRequest(id==39?87:78);phase=2;timer.set();break;
  case 2:phase=id==39?6:3;break;
  case 3:root=spawn(19,0,-1,false,2);panel=spawn(19,4,-1,false,2);if(story::valid(panel))vms[panel].textKey=73000+id;phase=4;timer.set();break;
  case 4:if(timer.current>19&&(pressed&4)){signal(root,1);signal(panel,1);soundRequest(7);state=2;timer.set();}break;
  case 6:congra=spawn(29,0,-1,false,1);phase=7;timer.set();break;
  case 7:if(timer.current>239&&(pressed&4)){signal(congra,1);soundRequest(7);state=3;timer.set();}break;
 }
 else if(timer.current>=(state==3?240:30)){int completed=id;reset();progress::markHint(completed);if(completed==10)progress::enableSecondary();return;}
 timer.step(1.f);
}
}
