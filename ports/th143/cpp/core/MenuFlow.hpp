// Menu branch reconstruction from 0045FB70, 004601D0, 00461570,
// 004650C0, 00466650, 00434880, 00465890, 004624E0.
#include "MenuData.hpp"
#include <cstdio>
#include "NativeScore.hpp"
static std::vector<int> pageRoots;
static int bgRoot=-1,logoRoot=-1,versionRoot=-1,queuedScreen=-1,queuedFrames=0,queuedSelection=0,rememberMain=0;
static int helpRoots[5]{-1,-1,-1,-1,-1},helpImage=-1,musicRows[9],musicText[8];
static int keyButtons[4]{0,1,2,5},savedButtons[4]{0,1,2,5};
static bool tutorialComplete=false;static int unlockedDays=1;
static bool testUnlocks=false;
static int lastGameDay=0,lastGameScene=0;
struct SceneRecord {int attempts=0,clears=0,score=0,mask=0;};
static SceneRecord sceneRecords[10][10];
static void setSceneRecord(int day,int scene,int attempts,int clears,int score,int mask){if(day<0||day>=10||scene<0||scene>=menu_data::days[day])return;auto&r=sceneRecords[day][scene];r.attempts=std::clamp(attempts,0,99999999);r.clears=std::clamp(clears,0,r.attempts);r.score=std::clamp(score,0,999999999);r.mask=mask&1023;}
#include "Progress.hpp"
static int commentCursor=8,commentTimer=0,commentTrack=0;static bool commentWarning=false;
static bool nicknameNoticeObserved=false,nicknameNoticeStartAllowed=false;
static int pageSpawn(int bank,int script){int n=spawn(bank,script);if(n>=0)pageRoots.push_back(n);return n;}
static void resetPage(){for(int n:pageRoots)signal(n,1);pageRoots.clear();mainRoot=cursorRoot=-1;helpImage=-1;}
static void signalPage(int label){for(int n:pageRoots)signal(n,label);}
static void itemSceneFocus();
static void selectorFocus();
// Notice owner is defined after StoryFlow; this wrapper avoids a menu/Front
// include cycle. Owner11 ticks in Boot, never inside the priority6 menu.
static bool noticeMenuBusy();
static void compactNotice(const VMIndexMap&);
static void animateSelection(bool mainNavigation=false){
 // 0045fb70 uses 27+row on entry, but 7+row when moving or jumping to Quit.
 // The latter also reaches child69's original twenty-tick background colors.
 if(state.screen==2||state.screen==3||state.screen==8){signalNow(mainRoot,3);signal(mainRoot,(state.screen==2&&mainNavigation?7:27)+state.selected);signal(cursorRoot,7+state.selected);}
 else if(state.screen==6&&state.detail==0){for(int k=0;k<5;k++)signalNow(helpRoots[k],k==state.selected?2:3);}
 else if(state.screen==9)selectorFocus();
}
static void queuePage(int screen,int frames,int selection=0){queuedScreen=screen;queuedFrames=frames;queuedSelection=selection;state.substate=4;}
static void titleBackground(){bgRoot=spawn(1,99);logoRoot=spawn(1,108);}
// 004624e0 case0 recreates background99 on gameplay return, with label3.
// Logo108 belongs to the title page and is never created by this path.
static void selectorBackground(){bgRoot=spawn(1,99);signalNow(bgRoot,3);logoRoot=-1;}
#include "ItemFlow.hpp"
#include "SelectorFlow.hpp"
static void setText(int vm,int key){if(vm>=0){vms[vm].textKey=key;vms[vm].hires=true;}}
static void musicComments(bool warning){commentCursor=0;commentTimer=0;commentWarning=warning;for(int n:musicText)signal(n,3);}
static void tickMusicComments(){if(commentCursor>=8)return;if(commentTimer++%2)return;int k=commentCursor++;setText(musicText[k],commentWarning?83000+k:menu_data::musicComment[commentTrack][k]);if(musicText[k]>=0){vms[musicText[k]].r=255;vms[musicText[k]].g=vms[musicText[k]].b=commentWarning?128:255;}signal(musicText[k],2);}
static void musicSelect(){for(int k=0;k<menu_data::musicCount;k++){
 if(musicRows[k]<0)continue;setText(musicRows[k],progress::musicHeard(k)?menu_data::musicTitle[k]:menu_data::musicLocked[k]);signal(musicRows[k],k==state.selected?2:3);
 }}
