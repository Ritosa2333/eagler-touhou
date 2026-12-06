// All selection/refresh signals use 00484390; only exit uses queued 00484320.
// ItemEquip reconstruction: 00436c30, 00436f70, 00438350 and EXE navigation tables.
#include "ItemData.hpp"
static int itemRoot=-1,itemStats=-1,itemPhase=0,itemClock=0,itemMode=0,itemHelp=-1;
static int pageRoot(int script){for(int n:pageRoots)if(n>=0&&vms[n].alive&&vms[n].bank==1&&vms[n].script==script)return n;return -1;}
static bool itemDescendant(int n,int root){if(root<0)return false;for(int p=n;p>=0;p=vms[p].parent)if(p==root)return true;return false;}
static void itemChildSignal(int root,int script,int label){for(int k=0;k<used;k++)if(vms[k].alive&&vms[k].bank==6&&vms[k].script==script&&itemDescendant(k,root))signalNow(k,label);}
static void itemChildLayer(int root,int script,int layer){for(int k=0;k<used;k++)if(vms[k].alive&&vms[k].bank==6&&vms[k].script==script&&itemDescendant(k,root))vms[k].layer=layer;}
static void itemIds(){state.primaryId=item_data::cellToId[state.primary];state.secondaryId=item_data::cellToId[state.secondary];}
static void itemRefresh(){signalNow(itemRoot,3);signalNow(itemRoot,7+state.primary);signalNow(itemRoot,17+state.secondary);signalNow(itemStats,3);signalNow(itemStats,7+state.primary);signalNow(itemStats,17+state.secondary);itemIds();}
static void itemSceneFocus(){if(itemPhase<3||itemPhase>3)return;signalNow(itemRoot,state.selected?4:5);signalNow(itemStats,state.selected?4:5);}
// 00436c30 / 00436f70 use 00483f00(flags=4), including paused equipment.
static int itemSpawn(int script){int n=spawn(6,script,-1,false,2);if(n>=0)pageRoots.push_back(n);return n;}
static int itemLabelRoot(){return itemMode==2?itemHelp:pageRoot(147);}
static void itemSetOffset(int n){if(n>=0){vms[n].offsetX=itemMode==2?240.f:item_data::offsetX;vms[n].offsetY=itemMode==2?400.f:item_data::offsetY;}}
static void itemsBegin(int mode=0){itemMode=mode;int tier=progress::itemTier();itemRoot=itemSpawn(tier==2?0:tier+1);itemStats=itemHelp=-1;itemPhase=1;itemClock=0;state.itemSlot=0;itemIds();itemSetOffset(itemRoot);}
static void itemsStop(){signal(itemRoot,1);signal(itemStats,1);signal(itemHelp,1);itemPhase=0;itemRoot=itemStats=itemHelp=-1;if(itemMode==2)state.detail=0;}
static void itemSlotLayers(){itemChildLayer(itemRoot,11,state.itemSlot?25:29);itemChildLayer(itemRoot,12,state.itemSlot?29:25);}
static void itemShowSlots(){itemPhase=4;itemClock=0;state.detail=1;signalNow(itemRoot,4);signalNow(itemStats,4);signalNow(itemStats,3);signalNow(itemStats,(state.itemSlot?17+state.secondary:7+state.primary));signalNow(itemLabelRoot(),state.itemSlot?48:47);itemSlotLayers();}
static void itemsEnter(){if(itemPhase!=3)return;state.itemSlot=0;itemShowSlots();}
static void itemShowGrid(){int base=state.itemSlot?10:0,cell=state.itemSlot?state.secondary:state.primary;signalNow(itemRoot,3);signalNow(itemRoot,27+base);signalNow(itemRoot,28+base+cell);signalNow(itemRoot,7+state.primary);signalNow(itemRoot,17+state.secondary);itemChildSignal(itemRoot,9,28+base+cell);itemChildSignal(itemRoot,10,28+base+cell);signalNow(itemStats,3);signalNow(itemStats,7+state.primary+base);itemSlotLayers();}
static bool itemsTickBody(u32 pressed){
 if(itemPhase==0)return false;
 if(itemPhase==1){if(itemClock<1)return false;signalNow(itemRoot,3);signalNow(itemRoot,7+state.primary);signalNow(itemRoot,17+state.secondary);
  // 00436f70 hides the SUB decorations until the story enables that slot.
  if(!progress::secondaryEnabled())for(int child:{6,8,12})itemChildSignal(itemRoot,child,56);
  itemStats=itemSpawn(3);itemSetOffset(itemStats);if(itemMode==2){itemHelp=itemSpawn(13);itemSetOffset(itemHelp);signalNow(itemHelp,47);}signalNow(itemStats,3);signalNow(itemStats,7+state.primary);signalNow(itemStats,17+state.secondary);signalNow(itemRoot,5);signalNow(itemStats,5);itemPhase=2;itemClock=0;return false;}
 if(itemPhase==2){if(itemClock>=4){itemPhase=itemMode==2?4:3;itemClock=0;if(itemMode==2){state.detail=1;itemSlotLayers();}else itemSceneFocus();}return false;}
 if(itemPhase==6){itemsStop();return true;}
 if(itemPhase==3)return false;
 if(itemPhase==4){if(itemClock<4)return true;if(itemMode==2&&itemClock==4&&state.itemSlot==0){signalNow(itemRoot,4);signalNow(itemStats,4);}
  if(itemMode==2&&(pressed&8)){soundRequest(9);itemPhase=6;itemClock=0;return true;}
  if(itemMode==0&&(pressed&8||((pressed&16)&&state.itemSlot==0))){soundRequest(10);itemPhase=3;state.detail=0;state.itemSlot=0;itemClock=0;itemRefresh();itemSceneFocus();signalNow(itemLabelRoot(),7+state.selected);return true;}
  int old=state.itemSlot;if((pressed&(1|16))&&state.itemSlot==1)state.itemSlot=0;else if((pressed&(2|32))&&state.itemSlot==0&&progress::secondaryEnabled())state.itemSlot=1;
  if(old!=state.itemSlot){soundRequest(10);if(state.itemSlot==1){itemChildSignal(itemRoot,9,38+state.secondary);itemChildSignal(itemRoot,10,38+state.secondary);}else signalNow(itemRoot,7+state.primary);signalNow(itemStats,3);signalNow(itemStats,state.itemSlot?17+state.secondary:7+state.primary);signalNow(itemLabelRoot(),state.itemSlot?48:47);itemSlotLayers();}
  if(pressed&4){soundRequest(7);itemPhase=5;itemClock=0;state.detail=2;signalNow(itemLabelRoot(),49);signalNow(itemRoot,state.itemSlot?54:52);}return true;
 }
 if(itemPhase==5){if(itemClock<4)return true;if(itemClock==4)itemShowGrid();
  int&cell=state.itemSlot?state.secondary:state.primary;int old=cell,level=progress::itemTier();
  if(pressed&16)cell=item_data::left[level*9+cell];if(pressed&32)cell=item_data::right[level*9+cell];if(pressed&1)cell=item_data::up[level*9+cell];if(pressed&2)cell=item_data::down[level*9+cell];
  if(old!=cell){soundRequest(10);itemIds();itemShowGrid();}
  if(pressed&(4|8)){soundRequest(9);itemPhase=4;itemClock=0;state.detail=1;itemRefresh();if(state.itemSlot==0)signalNow(itemRoot,53);else{itemChildSignal(itemRoot,9,38+state.secondary);itemChildSignal(itemRoot,10,38+state.secondary);signalNow(itemRoot,55);}signalNow(itemRoot,4);signalNow(itemStats,4);signalNow(itemStats,3);signalNow(itemStats,state.itemSlot?17+state.secondary:7+state.primary);signalNow(itemLabelRoot(),50);itemSlotLayers();}
  return true;
 }
 return false;
}

// 00436f70 advances its CTimer after the state switch in every mode. In
// particular, a newly created selector can first run after the previous UI
// ANM pass: timer0 must wait while itemequip roots create their time1 children.
// Advancing before the switch sends item labels7/17 before scripts11/12 exist,
// leaving both selected item images at their initial alpha0 after stage exit.
static bool itemsTick(u32 pressed){bool result=itemsTickBody(pressed);++itemClock;return result;}
