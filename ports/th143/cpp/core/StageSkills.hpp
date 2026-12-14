// EXE SkillItem01Inf..SkillItem09Inf and 00436f70 equipment HUD.
#pragma once
static int skillMode=0,skillTimer=0,skillElapsed=0;
static GameClock skillClock,skillElapsedClock,skillManagerClock;
static void skillSetTimer(float value=0){skillClock.set(value);skillTimer=skillClock.current;}
static void skillSetElapsed(float value=0){skillElapsedClock.set(value);skillElapsed=skillElapsedClock.current;}
static bool skillHeld=false,skillHudReady=false,skillHudActive=false;
static int skillHudAge=0,skillHudUses=-1;
static void skillHudSignal(int script,int label){for(int k=0;k<used;k++)if(vms[k].alive&&vms[k].bank==6&&vms[k].script==script&&uiDescendant(k,skillHud))signalNowSingle(k,label);}
#include "SkillPrimary.hpp"
#include "SkillDisplay.hpp"
// 00436ee0 queues the old ItemMgr HUD exit; callbacks keep animating it.
static void skillHudStop(){for(int n:{skillHud,skillStats,skillCount,skillSecondaryHudCount})signal(n,1);skillHud=skillStats=skillCount=skillSecondaryHudCount=-1;skillHudActive=false;skillHudReady=false;}
static void skillHudBegin(){skillHudActive=true;skillHudReady=false;skillHudAge=0;skillHudUses=-1;skillHud=create(6,0,1020,624,2);}
static void skillInit(){skillMode=runItemUses=0;skillSetTimer();skillSetElapsed();skillHeld=skillHudReady=false;skillManagerClock.set(0);skillHudAge=0;skillHudUses=-1;skillVM=skillStats=skillCount=-1;
 // Camera requires native fractional time and captured framebuffer support.
 ui.uses=state.primaryId==1&&!cameraEnabled?0:runPrimaryCount;ui.itemTime=ui.invulnerable=0;skillPrimaryInit();skillSecondaryInit();
 // 00436f70 creates equipment HUD through 00483f00(flags=4): UI chain.
 skillHudBegin();
}
// Equipment manager callback 00438330 is priority 7, before UI ANM 9.
// Native 00436f70 uses synchronous interrupts; 00436700 ticks one child only.
static void skillHudInit(){if(skillHudReady||skillHudAge++<1)return;skillHudReady=true;signalNow(skillHud,3);signalNow(skillHud,7+state.primary);signalNow(skillHud,17+state.secondary);
 skillStats=create(6,3,1020,624,2);signalNow(skillStats,3);signalNow(skillStats,7+state.primary);signalNow(skillStats,17+state.secondary);signalNow(skillHud,5);signalNow(skillStats,5);
 skillCount=create(6,17,0,0,2);skillHudUses=ui.uses;signalNow(skillCount,7+skillHudUses);
 skillSecondaryHudInit();
 for(int k=0;k<used;k++)if(vms[k].bank==6&&uiDescendant(k,skillHud)&&(vms[k].script==11||vms[k].script==12))vms[k].layer=25;
}
static void skillHudTick(u32 pressed=0){if(ui.kind==6){uiEquipmentTick(pressed);return;}if(!skillHudActive)return;skillHudInit();if(skillHudReady){if(skillHudUses!=ui.uses){skillHudUses=ui.uses;signalNow(skillCount,7+skillHudUses);}skillSecondaryHudTick();}}
// 00450700: the manager waits twenty scaled ticks before ticking items.
// Its clock advances after the item callback, and stops when DT is zero.
static bool skillTick(){if(gameTimeScale<=0)return skillMode!=0||skillSecondaryMode!=0;
 bool held=(input&128)!=0,edge=held&&!skillHeld;skillHeld=held;
 if(skillManagerClock.current>=20){skillOverrideMotion=false;
  if(skillSecondaryEnabled(2)&&state.primaryId!=2){skillSecondaryTick(edge,held);skillPrimaryTick(edge,held);}else{skillPrimaryTick(edge,held);skillSecondaryTick(edge,held);}
  ui.invulnerable=(skillPlayerFlags&0x20)!=0;
  if(player>=0)vms[player].visible=!(state.primaryId==0&&skillMode)&&!(skillSecondaryEnabled(0)&&skillSecondaryMode);
  if(edge&&!skillMode&&!skillSecondaryBusy()&&ui.uses==0&&skillSecondaryUses==0)soundRequest(0x10);
 }skillManagerClock.step();return skillMode!=0||skillSecondaryMode!=0;
}
