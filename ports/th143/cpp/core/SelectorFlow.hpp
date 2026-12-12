// Original Game Start selector: 004624e0 states 0/1/2, 004640e0,
// 00463a00. Day children 135..144 are persistent; only the old/new child
// receives the flip interrupt (0045eac0), never the entire title root.
static int selectorTimer=0,selectorPreviousDay=0,selectorPreviewRevision=0;
// Menu object +e000 bit40 survives page changes (0045e880).
static bool selectorSlowEntry=false;
static bool selectorNoticeObserved=false,selectorNoticeStartAllowed=false;
static int selectorStatsScript(){static constexpr int script[]{112,113,111};return script[progress::itemTier()];}
// titlemsg.txt is decoded by the DAT worker; 0045f010 keeps max(strlen)*16-56.
struct SelectorDeclaration {float width=0;int lines=0;};
static SelectorDeclaration selectorDeclarations[10];
static int selectorText[2]{-1,-1},selectorBubble=-1;
static void selectorSetDeclaration(int day,float width,int lines){if(day>=0&&day<10&&std::isfinite(width)&&width>=0&&width<=4096&&lines>=1&&lines<=2)selectorDeclarations[day]={width,lines};}
static void selectorHideDeclaration(){
 // 0045ec10 uses synchronous label3, and kills the bubble and its children.
 for(int n:selectorText)signalNow(n,3);
 for(int k=0;k<used;k++)if(vms[k].alive&&itemDescendant(k,selectorBubble))vms[k].alive=false;
 selectorBubble=-1;
}
static void selectorShowDeclaration(){
 selectorHideDeclaration();const auto&d=selectorDeclarations[state.page];if(d.lines<1||progress::peekHint()>=0||noticeMenuBusy())return;
 // 00464360, callsite462f19: XMM1=1080, XMM2=320, XMM3=record+208.
 int variant=d.lines==1?1:9;selectorBubble=pageSpawn(1,266+variant);
 if(selectorBubble>=0){vms[selectorBubble].offsetX=1080;vms[selectorBubble].offsetY=320;
  for(int k=0;k<used;k++)if(vms[k].alive&&itemDescendant(k,selectorBubble)&&(vms[k].script==218+variant||vms[k].script==250+variant))vms[k].vars[0]=d.width;}
 for(int line=0;line<2;line++){int n=selectorText[line];if(n<0)continue;vms[n].textKey=93000+state.page*2+line;vms[n].hires=true;vms[n].offsetX=1080-d.width-64;vms[n].offsetY=320;if(line<d.lines)signalNow(n,2);}
}
static int selectorChild(int rootScript,int childScript){int root=pageRoot(rootScript);for(int k=0;k<used;k++)if(vms[k].alive&&vms[k].bank==1&&vms[k].script==childScript&&itemDescendant(k,root))return k;return -1;}
static void selectorChildSignal(int rootScript,int childScript,int label){signalNowSingle(selectorChild(rootScript,childScript),label);}
static void selectorRows(){
 const int count=menu_data::days[state.page];
 for(int k=0;k<10;k++)for(int pass=0;pass<2;pass++){
  int n=selectorChild(110,115+k+10*pass);if(n<0)continue;auto&v=vms[n];
  // Native VM+18 bit1, independent of ANM310's script-visible bit0.
  v.flag316=k<count;if(k>=count)continue;bool cleared=sceneRecords[state.page][k].clears>0;
  v.sprite=(cleared?114:92)+k+11*pass;if(state.page==0&&k==0)--v.sprite;
 }
}
static void selectorArrows(){for(int script=152;script<=155;script++)selectorChildSignal(109,script,4);
 if(state.page==0){selectorChildSignal(109,152,5);selectorChildSignal(109,154,5);}
 if(state.page>=unlockedDays-1){selectorChildSignal(109,153,5);selectorChildSignal(109,155,5);}
}
static void selectorFocus(){
 ++selectorPreviewRevision;
 int stats=pageRoot(selectorStatsScript());
 // 004640e0 broadcasts each label synchronously, in this exact order.
 signalNow(pageRoot(110),3);signalNow(stats,3);signalNow(pageRoot(109),3);
 signalNow(pageRoot(110),7+state.selected);signalNow(stats,7+state.selected);signalNow(pageRoot(109),7+state.selected);
 signalNow(pageRoot(147),7+state.selected);
 signalNow(pageRoot(114),(state.selected?27:7)+state.page);
 signalNow(bgRoot,state.selected?8:7);itemSceneFocus();
 // 004640e0 reads the ten per-item clear counters at record+18, sending
 // label47 (cleared) or48 to the original statistics graph children. Our
 // persistent mask stores item cells, while these native children use item ID.
 // Bit9 after the nine equipment cells is the no-item clear mark.
 if(state.selected){int mask=sceneRecords[state.page][state.selected-1].mask,root=selectorStatsScript();
  for(int id=0;id<10;id++){int label=mask&(1<<(id==9?9:item_data::idToCell[id]))?47:48;
   selectorChildSignal(root,176+id,label);if(id<6)selectorChildSignal(root,170+id,label);if(id<3)selectorChildSignal(root,167+id,label);
  }
 }
 // 004624e0 sends 57 only after a failed BST3 load. Hide while pending;
 // the browser publishes a cached result synchronously before this draw.
 selectorChildSignal(selectorStatsScript(),98,3);
 signalNow(pageRoot(159),state.selected?3:2);
 if(state.selected)selectorHideDeclaration();else selectorShowDeclaration();
}
static void selectorBegin(bool fromGame){state.substate=1;
 selectorNoticeObserved=selectorNoticeStartAllowed=false;
 selectorBubble=-1;selectorText[0]=pageSpawn(1,217);selectorText[1]=pageSpawn(1,217);signalNow(selectorText[1],7);
 // 004458a0 destroys the old TitleInf on gameplay entry. 0045f630 ->
 // 0045ed30 creates/zeros a fresh one on return, including day previous.
 if(fromGame)selectorPreviousDay=0;
 // State 0 falls through state 1 at 18/-12; 0045f6e0 advances at tail.
 if(fromGame)selectorSlowEntry=true;selectorTimer=selectorSlowEntry?-11:19;signalNow(bgRoot,state.selected?8:7);
}
static void selectorChangeDay(int oldDay){selectorPreviousDay=oldDay;state.substate=1;selectorTimer=1;
 selectorHideDeclaration();
 const int label=oldDay<state.page?47:48;
 selectorChildSignal(114,135+oldDay,label);signalNow(pageRoot(110),label);signalNow(pageRoot(109),label);
}
static bool selectorTick(){
 if(state.substate==1){
  if(selectorTimer==10){const int label=selectorPreviousDay<state.page?50:49;
   selectorChildSignal(114,135+state.page,label);signalNow(pageRoot(109),label);signalNow(pageRoot(110),label);selectorRows();
  }
  if(selectorTimer>19){
   signalNow(bgRoot,17+state.page);selectorFocus();
   // Reset every title before restoring just the current day. Without label3
   // previously visited titles remain opaque underneath the incoming one.
   signalNow(pageRoot(114),3);signalNow(pageRoot(114),27+state.page);
   signalNow(pageRoot(147),7+state.selected);selectorRows();selectorArrows();
   state.substate=2;selectorTimer=1;return true;
  }
  ++selectorTimer;return true;
 }
 // State 2 is not interactive until its native timer is greater than 3.
 if(state.substate==2&&selectorTimer<4){++selectorTimer;return true;}
 ++selectorTimer;return false;
}
// 004624e0 case2: the native priority6 menu checks the Notice owner before
// accepting any navigation. Its CTimer still advances while the panel is up.
static bool selectorNoticeCanStart(){return selectorNoticeStartAllowed&&state.screen==9&&state.substate==2&&selectorTimer>=4&&itemPhase==3&&!queuedFrames&&!testUnlocks;}
static bool selectorNoticeGate(){
 if(state.substate!=2||itemPhase!=3||testUnlocks)return false;
 if(noticeMenuBusy()){if(!selectorNoticeObserved)selectorHideDeclaration();selectorNoticeObserved=true;return true;}
 if(selectorNoticeObserved){
  // Original 00446ee0 destroys the completed owner on a separate menu tick.
  // A remaining LIFO entry starts on the following tick, not this one.
  selectorNoticeObserved=false;if(progress::peekHint()<0&&state.selected==0)selectorShowDeclaration();return true;
 }
 if(progress::peekHint()>=0){selectorHideDeclaration();selectorNoticeStartAllowed=true;return true;}
 return false;
}
