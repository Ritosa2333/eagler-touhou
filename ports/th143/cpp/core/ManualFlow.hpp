// Native help manager: 004347b0 / 004345c0 / 00434880.
// Its callback is priority 11, after Pause10 and UI ANM9. The original
// help_XX.png resources are already resident from th143.dat in the browser.
#pragma once
struct ManualState {
 int lifecycle=0,view=0,selected=0,image=-1;
 int rows[5]{-1,-1,-1,-1,-1};
 bool done=false;
 GameClock clock;
};
static ManualState manual;
static void compactManual(const VMIndexMap& map){
 manual.image=remapIndex(manual.image,map);
 for(int& n:manual.rows)n=remapIndex(n,map);
}
static int manualSpawn(int script){
 int n=uiSpawn(4,script,false);
 // Pause sets HelpMgr +12c to 128. This is the native physical offset,
 // not the playfield's 256px origin or a scaled browser coordinate.
 if(n>=0)vms[n].offsetX=128;
 return n;
}
static void manualSelect(){
 for(int k=0;k<5;k++)signalNow(manual.rows[k],k==manual.selected?2:3);
}
static void manualRows(){
 for(int k=0;k<5;k++){
  manual.rows[k]=manualSpawn(k);
  signalNow(manual.rows[k],k==manual.selected?2:3);
 }
}
static void manualExitRows(){for(int n:manual.rows)signal(n,1);}
static void manualRequestPage(){
 manual.view=3;manual.clock.set();manualExitRows();
 // Native state2 waits for 00434570 to finish reading the PNG, then state3
 // binds it on the next help tick. All five archive images are preloaded.
}
static void manualBegin(){manual=ManualState{};manual.clock.set();}
static void manualTick(u32 pressed){
 if(manual.done)return;
 if(manual.lifecycle==0){manual.lifecycle=1;manual.clock.step(1);return;}
 if(manual.lifecycle==2){if(manual.clock.current>=30)manual.done=true;manual.clock.step(1);return;}
 if(manual.view==0){manualRows();manual.view=1;}
 if(manual.view==1){
  if(manual.clock.current>=20){
   int old=manual.selected;
   if(pressed&1)manual.selected=(manual.selected+4)%5;
   if(pressed&2)manual.selected=(manual.selected+1)%5;
   if(old!=manual.selected){soundRequest(10);manualSelect();}
   if(pressed&4){soundRequest(7);manualRequestPage();}
   else if(pressed&(8|256)){soundRequest(9);manualExitRows();manual.lifecycle=2;manual.view=0;manual.clock.set();}
  }
 }else if(manual.view==3){
  manual.image=manualSpawn(9);uiManual=manual.image;
  if(manual.image>=0){vms[manual.image].textKey=70001+manual.selected;vms[manual.image].hires=true;}
  manual.view=4;manual.clock.set();
 }else if(manual.view==4&&manual.clock.current>=20){
  if((pressed&2)&&manual.selected<4){soundRequest(7);++manual.selected;manual.view=5;manual.clock.set();signalNow(manual.image,7);}
  else if((pressed&1)&&manual.selected>0){soundRequest(7);--manual.selected;manual.view=5;manual.clock.set();signalNow(manual.image,8);}
  else if(pressed&(4|8|256)){soundRequest(9);signal(manual.image,1);manual.view=1;manual.clock.set();manualRows();}
 }else if(manual.view==5&&manual.clock.current>=20){manualRequestPage();}
 manual.clock.step(1);
}
