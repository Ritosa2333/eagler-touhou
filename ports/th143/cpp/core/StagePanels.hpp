// Native front.anm panels: 00448290 / 004486c0 / 00449990 / 00449c60 / 0044aae0.
#pragma once
#include "BattleData.hpp"
struct UIState {int kind=0,frame=0,selected=0,confirm=0,score=0,graze=0,uses=0,itemTime=0,invulnerable=0,dialogue=-1,line=0;};
static UIState ui;
// 00430de0, called by Main00432fd0 before enemy damage callbacks:
// displayed score accelerates toward the real score and retains its increment.
static int hudScore=0,hudScoreStep=0,hudHighScore=0;
static void hudScoreTick(){if(ui.score!=hudScore){int increment=int(std::clamp(uint32_t(ui.score-hudScore)>>5,1u,0x8d55eu));hudScoreStep=std::max(hudScoreStep,increment);hudScoreStep=std::min(hudScoreStep,ui.score-hudScore);hudScore+=hudScoreStep;if(ui.score<=hudScore)hudScoreStep=0;}hudHighScore=std::max(hudHighScore,hudScore);}
static void hudScoreSync(){hudScore=ui.score;hudHighScore=std::max(hudHighScore,hudScore);}
static int countdownRoots[2]{-1,-1},countdownSeconds=-1;
static int attempts=0,clears=0,highScore=0,clearMask=0,runItemUses=0,uiResult=-1;
static int previewSerial=0,previewDay=0,previewScene=0,previewCaptureSerial=0,previewCaptureCount=0,previewRunSerial=0;
static bool clearAwarded=false;static int resultEarned=0,resultPrevious=0;
static void recordClear(){if(clearAwarded||replay::playback())return;clearAwarded=true;if(previewCaptureCount){++previewSerial;previewDay=state.page;previewScene=state.scene;}++clears;highScore=std::max(highScore,ui.score);resultPrevious=clearMask;resultEarned=1<<state.primary;if(runItemUses==0){resultEarned=512;for(int id=0;id<(progress::itemTier()+1)*3;id++)resultEarned|=1<<item_data::idToCell[id];}clearMask|=resultEarned;progress::onClear(state.page,state.scene,attempts,clears,highScore,clearMask);}
static int uiRoot=-1,uiDim=-1,uiFreeze=0,uiPrevious=0,uiPreviousSelected=0,uiAction=0,uiDelay=0,uiOldPrimary=0,uiOldSecondary=0,uiManual=-1,uiHint=-1,uiHintVM=-1;static bool uiEquipReady=false,uiReady=false;
static std::vector<int> uiOwnedRoots;
static float uiSavedTimeScale=1.f;
static void compactManual(const VMIndexMap&);
static void compactPanels(const VMIndexMap&map){
 compactManual(map);
 for(int&n:countdownRoots)n=remapIndex(n,map);
 for(int*id:{&uiRoot,&uiDim,&uiResult,&uiManual,&uiHintVM})*id=remapIndex(*id,map);
 for(int&id:uiOwnedRoots)id=remapIndex(id,map);
 itemRoot=remapIndex(itemRoot,map);itemStats=remapIndex(itemStats,map);itemHelp=remapIndex(itemHelp,map);for(int&id:pageRoots)id=remapIndex(id,map);
}
static void prepareNextScene();static void prepareNextAttempt();static void start(bool retry=false);static void exit(bool replayList=false);static void skillHudStop();static void skillHudBegin();
static bool uiDescendant(int n,int root){for(int p=n;p>=0;p=vms[p].parent)if(p==root)return true;return false;}
static void uiChildSignal(int script,int label){for(int k=0;k<used;k++)if(vms[k].alive&&vms[k].bank==8&&vms[k].script==script&&uiDescendant(k,uiRoot)){if(label==5)signalNow(k,label);else signal(k,label);}}
// 00448290 / 00449c60 / 0044a7a0 use flags=4; 109 uses 0041b990,
// and help script 9 uses 00432000. These are all native UI-chain wrappers.
static int uiSpawn(int bank,int script,bool viewport=true){int n=create(bank,script,0,0,2);if(n>=0)uiOwnedRoots.push_back(n);if(n>=0&&viewport){vms[n].offsetX=256;vms[n].offsetY=32;}return n;}
#include "ManualFlow.hpp"
static void uiSelect(){signal(uiRoot,7+ui.selected);}
static bool uiHasNextScene(){return state.page>=0&&state.page<10&&state.scene+1<menu_data::days[state.page];}
static void uiOpen(int kind){if(replay::playback()&&(kind==2||kind==3))kind=9;ui.kind=kind;uiReady=false;ui.frame=0;ui.selected=0;ui.confirm=0;uiAction=uiDelay=0;uiFreeze=used;uiOwnedRoots.clear();uiHint=uiHintVM=-1;uiDim=uiSpawn(5,58,false);uiRoot=kind==1?uiSpawn(8,replay::playback()?105:104,false):kind==9?uiSpawn(8,106,false):-1;if(uiRoot>=0)signal(uiRoot,3);
 // 00448290 / 00449990 / 0044a7a0 pause buffers, then immediately play14.
 if(kind!=9){soundPause();soundRequest(14);soundFlush();}
 // 00448290 / 00449990: initial dim/pause VMs spawn before saving DT.
 uiSavedTimeScale=gameTimeScale;gameTimeScale=1.f;
 if(!replay::playback())highScore=std::max(highScore,ui.score);uiResult=-1;
 if(kind==3){recordClear();uiResult=uiSpawn(8,progress::itemTier()==0?231:progress::itemTier()==1?232:230,false);
  // 0044a7a0: this clear blinks, previous clears stay colored, others are gray.
  // A clear without using an item qualifies for all ten marks, including center.
  for(int k=uiResult;k<used;k++){int script=vms[k].script,id=script>=250&&script<=259?script-250:script>=244&&script<=249?script-244:script>=241&&script<=243?script-241:-1;if(id>=0){int bit=1<<(id==9?9:item_data::idToCell[id]);signal(k,resultEarned&bit?49:resultPrevious&bit?47:48);}}
 }
 // 00449990 creates the two hidden text targets plus front229. Its
 // original script delays 20 ticks, fades for 20, and owns the hint alpha.
 if(kind==2){progress::onDeath();uiSpawn(8,227,false);uiSpawn(8,228,false);uiHintVM=uiSpawn(8,229,false);if(uiHintVM>=0)vms[uiHintVM].visible=false;}

}
static void uiClose(){gameTimeScale=uiSavedTimeScale;for(int root:uiOwnedRoots)if(root>=0)for(int k=0;k<used;k++)if(uiDescendant(k,root))kill(k);uiOwnedRoots.clear();ui.kind=0;uiRoot=uiDim=uiManual=-1;uiAction=uiDelay=0;}
static bool uiDisabled(int row){if(replay::playback())return row==2||row==3||row==4||(ui.kind==9&&row==0);return (row==2&&(!replay::writable()||!replay_menu::storageReady))||(ui.kind==3&&row==1&&!uiHasNextScene());}
static void uiManualBegin(){uiPrevious=ui.kind;uiPreviousSelected=ui.selected;ui.kind=5;ui.selected=0;ui.frame=0;if(uiRoot>=0)vms[uiRoot].visible=false;manualBegin();manualTick(0);}