static void nicknameText(){bool unlocked=testUnlocks||progress::achievement(state.selected);for(int k=0;k<used;k++){auto&v=vms[k];if(!v.alive||v.bank!=1)continue;if(v.script>=213&&v.script<=216){int line=v.script-213;v.textKey=line==0?(unlocked?menu_data::trophyKeys[state.selected][0]:84990):menu_data::trophyKeys[state.selected][line+(unlocked?3:0)];v.hires=true;signal(k,2);}}}
static void nicknameNoticeDisplay(bool show){
 // 00465917: queued5 hides the four retained text VMs; 00465890's
 // owner-complete branch rebuilds title85/ASCII19 and restores textlabel4.
 if(show){pageSpawn(1,85);pageSpawn(3,19);}state.track=show?0:-1;++state.audioSerial;
 for(int n:pageRoots){if(n<0||!vms[n].alive)continue;auto&v=vms[n];
  if(v.bank==1&&v.script>=213&&v.script<=216)signal(n,show?4:5);
  else if(!show&&((v.bank==1&&v.script==85)||(v.bank==3&&v.script==19)))signal(n,1);
 }
}
static bool nicknameNoticeGate(){
 if(testUnlocks)return false;
 if(noticeMenuBusy()){nicknameNoticeObserved=true;return true;}
 if(nicknameNoticeObserved){nicknameNoticeObserved=false;nicknameNoticeDisplay(true);return true;}
 if(progress::peekHint()==39){nicknameNoticeDisplay(false);nicknameNoticeObserved=nicknameNoticeStartAllowed=true;return true;}
 return false;
}
static bool menuNoticeCanStart(){return selectorNoticeCanStart()||(nicknameNoticeStartAllowed&&state.screen==7&&state.substate==2&&!queuedFrames&&!testUnlocks);}
static void enterPage(int screen,int selected,bool selectorFromGame=false){
 if(state.screen==9){itemsStop();selectorHideDeclaration();}resetPage();state.screen=screen;state.screenFrame=0;state.selected=selected;state.detail=0;state.page=0;state.substate=1;state.message=0;
 nicknameNoticeObserved=nicknameNoticeStartAllowed=false;

 switch(screen){
 case 2:
  signalNow(bgRoot,2);if(logoRoot<0||!vms[logoRoot].alive)logoRoot=spawn(1,108);signalNow(logoRoot,2);
  mainRoot=pageSpawn(1,0);cursorRoot=pageSpawn(1,78);if(versionRoot<0||!vms[versionRoot].alive)versionRoot=spawn(2,0);break;
 case 3:mainRoot=pageSpawn(1,1);cursorRoot=pageSpawn(1,79);break;
 case 8:mainRoot=pageSpawn(1,2);cursorRoot=pageSpawn(1,80);for(int k=0;k<4;k++)savedButtons[k]=keyButtons[k];break;
 case 4:pageSpawn(1,84);pageSpawn(3,19);state.selected=replay_menu::remembered%25;state.page=replay_menu::remembered/25;replay_menu::playDelay=0;break;
 case 5:
  pageSpawn(1,86);pageSpawn(3,19);state.track=commentTrack=0;
  for(int k=0;k<menu_data::musicCount;k++){musicRows[k]=pageSpawn(1,186+k);setText(musicRows[k],progress::musicHeard(k)?menu_data::musicTitle[k]:menu_data::musicLocked[k]);}
  for(int k=0;k<8;k++){musicText[k]=pageSpawn(5,19+k);setText(musicText[k],menu_data::musicComment[0][k]);vms[musicText[k]].alpha=0;}musicComments(false);
  break;
 case 6:pageSpawn(1,87);pageSpawn(3,19);for(int k=0;k<5;k++){helpRoots[k]=pageSpawn(4,k);signalNow(helpRoots[k],k==state.selected?2:3);}break;
 case 7:pageSpawn(1,85);pageSpawn(3,19);for(int k=213;k<=216;k++)pageSpawn(1,k);nicknameText();break;
 case 9:
  progress::enterSelector();unlockedDays=progress::unlockedDays();
  // 004624e0 case0 rolls back equipment temporarily lent for an unfinished
  // acquisition story. 004e4728 is the selected slot, not the secondary ID.
  if(!testUnlocks){int tier=progress::itemTier();if((tier==0&&state.primaryId==4)||(tier<2&&state.primaryId==6))state.primary=state.primaryId=0;
   if(!progress::storyDone(5)&&progress::secondaryEnabled()){progress::data[progress::Secondary]=0;++progress::revision;state.itemSlot=0;}}
  state.page=std::clamp(lastGameDay,0,unlockedDays-1);state.selected=std::clamp(lastGameScene+1,0,menu_data::days[state.page]);state.scene=state.selected-1;
  pageSpawn(1,147);pageSpawn(1,110);pageSpawn(1,109);pageSpawn(1,114);pageSpawn(1,selectorStatsScript());pageSpawn(1,159);pageSpawn(3,19);itemsBegin();selectorBegin(selectorFromGame);break;
 case 10:clearVMs();state.substate=0;return;
 }
 if(screen!=9)animateSelection();
}
static void chooseMain(u32 pressed){
 int old=state.selected;if(pressed&1)state.selected=(state.selected+6)%7;if(pressed&2)state.selected=(state.selected+1)%7;if(old!=state.selected){soundRequest(10);animateSelection(true);}
 if((pressed&8)&&state.selected!=6){state.selected=6;soundRequest(9);animateSelection(true);return;}
 if(!(pressed&(4|8)))return;soundRequest(state.selected==6?9:7);rememberMain=state.selected;signal(mainRoot,6);signal(cursorRoot,6);
 static const int targets[7]{9,4,5,3,6,7,10};int target=targets[state.selected];
 if(target==9&&!tutorialComplete){state.substate=5;state.screenFrame=0;state.page=state.scene=0; // 0045FB70 case5 has the same 2/38 loading boundary.
  signal(mainRoot,3);animateSelection();return;}
 if(target!=3&&target!=10){signal(logoRoot,1);signalNow(bgRoot,3);}
 queuePage(target,20);
}
static void menuFlow(u32 pressed){
 selectorNoticeStartAllowed=nicknameNoticeStartAllowed=false;
 ++state.screenFrame;
 if(((state.screen==9&&state.substate==4)||(state.screen==2&&state.substate==5))&&!queuedFrames){
  // 004624e0 case4: effect0/label7 + ASCII17 at2, Supervisor request7 at38.
  // While the browser reads DAT resources, only the retained ANM keeps ticking.
  if(state.screenFrame==2)screen_transition::beginClose();
  if(state.screenFrame==38){state.request=1;++state.requestSerial;state.message=state.screen==2?20:21;}
  return;
 }
 if(state.screen==4&&replay_menu::playDelay){
  // 004650c0 case3: CTimer2 begins the original transition. CTimer>31
  // releases the stage request; browser resource readiness then gates start.
  if(state.screenFrame==2)screen_transition::beginClose();
  if(state.screenFrame>=32&&replay_menu::playDelay==1){const auto&e=replay_menu::entries[replay_menu::chosen];state.page=int(replay::read32(e.meta.data()+0x88));state.scene=int(replay::read32(e.meta.data()+0x8c));state.request=2;++state.requestSerial;replay_menu::playDelay=2;}return;
 }
 if(queuedFrames){if(--queuedFrames==0){if(state.screen==5&&queuedScreen==2){state.track=0;++state.audioSerial;}enterPage(queuedScreen,queuedSelection);
  // Menu owner6 creates Item owner7 before this frame's UI ANM9 update.
  // Its first timer0 callback must also run now; stage exits create their
  // selector after ANM9 and therefore first run the item owner next frame.
  if(state.screen==9)itemsTick(0);
 }return;}
 if(state.screen==9&&itemsTick(pressed))return;
 if(state.screen==9&&selectorTick())return;
 if(state.screen==9&&selectorNoticeGate())return;
 if(state.screen==5&&state.screenFrame>=10)tickMusicComments();
 int gate=0;
 switch(state.screen){case 2:gate=11;break;case 3:case 8:case 4:gate=7;break;case 5:gate=10;break;case 6:case 7:gate=20;break;}
 if(state.screenFrame<gate)return;
 if(state.substate==1){state.substate=2;animateSelection();if(state.screen==5)musicSelect();}
 if(state.screen==2){chooseMain(pressed);return;}
 if(state.screen==3){int old=state.selected;if(pressed&1)state.selected=(state.selected+4)%5;if(pressed&2)state.selected=(state.selected+1)%5;if(old!=state.selected){soundRequest(10);animateSelection();}
  if(pressed&16){if(state.selected==0)state.bgm=std::max(0,state.bgm-5);if(state.selected==1)state.se=std::max(0,state.se-5);}
  if(pressed&32){if(state.selected==0)state.bgm=std::min(100,state.bgm+5);if(state.selected==1)state.se=std::min(100,state.se+5);}
  if((pressed&4)&&state.selected==3){soundRequest(7);state.bgm=100;state.se=80;}
  if((pressed&4)&&state.selected==2){soundRequest(7);signal(mainRoot,6);signal(cursorRoot,6);queuePage(8,10);}
  if((pressed&8)&&state.selected!=4){soundRequest(9);state.selected=4;animateSelection();return;}if((pressed&8)||((pressed&4)&&state.selected==4)){soundRequest(9);signal(mainRoot,6);signal(cursorRoot,6);queuePage(2,10,3);}return;
 }
 if(state.screen==8){int old=state.selected;if(pressed&1)state.selected=(state.selected+5)%6;if(pressed&2)state.selected=(state.selected+1)%6;if(old!=state.selected){soundRequest(10);animateSelection();}
  if((pressed&4)&&state.selected==4){soundRequest(7);for(int i=0;i<4;i++)keyButtons[i]=savedButtons[i];}
  if((pressed&8)&&state.selected==5){soundRequest(9);for(int i=0;i<4;i++)keyButtons[i]=savedButtons[i];queuePage(3,10,2);signalPage(6);}
  else if((pressed&4)&&state.selected==5){soundRequest(9);queuePage(3,10,2);signalPage(6);}return;
 }
 if(state.screen==4){int old=state.selected,oldPage=state.page;if(pressed&1)state.selected=(state.selected+24)%25;if(pressed&2)state.selected=(state.selected+1)%25;if(pressed&16)state.page=(state.page+2)%3;if(pressed&32)state.page=(state.page+1)%3;if(old!=state.selected)soundRequest(10);if(oldPage!=state.page)soundRequest(10);
  if(pressed&8){soundRequest(9);signalPage(1);queuePage(2,6,1);}else if((pressed&4)&&replay_menu::entries[state.page*25+state.selected].present){replay_menu::remembered=replay_menu::chosen=state.page*25+state.selected;replay_menu::playDelay=1;state.substate=3;state.screenFrame=0;soundRequest(7);soundRequest(50);}return;
 }
 if(state.screen==5){int old=state.selected;if(pressed&1)state.selected=(state.selected+menu_data::musicCount-1)%menu_data::musicCount;if(pressed&2)state.selected=(state.selected+1)%menu_data::musicCount;
  if(old!=state.selected){soundRequest(10);musicSelect();if(commentCursor>=8)state.detail=0;}
  if(pressed&4){commentTrack=state.selected;if(!progress::musicHeard(state.selected)&&state.detail==0){state.detail=1;state.track=-1;++state.audioSerial;musicComments(true);}
   // 0046719c marks only the title track: Music Room preview never unlocks.
   else{state.track=state.selected;++state.audioSerial;state.detail=0;musicSelect();musicComments(false);}}
  if(pressed&8){soundRequest(9);signalPage(1);queuePage(2,10,2);}return;
 }
 if(state.screen==6){
  if(state.detail==0){int old=state.selected;if(pressed&1)state.selected=(state.selected+4)%5;if(pressed&2)state.selected=(state.selected+1)%5;if(old!=state.selected){soundRequest(10);animateSelection();}
   if(pressed&8){soundRequest(9);signalPage(1);queuePage(2,30,4);}else if(pressed&4){soundRequest(7);for(int n:helpRoots)signal(n,1);helpImage=pageSpawn(4,9);setText(helpImage,70001+state.selected);state.detail=1;state.screenFrame=0;}}
  else{if((pressed&2)&&state.selected<4){soundRequest(7);signalNow(helpImage,7);state.selected++;state.detail=2;state.screenFrame=0;}
   else if((pressed&1)&&state.selected>0){soundRequest(7);signalNow(helpImage,8);state.selected--;state.detail=2;state.screenFrame=0;}
   else if(pressed&(4|8)){soundRequest(9);signal(helpImage,1);helpImage=-1;state.detail=0;state.screenFrame=0;for(int k=0;k<5;k++){helpRoots[k]=pageSpawn(4,k);signalNow(helpRoots[k],k==state.selected?2:3);}}
   if(state.detail==2&&state.screenFrame>=20){helpImage=pageSpawn(4,9);setText(helpImage,70001+state.selected);state.detail=1;state.screenFrame=0;}}
  return;
 }
 if(state.screen==7){if(nicknameNoticeGate())return;int old=state.selected;auto available=[](int n){return n<60||testUnlocks||progress::achievement(n);};
  // 00465890 wraps70 entries vertically and skips just the locked final-row
  // cell; horizontal movement wraps within its row, skipping locked entries.
  for(int bit:{1,2})if(pressed&bit){int delta=bit==1?-10:10;state.selected=(state.selected+delta+70)%70;if(!available(state.selected))state.selected=(state.selected+delta+70)%70;}
  for(int bit:{16,32})if(pressed&bit){int row=state.selected/10,col=state.selected%10;for(int n=0;n<10;n++){col=(col+(bit==16?9:1))%10;if(available(row*10+col)){state.selected=row*10+col;break;}}}
  if(old!=state.selected){soundRequest(10);nicknameText();}
  // 00465c34 deliberately ignores the seen flag when replaying all-clear.
  if((pressed&4)&&state.selected==0&&progress::distinctClears()>=75)progress::enqueueHint(39,true);
  if(pressed&8){soundRequest(9);signalPage(1);queuePage(2,20,5);}return;
 }
 if(state.screen==9){int old=state.selected,day=state.page;if(pressed&1)state.selected=(state.selected+menu_data::days[day])%(menu_data::days[day]+1);if(pressed&2)state.selected=(state.selected+1)%(menu_data::days[day]+1);
  if(state.selected==0)selectorPreviousDay=state.page; // 00463108, before either direction.
  if((pressed&16)&&state.selected==0)state.page=std::max(0,state.page-1);if((pressed&32)&&state.selected==0)state.page=std::min(unlockedDays-1,state.page+1);
  if(day!=state.page){soundRequest(10);lastGameDay=state.page;selectorChangeDay(day);return;}
  if(old!=state.selected){soundRequest(10);if(state.selected>0){lastGameScene=state.selected-1;state.scene=lastGameScene;}lastGameDay=state.page;animateSelection();}
  if(pressed&8){soundRequest(9);if(state.selected>0){state.selected=0;animateSelection();}else{lastGameDay=state.page;lastGameScene=-1;signalPage(1);queuePage(2,6,0);}}
  if((pressed&32)&&state.selected>0){soundRequest(10);itemsEnter();return;}
  if((pressed&4)&&state.selected>0){soundRequest(7);state.scene=state.selected-1;state.substate=4;state.screenFrame=0;}return;
 }
}
static const Sprite* spriteFor(int bank,int id){for(auto&s:banks[bank].sprites)if(s.id==id)return &s;return nullptr;}
// 00465690 sets AsciiMgr+191c4 (shadow), not +191c8 (font). Replay
// therefore retains font0: byte-32, original 14x14 cells, advance9.
// 0040b0d0 initializes both alignment fields to1 (left/top); 00449780
// and 00449890 use the same alignment for Replay save/name entry.
static void ascii(const char*value,float x,float y,float r,float g,float b,int font=1,float opacity=1){float start=x;for(const unsigned char*p=(const unsigned char*)value;*p;p++){
 if(*p=='\n'){x=start;y+=font==4?16:font==0?14:9;continue;}if(*p!=' '){int id=font==4?int(*p)+0xbf:font==0?int(*p)-32:int(*p)+0x42;if(font==4){switch(*p){case '/':id=249;break;case '.':id=250;break;case 's':id=251;break;case '-':id=252;break;case ',':id=253;break;case '%':id=254;break;case 'M':id=255;break;case ':':id=256;break;}}auto*s=spriteFor(3,id);if(s){float top=y-(font==1?4.5f:0),shadow=float(std::clamp(int(opacity*255.f),0,255)>>1)/255.f;commands.push_back({3000,s->x,s->y,s->w,s->h,x+2,top+2,s->w,s->h,0,shadow,0,0,0,0,31});commands.push_back({3000,s->x,s->y,s->w,s->h,x,top,s->w,s->h,0,opacity,r,g,b,0,31});}}x+=font==4?12:font==0?9:6;}}
