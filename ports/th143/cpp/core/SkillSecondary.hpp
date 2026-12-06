// EXE 0044fde0 equipment initialization and the three secondary item objects.
// Passive effects use the same runSecondaryEnabled snapshot as Replay playback.
#pragma once
static int skillSecondaryMode=0,skillSecondaryUses=0,skillSecondaryRoot=-1;
static int skillSecondarySubmode=0,skillSecondarySide=0,skillSecondaryHudCount=-1,skillSecondaryHudUses=-1;
static GameClock skillSecondaryClock,skillSecondaryElapsedClock,skillSecondaryHoldClock;
static bool skillSecondaryEnabled(int id){return runSecondaryEnabled&&state.secondaryId==id;}
static bool skillSecondaryObject(){return runSecondaryEnabled&&(state.secondaryId==0||state.secondaryId==2||state.secondaryId==6);}
// Cloth's virtual +10 is 0044fc20 (always zero), unlike umbrella/jizo.
static bool skillSecondaryBusy(){return skillSecondaryMode&&(skillSecondaryEnabled(2)||skillSecondaryEnabled(6));}
static bool skillPlayerDying(){return status.phase==2&&deadStage==0;}
static bool skillDeathbomb(){return skillSecondaryEnabled(3)&&skillPlayerDying();}
static bool skillCanActivate(){return !skillSecondaryBusy()&&(playerControlActive()||skillDeathbomb());}
static void skillRecoverPlayer(){status.phase=1;skillSpawn(22,status.px,status.py);}
static int skillSecondaryCancelLasers(float,float,float);
// 004508e0: radius 48, cancellable bullets/enemies, non-type-1 lasers.
// This executes on activation, before a camera/orb consumes its use.
static void skillSecondaryOnPrimaryBegin(){
 if(skillSecondaryEnabled(5)){for(auto&b:bullets)if(b.alive&&!b.cancelInhibit){float dx=b.x-status.px,dy=b.y-status.py,r=48+b.w*.5f;if(dx*dx+dy*dy<=r*r)cancelBullet(b);}skillCancelEnemiesCircle(status.px,status.py,48);skillSecondaryCancelLasers(status.px,status.py,48);skillHudSignal(12,6);skillHudSignal(8,6);}
 if(skillDeathbomb()){skillRecoverPlayer();skillHudSignal(12,6);skillHudSignal(8,6);}
}
static void compactSkillSecondary(const VMIndexMap&map){skillSecondaryRoot=remapIndex(skillSecondaryRoot,map);skillSecondaryHudCount=remapIndex(skillSecondaryHudCount,map);}
static void skillSecondaryInit(){skillSecondaryMode=skillSecondarySubmode=skillSecondarySide=0;skillSecondaryRoot=skillSecondaryHudCount=-1;skillSecondaryHudUses=-1;skillSecondaryClock.set();skillSecondaryElapsedClock.set();skillSecondaryHoldClock.set();skillSecondaryUses=skillSecondaryEnabled(0)?2:skillSecondaryEnabled(2)?3:skillSecondaryEnabled(6)?1:0;}
static void skillSecondaryHudInit(){
 if(!runSecondaryEnabled){for(int script:{6,8,12})skillHudSignal(script,56);return;}
 if(skillSecondaryEnabled(1)||skillSecondaryEnabled(4)){skillHudSignal(12,58);skillHudSignal(8,58);}
 if(skillSecondaryObject()){skillSecondaryHudCount=create(6,18,0,0,2);skillSecondaryHudUses=skillSecondaryUses;signalNow(skillSecondaryHudCount,7+skillSecondaryUses);}
}
static void skillSecondaryHudTick(){if(skillSecondaryHudCount>=0&&skillSecondaryHudUses!=skillSecondaryUses){skillSecondaryHudUses=skillSecondaryUses;signalNow(skillSecondaryHudCount,7+skillSecondaryUses);}}
// Purple also patches secondary cloth/umbrella/jizo DEC sites.
static void skillSecondaryBegin(){++runItemUses;if(!thprac::infiniteItems())--skillSecondaryUses;skillSecondaryMode=1;skillSecondaryClock.set();skillSecondaryElapsedClock.set();skillHudSignal(12,6);skillHudSignal(8,6);skillHudSignal(12,59);}
static void skillSecondaryFinish(bool resetClock=false){skillSecondaryMode=0;if(resetClock)skillSecondaryClock.set();if(skillSecondaryUses>0)skillHudSignal(12,60);}
// 00457c70 / 00457d50: two fallback uses, max60/min45 including 15 exit ticks.
static void skillSecondaryClothTick(bool edge,bool held){
 // A running primary continues to own the player even after its last use.
 if(ui.uses!=0||skillMode!=0)return;
 int timer=skillSecondaryClock.current;
 if(skillSecondaryMode==0){if(edge&&skillSecondaryUses>0&&playerControlActive()){skillSecondaryBegin();skillPlayerFlags|=0x32;skillSecondaryRoot=skillSpawn(7,status.px,status.py);soundRequestAt(0x4c,status.px);shotClock=-1;}}
 else if(skillSecondaryMode==1){if((timer>=30&&!held)||timer>=45){skillSecondaryMode=2;skillSecondaryClock.set();signal(skillSecondaryRoot,1);soundRequestAt(0x4d,status.px);}}
 else if(timer>=15){skillPlayerFlags&=~0x32u;skillSecondaryFinish();}
 skillPosition(skillSecondaryRoot,status.px,status.py);
}
// 00459cf0 / 00459da0: three uses, no offscreen hold extension. With other
// primary items the manager ticks this object first (00450730).
static void skillSecondaryUmbrellaTick(bool held){
 if(skillSecondaryMode==0){
  if((state.primaryId==0||state.primaryId==1||state.primaryId==2||state.primaryId==4||state.primaryId==8)&&skillMode)return;
  if(!playerControlActive()||skillSecondaryUses<1||!held)return;
  int mode=0,side=0;if(status.px<=-180&&(input&16)){mode=1;}else if(status.px>=180&&(input&32)){mode=1;side=1;}else if(status.py>=428&&(input&2)){mode=2;}else if(status.py<=36&&(input&1)){mode=2;side=1;}
  if(!mode)return;skillSecondaryBegin();skillSecondaryMode=mode;skillSecondarySide=side;skillSecondarySubmode=0;skillPlayerFlags|=0x32;shotClock=-1;if(mode==1)soundRequest(0x52);else soundRequestAt(0x51,status.px);return;
 }
 int timer=skillSecondaryClock.current;skillOverrideMotion=true;skillMotionX=skillMotionY=0;
 if(skillSecondarySubmode==2){if(!held||skillSecondaryHoldClock.current<1){skillSecondaryClock.set();skillSecondarySubmode=1;}skillSecondaryHoldClock.step(-nativeTimerDelta());return;}
 if(skillSecondaryMode==1){skillMotionX=skillSecondarySide?2.f:-2.f;
  if(skillSecondarySubmode==0){if(timer>=14){skillSecondarySubmode=held?2:1;if(held)skillSecondaryHoldClock.set(0);skillTeleport(skillSecondarySide?-208.f:208.f,status.py);}}
  else if(timer>=14){skillMotionX=0;skillPlayerFlags&=~0x32u;skillSecondaryFinish();}
 }else{skillMotionY=skillSecondarySubmode==0?(skillSecondarySide?-3.f:3.f):(skillSecondarySide?-4.f:4.f);
  if(skillSecondarySubmode==0){if(timer>=(skillSecondarySide?16:12)){skillSecondarySubmode=held?2:1;if(held)skillSecondaryHoldClock.set(0);skillSecondaryClock.set();skillTeleport(status.px,skillSecondarySide?472.f:-24.f);}}
  else if(timer>=(skillSecondarySide?12:16)){skillMotionY=0;skillPlayerFlags&=~0x32u;skillSecondaryFinish();}
 }
}
// 0045c0e0 / 0045c140: one automatic rescue, 20 lock ticks, 40 protected ticks.
// Main jizo runs first; the secondary only sees state4 after the main is spent.
static void skillSecondaryJizoTick(){
 if(skillSecondaryMode==0&&skillSecondaryUses>0&&skillPlayerDying()){skillSecondaryBegin();skillPlayerFlags|=0x32;skillRecoverPlayer();shotClock=-1;}
 if(skillSecondaryMode==1){int timer=skillSecondaryClock.current;if(timer==20)skillPlayerFlags&=~0x12u;if(timer>=40){skillPlayerFlags&=~0x20u;skillSecondaryFinish(true);soundRequestAt(0x4d,status.px);}}
}
static void skillSecondaryTick(bool edge,bool held){if(!skillSecondaryObject())return;switch(state.secondaryId){case 0:skillSecondaryClothTick(edge,held);break;case 2:skillSecondaryUmbrellaTick(held);break;case 6:skillSecondaryJizoTick();break;}skillSecondaryClock.step();if(state.secondaryId==0)skillSecondaryElapsedClock.step();}