// 004486c0 case 11 / 00449c60 case 10 reuse ItemMgr: its old HUD
// exits via queued label 1, then mode 2 uses EXE offsets (240,400).
static void uiEquipmentBegin(){uiPrevious=ui.kind;ui.kind=6;ui.frame=0;uiOldPrimary=state.primary;uiOldSecondary=state.secondary;if(uiRoot>=0)vms[uiRoot].visible=false;skillHudStop();state.selected=1;itemsBegin(2);if(itemRoot>=0)uiOwnedRoots.push_back(itemRoot);}
static void uiEquipmentTick(u32 pressed){int oldStats=itemStats,oldHelp=itemHelp;itemsTick((pressed&63)|((pressed&256)?8:0));if(itemStats>=0&&itemStats!=oldStats)uiOwnedRoots.push_back(itemStats);if(itemHelp>=0&&itemHelp!=oldHelp)uiOwnedRoots.push_back(itemHelp);}
static void uiReplaySaveBegin(){uiPrevious=ui.kind;uiPreviousSelected=2;ui.kind=7;ui.frame=0;if(uiRoot>=0)vms[uiRoot].visible=false;if(uiPrevious==3)signal(uiResult,3);replay_menu::beginSave();}
static void uiReplaySaveTick(u32 pressed){if(replay_menu::saveTick(pressed)){if(uiPrevious==1){ui.kind=1;uiDelay=38;uiAction=2;signal(uiRoot,1);}else{ui.kind=uiPrevious;ui.selected=2;ui.frame=0;if(uiRoot>=0)vms[uiRoot].visible=true;if(ui.kind==3)signal(uiResult,8);uiSelect();}return;}ui.kind=replay_menu::nameMode?8:7;}
static void uiQueueSubmenu(bool equipment){uiDelay=20;uiAction=equipment?6:5;ui.frame=0;}