// 00464740 / 00437e40 use ANM child positions, not an HTML text layout.
static int descendantScript(int root,int bank,int script){for(int k=0;k<used;k++)if(vms[k].alive&&vms[k].bank==bank&&vms[k].script==script&&itemDescendant(k,root))return k;return -1;}
static void valueAt(int vm,const char*text,float dx,float r=1,float g=1,float b=1){if(vm<0||!vms[vm].visible||vms[vm].alpha<=0)return;auto&v=vms[vm];float factor=(v.hires||v.resolution==2)?.5f:1.f,x=(v.x+v.offsetX)*factor,y=(v.y+v.offsetY)*factor;for(int p=v.parent;p>=0;p=vms[p].parent){auto&q=vms[p];if(!q.alive)return;float f=(q.hires||q.resolution==2)?.5f:1.f;x=x*q.sx+(q.x+q.offsetX)*f;y=y*q.sy+(q.y+q.offsetY)*f;}ascii(text,x+dx,y,r,g,b,4,std::clamp(v.alpha/255.f,0.f,1.f));}
static void itemValues(){char text[40];
 if(itemPhase<3||itemPhase>5||((itemPhase==4||itemPhase==5)&&state.itemSlot==1))return;int id=state.primaryId;
 // 00437e40 checks the level child's VM+18 bit1 before drawing any value.
 // Label5 disables that bit without changing alpha or the stored position.
 int levelVm=descendantScript(itemStats,6,item_data::statScripts[id][0]);if(levelVm<0||!vms[levelVm].flag316)return;
 auto info=progress::itemInfo(id,progress::secondaryEnabled()&&state.secondaryId==8);int parameter=info.parameter;
 std::snprintf(text,sizeof(text),"%d",info.level);valueAt(levelVm,text,160,1,208.f/255,224.f/255);std::snprintf(text,sizeof(text),"%d",info.cleared);valueAt(descendantScript(itemStats,6,item_data::statScripts[id][1]),text,160,1,208.f/255,224.f/255);std::snprintf(text,sizeof(text),"%d",info.count);valueAt(descendantScript(itemStats,6,item_data::statScripts[id][2]),text,160,1,(info.countBoost?224.f:208.f)/255,(info.countBoost?128.f:224.f)/255);
 int parameterScript=-1;switch(id){case 0:parameterScript=46;break;case 1:parameterScript=52;break;case 2:parameterScript=59;break;case 3:parameterScript=66;break;case 5:parameterScript=84;break;case 6:parameterScript=93;break;case 7:parameterScript=100;break;}
 if(parameterScript>=0){if(id==1)std::snprintf(text,sizeof(text),"%d%%",parameter);else if(id==5)std::snprintf(text,sizeof(text),"%.0f%%",parameter*100.f/256);else std::snprintf(text,sizeof(text),"%.2fs",parameter/60.f);valueAt(descendantScript(itemStats,6,parameterScript),text,160,1,(info.parameterBoost?224.f:208.f)/255,(info.parameterBoost?128.f:224.f)/255);}
}
static void gameValues(){if(state.screen!=9||state.substate!=2)return;char text[40];
 if(state.selected==0){int root=pageRoot(159),seconds=progress::data[progress::PlayCentis]/100,awards=0;for(int id=0;id<70;id++)awards+=testUnlocks||progress::achievement(id);
  // 00464961 / 00464a15 / 00464ab7: play centiseconds, distinct scene
  // clears, and all70 achievement flags (14 unrolled groups of5).
  std::snprintf(text,sizeof(text),"%d:%.2d:%.2d",seconds/3600,seconds/60%60,seconds%60);valueAt(descendantScript(root,1,160),text,136);
  std::snprintf(text,sizeof(text),"%d",progress::distinctClears());valueAt(descendantScript(root,1,161),text,136);std::snprintf(text,sizeof(text),"%d",awards);valueAt(descendantScript(root,1,162),text,136);}
 else{int root=pageRoot(selectorStatsScript());const auto&r=sceneRecords[state.page][state.selected-1];uint32_t values[]{uint32_t(r.clears),uint32_t(r.attempts),nativeScoreDisplay(r.score)}; // 00464740: record +40, +6c, +70*10.
  for(int k=0;k<3;k++){nativeNumber(values[k],text);valueAt(descendantScript(root,1,156+k),text,96);}}
 itemValues();
}
static void menuOverlay(){
 gameValues();
 char buf[180];
 if(state.screen==4&&state.substate==2){for(int n=0;n<25;n++){if(state.page==0)std::snprintf(buf,sizeof(buf),"No.%.2d ------------ --/--/-- --:--  ---  ---%%",n+1);else std::snprintf(buf,sizeof(buf),"User  ------------ --/--/-- --:--  ---  ---%%");bool sel=n==state.selected;const auto&e=replay_menu::entries[state.page*25+n];ascii(e.present?e.row:buf,114,80+n*15,sel?1:128.f/255,sel?1:128.f/255,sel?0:128.f/255,0);}}
 if(state.screen==7&&state.substate==2&&!noticeMenuBusy()&&!nicknameNoticeObserved){for(int n=0;n<70;n++){bool unlocked=testUnlocks||progress::achievement(n);if(n>=60&&!unlocked)continue;bool sel=n==state.selected;if(unlocked)std::snprintf(buf,sizeof(buf),"%2d",n+1);else std::strcpy(buf,"--");ascii(buf,130+(n%10)*38,76+(n/10)*34,sel?1:112.f/255,sel?1:112.f/255,sel?1:112.f/255,4);}}
}

// Preserve handles while reclaiming finished effects. No resetting live menu animation clocks.
static void compactVMs(){if(used<5000)return;VMIndexMap map(used,-1);int count=0;
 for(int k=0;k<used;k++){auto&v=vms[k];if(!v.alive)continue;int p=v.parent;while(p>=0){if(!vms[p].alive){v.alive=false;break;}p=vms[p].parent;}if(v.alive)map[k]=count++;}
 auto remap=[&](int&value){value=value>=0&&value<used?map[value]:-1;};
 screen_transition::remap(map);compactNotice(map);remapVMChains(map);for(int k=0;k<used;k++)if(map[k]>=0){VM copy=vms[k];remap(copy.parent);vms[map[k]]=copy;}
 remap(bgRoot);remap(logoRoot);remap(versionRoot);remap(mainRoot);remap(cursorRoot);remap(helpImage);remap(itemRoot);remap(itemStats);remap(itemHelp);remap(selectorBubble);for(int&n:selectorText)remap(n);for(int&n:helpRoots)remap(n);for(int&n:musicRows)remap(n);for(int&n:musicText)remap(n);for(int&n:pageRoots)remap(n);used=count;
}