static bool uiTick(u32 pressed){if(!ui.kind)return false;++ui.frame;
 if(ui.kind==7||ui.kind==8){uiReplaySaveTick(pressed);return true;}
 // Pause10 observes completion from the preceding Help11 tick. A newly
 // created help manager also receives its first callback later this frame.
 if(ui.kind==5){if(manual.done){ui.kind=uiPrevious;ui.selected=uiPreviousSelected;ui.frame=0;uiManual=-1;if(ui.kind==3)signal(uiResult,8);if(uiRoot>=0)vms[uiRoot].visible=true;return true;}manualTick(pressed);ui.selected=manual.selected;return true;}
 if(ui.kind==6){if(itemPhase==0){skillHudBegin();if(state.primary!=uiOldPrimary||state.secondary!=uiOldSecondary){start(true);return true;}soundRequest(10);ui.kind=uiPrevious;ui.frame=0;if(uiRoot>=0)vms[uiRoot].visible=true;}return true;}
 if(uiDelay>0){if(--uiDelay==0){int action=uiAction;if(action==5){uiManualBegin();return true;}if(action==6){uiEquipmentBegin();return true;}if(action==7){uiReplaySaveBegin();return true;}uiClose();if(action==0)soundResume();if(action==9){replay::clear();exit(true);}else if(action==10)start(true);else if(action==1)start(true);else if(action==2)exit();else if(action==3)exit();else if(action==4){int day=state.page,next=state.scene+1;lastGameDay=day;lastGameScene=next;prepareNextAttempt();state.page=day;state.scene=next;state.selected=next+1;state.request=1;++state.requestSerial;}}return true;}
 // 004486c0: confirmation appears at 20, selection at 30. Pending
 // interrupts are last-write-wins, so these must not be sent together.
 if(ui.confirm){
  if(ui.confirm==2){
   if(ui.selected==1&&ui.frame>=20){ui.confirm=0;ui.selected=uiAction;uiSelect();ui.frame=0;}
   else if(ui.selected==0&&uiAction==2){if(ui.frame>=20){ui.confirm=0;uiReplaySaveBegin();}}
   else if(ui.selected==0){if(ui.frame==26)signal(uiRoot,1);if(ui.frame>=38){int action=uiAction;uiClose();if(action==5)start(true);else exit();}}
   return true;
  }
  if(ui.frame==20)signal(uiRoot,14);if(ui.frame<30)return true;if(ui.frame==30)signal(uiRoot,15+ui.selected);
  if(pressed&(1|2|16|32)){soundRequest(10);ui.selected=1-ui.selected;signal(uiRoot,15+ui.selected);}
  if(pressed&256){soundRequest(9);signal(uiRoot,1);signal(uiDim,1);ui.confirm=0;uiDelay=12;uiAction=0;return true;}
  if(pressed&8){soundRequest(9);if(ui.selected==0){ui.selected=1;signal(uiRoot,16);}else{uiChildSignal(128,6);ui.confirm=2;ui.frame=0;}return true;}
  if(pressed&4){soundRequest(ui.selected==0?7:9);uiChildSignal(ui.selected==0?127:128,6);ui.confirm=2;ui.frame=0;}return true;
 }
 if(!uiReady&&ui.frame==10){uiReady=true;
  // Failure00449c60 / Clear0044aae0 case0 flush the score at tick10.
  if(ui.kind==2||ui.kind==3)hudScoreSync();
  if(ui.kind==2){int level=testUnlocks?2:0,total=0;for(size_t k=0;k<std::size(battle_data::hints);k++)if(battle_data::hintMinProgress[k]<=level)total+=battle_data::hints[k][0];int value=int(::random32()%std::max(total,1));for(size_t k=0;k<std::size(battle_data::hints);k++)if(battle_data::hintMinProgress[k]<=level){if(value<battle_data::hints[k][0]){uiHint=int(k);break;}value-=battle_data::hints[k][0];}}

  if(uiRoot<0){uiRoot=uiSpawn(8,ui.kind==2?107:109,false);signal(uiRoot,3);}
  // The native record-only row is disabled during playback and if no writable
  // browser storage exists; otherwise the genuine recorded input stream is saved.
  if(uiDisabled(2)){if(ui.kind==1||ui.kind==9)uiChildSignal(117,5);else if(ui.kind==2)uiChildSignal(133,5);else uiChildSignal(138,5);}if(ui.kind==3&&!uiHasNextScene())uiChildSignal(137,5);
  if(replay::playback()){uiChildSignal(118,5);uiChildSignal(119,5);if(ui.kind==9){uiChildSignal(115,5);ui.selected=1;}}
  uiSelect();return true;
 }
 if(!uiReady)return true;
 if((pressed&256)&&ui.kind==9)return true;
 if(pressed&256){if(ui.kind==1){signal(uiRoot,1);signal(uiDim,1);uiDelay=12;uiAction=0;}else{soundRequest(9);ui.selected=ui.kind==2?1:0;uiSelect();}return true;}
 int count=ui.kind==2?5:6,old=ui.selected;if(pressed&1){do{ui.selected=(ui.selected+count-1)%count;}while(uiDisabled(ui.selected));}if(pressed&2){do{ui.selected=(ui.selected+1)%count;}while(uiDisabled(ui.selected));}if(ui.selected!=old){soundRequest(10);uiSelect();}
 // Native ordinary Pause case3 ignores X; only Esc resumes.
 if(pressed&8){if(ui.kind!=1){soundRequest(9);ui.selected=ui.kind==2?1:0;uiSelect();}return true;}
 if(!(pressed&4))return true;int row=ui.selected;soundRequest(7);
 if(replay::playback()&&(ui.kind==1||ui.kind==9)){if(row==0){signal(uiRoot,1);signal(uiDim,1);uiDelay=12;uiAction=0;}else if(row==1||row==5){uiChildSignal(row==1?116:120,6);uiDelay=12;uiAction=row==1?9:10;}return true;}
 if(ui.kind==1){if(row==0){signal(uiRoot,1);signal(uiDim,1);uiDelay=12;uiAction=0;}else if(row==1){uiChildSignal(116,6);ui.confirm=1;uiAction=row;ui.selected=1;ui.frame=0;}else if(row==2){uiChildSignal(117,6);ui.confirm=1;uiAction=2;ui.selected=1;ui.frame=0;}else if(row==3)uiQueueSubmenu(true);else if(row==4){uiChildSignal(119,6);uiQueueSubmenu(false);}else if(row==5){uiChildSignal(120,6);ui.confirm=1;uiAction=row;ui.selected=1;ui.frame=0;}}
 else if(ui.kind==2){if(row==0){uiChildSignal(131,6);uiDelay=12;uiAction=1;}else if(row==1){uiChildSignal(132,6);uiDelay=38;uiAction=2;}else if(row==2){uiChildSignal(133,6);uiReplaySaveBegin();}else if(row==3){uiChildSignal(134,6);uiQueueSubmenu(true);}else if(row==4){uiChildSignal(135,6);uiQueueSubmenu(false);}}
 else if(ui.kind==3){if(row==0){uiChildSignal(136,6);uiDelay=38;uiAction=3;}else if(row==1&&uiHasNextScene()){uiChildSignal(137,6);uiDelay=12;uiAction=4;}else if(row==2){uiChildSignal(138,6);uiReplaySaveBegin();}else if(row==3){uiChildSignal(139,6);uiDelay=12;uiAction=1;}else if(row==4){uiChildSignal(140,6);uiQueueSubmenu(true);}else if(row==5){uiChildSignal(141,6);signal(uiResult,3);uiQueueSubmenu(false);}}
 return true;
}
static void uiTexture(int key,float x,float y,float width=512,float height=32,int layer=34,float alpha=1){commands.push_back({float(key),0,0,1024,64,x,y,width,height,0,alpha,1,1,1,0,float(layer)});}
// EXE 0040bbb0: numeric HUD font is ascii type 4, 16px cells, 12px advance.
static int uiNumberGlyph(int ch){switch(ch){case '/':return 249;case '.':return 250;case 's':return 251;case '-':return 252;case ',':return 253;case '%':return 254;case 'M':return 255;case ':':return 256;default:return ch+0xbf;}}
static void uiNumberText(const char*str,float x,float y,bool right=false,float alpha=1){int n=std::strlen(str);if(right)for(int k=0;k<n;k++)x-=str[k]==','?4:12;for(int k=0;k<n;k++){int id=uiNumberGlyph((unsigned char)str[k]);for(auto&s:banks[3].sprites)if(s.id==id){commands.push_back({float(3000+s.entry),s.x,s.y,s.w,s.h,x,y+(str[k]==','?3:0),s.w,s.h,0,alpha,1,1,1,0,25});break;}x+=str[k]==','?4:12;}}
static void uiFormatted(uint32_t n,char*b){nativeNumber(n,b);}
static void uiReplaySaveDraw(){if(ui.kind!=7&&ui.kind!=8)return;
 // Pause draw71 queues coordinate-mode0 text; ASCII draws it at78.
 CommandPriorityScope priority(78.f);char line[160];constexpr float gray=128.f/255.f;if(ui.kind==7){for(int n=0;n<25;n++){std::snprintf(line,sizeof(line),"No.%.2d ------------ --/--/-- --:--  ---",n+1);const auto&e=replay_menu::entries[n];bool selected=n==replay_menu::saveSlot;ascii(e.present?e.saveRow:line,144,64+n*15,selected?1:gray,selected?1:gray,selected?0:gray,0);}return;}
 float start=64+replay_menu::saveSlot*15,y=replay_menu::saveFrame<10?start+(224-start)*replay_menu::saveFrame/10.f:224;ascii(replay_menu::name,198,y,1,1,1,0);ascii("_",198+std::min(replay_menu::nameLength,11)*9,y,1,1,0,0);
 for(int n=0;n<91;n++){char glyph[2]{char(n<88?replay_menu::characters[n]:n==88?0x81:n==89?0x7f:0x80),0};bool selected=n==replay_menu::nameSelected;ascii(glyph,208+n%13*18,320+n/13*16,selected?1:gray,selected?1:gray,selected?0:gray,0);}
 // 00449890 draws this complete row after 00447ed0's name/grid. The
 // twelve name cells stay blank here because that callback owns them.
 const auto&date=replay_menu::selectedDate;
 std::snprintf(line,sizeof(line),"No.%.2d              %.2d/%.2d/%.2d %.2d:%.2d %2d-%d",replay_menu::saveSlot+1,(date.tm_year+1900)%100,date.tm_mon+1,date.tm_mday,date.tm_hour,date.tm_min,int(replay::read32(replay::metadata.data()+0x88))+1,int(replay::read32(replay::metadata.data()+0x8c))+1);
 ascii(line,144,y,1,1,1,0);
}
static void uiHud(){uiReplaySaveDraw();if(ui.kind==6)itemValues();char b[32];uiFormatted(nativeScoreDisplay(hudHighScore),b);uiNumberText(b,160,16);uiFormatted(nativeScoreDisplay(hudScore),b);uiNumberText(b,508,16,true);
 if(startTimer>=0&&status.phase!=3){std::snprintf(b,sizeof(b),".%02d",status.time/60>99?99:status.time%60*100/60);size_t begin=commands.size();uiNumberText(b,324,22);for(size_t i=begin;i<commands.size();i++){auto&c=commands[i];c.x=324+(c.x-324)*.6f;c.w*=.6f;c.h*=.6f;
 // 0042e6c0 copies the first countdown VM+534 color, including alpha,
 // into the ASCII draw state before painting the decimal point and digits.
 if(countdownRoots[0]>=0){const auto&v=vms[countdownRoots[0]];c.r=v.r/255.f;c.g=v.g/255.f;c.b=v.b/255.f;c.alpha=v.alpha/255.f;}}}
 if(ui.kind){float fade=uiDim>=0?1.f:0.f;for(int k=0;k<used;k++)if(vms[k].bank==5&&vms[k].script==60&&uiDescendant(k,uiDim)){fade=vms[k].alpha/128.f;break;}commands.push_back({-800,0,0,0,0,128,16,384,448,0,fade,1,1,1,0,24});}
 if((ui.kind==2||((ui.kind==5||ui.kind==6)&&uiPrevious==2))&&uiHint>=0&&uiHintVM>=0&&vms[uiHintVM].alive){auto&v=vms[uiHintVM];float x=(v.x+v.offsetX)*.5f-256,y=(v.y+v.offsetY)*.5f,alpha=v.alpha/255.f;if(alpha>0){uiTexture(battle_data::hints[uiHint][1],x,y,512,32,37,alpha);uiTexture(battle_data::hints[uiHint][2],x,y+19,512,32,37,alpha);}}
 if(ui.kind==3){uint32_t values[]{uint32_t(clears),uint32_t(attempts),nativeScoreDisplay(ui.score),uint32_t(ui.graze)};for(int k=0;k<4;k++){uiFormatted(values[k],b);size_t begin=commands.size();uiNumberText(b,400,72+24*k);for(size_t i=begin;i<commands.size();i++)commands[i].layer=29;}}
}
