// Main item state machines, transcribed from EXE 00457680..0045cb10.
// SE callsites: 0045792f/9d1 (cloth), 0045948c/5962a/597cf/59979 (umbrella),
// 0045a961/ac18 (lantern), 0045b123/318/528/52f (orb), 0045b9fa/baf4/bbf0
// (bomb), 0045bf50 (jizo), 0045c81b/c8e5/c8ff (doll), 0045ceb4/cf06/cf85/cf9a (mallet).
// Every item timer here uses DAT_004e40b0 (scaled game time). Camera's
// shutter counter is a separate real-tick counter in SkillCamera.hpp.
#pragma once
static int skillCancelLasersCircle(float,float,float,bool,int itemMode=0);
static int skillCancelLasersRect(float,float,float,float,float,bool,int itemMode=0);
static int skillCancelEnemiesCircle(float,float,float,int=0);
static int skillCancelEnemiesRect(float,float,float,float,float,int=0);
static void skillCreateDamageCircle(float,float,float,float,int,int,int);
static int skillRoots[5]{-1,-1,-1,-1,-1};
static int skillSubmode=0,skillSide=0;static float skillCooldown=0,skillHoldTimer=0;
static float skillX=0,skillY=0,skillOffsetX=0,skillOffsetY=0,skillRadius=0,skillAngle=0;
static bool skillOverrideMotion=false;static float skillMotionX=0,skillMotionY=0;
static u32 skillPlayerFlags=0;
static void compactSkillPhotos(const VMIndexMap&map);
static void compactSkillSecondary(const VMIndexMap&map);
static void skillSecondaryOnPrimaryBegin();
static void compactSkills(const VMIndexMap&map){for(int&n:skillRoots)n=remapIndex(n,map);compactSkillPhotos(map);compactSkillSecondary(map);}
static void skillPosition(int n,float x,float y){if(n>=0&&vms[n].alive){vms[n].offsetX=320+x;vms[n].offsetY=16+y;}}
static void skillKillTree(int root){if(root<0)return;for(int n=root;n<used;n++)if(uiDescendant(n,root))kill(n);}
static int skillSpawn(int script,float x,float y){return create(13,script,320+x,16+y);}
// Purple TH143 patches the 18 item DEC sites (00457860..0045ce94).
static void skillConsume(){if(!thprac::infiniteItems())--ui.uses;}
static void skillBegin(bool consume=true){skillSecondaryOnPrimaryBegin();++runItemUses;if(consume)skillConsume();skillMode=1;skillSetTimer();skillSetElapsed();skillHudSignal(11,6);skillHudSignal(7,6);skillHudSignal(11,59);}
static void skillFinish(bool resetClock=false){skillMode=0;if(resetClock)skillSetTimer();if(ui.uses>0)skillHudSignal(11,60);}
static float skillAimX(){return (skillPlayerFlags&0x100)?skillX:status.px;}
static float skillAimY(){return (skillPlayerFlags&0x100)?skillY:status.py;}
static bool skillMoveLocked(){return (skillPlayerFlags&0x10)!=0;}
static bool skillFireLocked(){return (skillPlayerFlags&2)!=0;}
static bool skillMovePlayer(){if(!skillOverrideMotion)return false;status.px=float(int(status.px*128)+int(skillMotionX*128))/128;status.py=float(int(status.py*128)+int(skillMotionY*128))/128;return true;}
static void skillTeleport(float x,float y){status.px=float(int(x*128))/128;status.py=float(int(y*128))/128;}
// 00417540: bullets respect +0x24 even though the accompanying 00439490
// laser call passes false (forced). Circle expands by half the bullet width.
static void skillCancelCircle(float x,float y,float radius){for(auto&b:bullets)if(b.alive&&!b.cancelInhibit){float dx=b.x-x,dy=b.y-y,r=radius+b.w*.5f;if(dx*dx+dy*dy<=r*r)cancelBullet(b);}skillCancelEnemiesCircle(x,y,radius);skillCancelLasersCircle(x,y,radius,false);}
#include "SkillSecondary.hpp"
// 0045bd70 runs at ItemMgr priority 22 after collision entered state 4.
// It must not suppress the initial death effect or resurrect inside collision.
static bool skillOnHit(){return false;}
#include "SkillCamera.hpp"
static void skillPrimaryInit(){for(int&n:skillRoots)n=-1;skillSubmode=skillSide=skillHoldTimer=0;skillCooldown=state.primaryId==2?60:0;skillPlayerFlags=0;skillOverrideMotion=false;skillMotionX=skillMotionY=0;skillX=skillY=skillOffsetX=skillOffsetY=skillRadius=skillAngle=0;
 skillCameraInit();if(state.primaryId==4)skillRoots[0]=skillSpawn(13,0,0);if(state.primaryId==8)skillSetTimer(120);
}
static void skillClothTick(bool edge,bool held){
 if(skillMode==0){if(edge&&ui.uses>0&&skillCanActivate()){skillBegin();skillPlayerFlags|=0x32;skillVM=skillSpawn(7,status.px,status.py);soundRequestAt(0x4c,status.px);shotClock=-1;}}
 // 0045766b loads the upgraded maximum into item+24. 00457948 tests
 // timer >= (item+28 - 15) on release, or >= (item+24 - 15) while held.
 else if(skillMode==1){if((skillTimer>=30&&!held)||skillTimer>=runPrimaryParameter-15){skillMode=2;skillSetTimer();signal(skillVM,1);soundRequestAt(0x4d,status.px);}}
 else if(skillMode==2&&skillTimer>=15){skillPlayerFlags&=~0x32u;skillFinish();}
 if(skillMode)skillPosition(skillVM,status.px,status.py);
}
// 00459250: X must be held with the outward direction at the stage edge.
// The horizontal no-hold path intentionally retains its timer at teleport;
// only the vertical path and release from the hidden wait reset that timer.
static void skillUmbrellaTick(bool held){
 if(skillMode==0){if(skillCooldown>0){skillCooldown-=nativeTimerDelta();return;}if(!held||ui.uses<1||!skillCanActivate())return;
  int mode=0,side=0;if(status.px<=-180&&(input&16)){mode=1;side=0;}else if(status.px>=180&&(input&32)){mode=1;side=1;}else if(status.py>=428&&(input&2)){mode=2;side=0;}else if(status.py<=36&&(input&1)){mode=2;side=1;}
  if(!mode)return;skillBegin();skillMode=mode;skillSide=side;skillSubmode=0;if(mode==1)soundRequest(0x52);else soundRequestAt(0x51,status.px);skillPlayerFlags|=0x32;shotClock=-1;return;
 }
 skillOverrideMotion=true;skillMotionX=skillMotionY=0;
 if(skillSubmode==2){if(!held||skillHoldTimer<1){skillSetTimer();skillSubmode=1;}skillHoldTimer-=nativeTimerDelta();return;}
 if(skillMode==1){skillMotionX=skillSide?2.f:-2.f;if(skillSubmode==0){if(skillTimer>=14){skillSubmode=held?2:1;if(held)skillHoldTimer=runPrimaryParameter;skillTeleport(skillSide?-208.f:208.f,status.py);}}else if(skillTimer>=14){skillMotionX=0;skillPlayerFlags&=~0x32u;skillFinish();}}
 else{skillMotionY=skillSubmode==0?(skillSide?-4.f:3.f):(skillSide?-3.f:4.f);if(skillSubmode==0){if(skillTimer>=(skillSide?16:12)){skillSubmode=held?2:1;if(held)skillHoldTimer=runPrimaryParameter;skillSetTimer();skillTeleport(status.px,skillSide?472.f:-24.f);}}else if(skillTimer>=(skillSide?12:16)){skillMotionY=0;skillPlayerFlags&=~0x32u;skillFinish();}}
}
static void skillLanternTick(bool edge){int duration=runPrimaryParameter;
 if(skillMode==0&&edge&&ui.uses>0&&skillCanActivate()){skillBegin();skillPlayerFlags|=0xa0;skillAngle=0;soundRequestAt(0x54,status.px);
  // EnemyManager +a8 is its first ECL ANM import (native slot 2).
  for(int k=0;k<4;k++)skillRoots[k]=create(11,79+k*4,320+status.px,16+status.py);if(skillRoots[3]>=0)vms[skillRoots[3]].layer=14;skillRoots[4]=skillSpawn(12,status.px,status.py);
 }
 if(skillMode==1){float r=float(duration-skillTimer)*48.f/duration+16.f;for(int k=0;k<3;k++){float a=normalizeAngle(skillAngle+k*2.094395160675049f);skillPosition(skillRoots[k],status.px+std::cos(a)*r,status.py+std::sin(a)*r);}skillAngle=normalizeAngle(skillAngle+.1745329350233078f);skillPosition(skillRoots[3],status.px,status.py);skillPosition(skillRoots[4],status.px,status.py);
  if(skillTimer>=duration){soundStop(0x54);soundRequestAt(0x55,status.px);skillPlayerFlags&=~0xa0u;for(int&n:skillRoots){skillKillTree(n);n=-1;}skillFinish();}
 }
}
static void skillOrbTick(bool edge,bool held){float bx=0,by=192;int boss=bossSlots[0];if(boss>=0&&enemies[boss].alive){bx=enemies[boss].x+enemies[boss].rx;by=enemies[boss].y+enemies[boss].ry;}float dx=skillAimX()-bx,dy=skillAimY()-by,a=(dx==0&&dy==0)?pi/2:std::atan2(dy,dx);float x=bx+std::cos(a)*64,y=by+std::sin(a)*64;
 if(skillMode==0){if(skillTimer==60&&ui.uses>0){soundRequestAt(0x4d,status.px);signal(skillRoots[0],7);}if(skillTimer>=60&&edge&&ui.uses>0&&skillCanActivate()){skillBegin(false);soundRequestAt(0x54,status.px);skillPlayerFlags|=0x12;skillOffsetX=skillOffsetY=0;signal(skillRoots[0],2);shotClock=-1;}}
 if(skillMode==1){int mx=((input&32)?1:0)-((input&16)?1:0),my=((input&2)?1:0)-((input&1)?1:0);float speed=mx&&my?2.1214373111724854f:3.f;skillOffsetX+=mx*speed;skillOffsetY+=my*speed;x=std::clamp(x+skillOffsetX,-176.f,176.f);y=std::clamp(y+skillOffsetY,32.f,432.f);
  if(skillTimer>=20&&(skillTimer>=180||!held)){skillConsume();skillSpawn(14,status.px,status.py);skillTeleport(x,y);soundRequestAt(0x55,x);soundStop(0x54);skillSpawn(15,x,y);skillMode=2;skillSetTimer();signal(skillRoots[0],3);}
 }else if(skillMode==2&&skillTimer>=10){skillPlayerFlags&=~0x12u;skillFinish(true);}
 skillPosition(skillRoots[0],x,y);
}
static void skillBombTick(bool edge){
 if(skillMode==0&&edge&&ui.uses>0&&skillCanActivate()){skillBegin();skillX=status.px;skillY=status.py;skillRoots[0]=skillSpawn(20,skillX,skillY);soundRequestAt(0x54,status.px);}
 if(skillMode==1&&skillTimer>=120){skillMode=2;skillSetTimer();signal(skillRoots[0],1);soundStop(0x54);soundRequestAt(0x2c,skillX);skillRoots[1]=skillSpawn(16,skillX,skillY);if(skillRoots[1]>=0)vms[skillRoots[1]].sx=vms[skillRoots[1]].sy=1+(runPrimaryParameter-128)/128.f;skillRadius=64;}
 if(skillMode==2){skillCancelCircle(skillX,skillY,skillRadius);if(skillRadius<runPrimaryParameter)skillRadius+=8;if(skillTimer>=90)skillFinish(true);}
}
static void skillJizoTick(){if(skillMode==0&&ui.uses>0&&skillPlayerDying()){skillBegin();skillPlayerFlags|=0x32;if(skillPlayerDying())skillRecoverPlayer();shotClock=-1;}
 if(skillMode==1){if(skillTimer==20)skillPlayerFlags&=~0x12u;if(skillTimer>=runPrimaryParameter){skillPlayerFlags&=~0x20u;skillFinish(true);soundRequestAt(0x4d,status.px);}}}
static void skillDollTick(bool edge){
 if(skillMode==0&&edge&&ui.uses>0&&skillCanActivate()){skillBegin();skillX=status.px;skillY=status.py;skillRoots[0]=skillSpawn(25,skillX,skillY);skillPlayerFlags|=0x100;soundRequestAt(0x4c,status.px);}
 if(skillMode==1){skillPosition(skillRoots[0],skillX,skillY);if(skillTimer%10==0)skillCancelCircle(skillX,skillY,3);if(skillTimer>=runPrimaryParameter){skillPlayerFlags&=~0x100u;signal(skillRoots[0],1);skillFinish();soundRequestAt(0x4d,skillX);if(ui.uses>0)soundRequestAt(0x4c,status.px);}}
}
static void skillMalletTick(bool edge){
 if(skillMode==0){if(skillTimer==119&&ui.uses>0){skillHudSignal(11,60);soundRequestAt(0x4c,status.px);}if(skillTimer>=120&&edge&&ui.uses>0&&skillCanActivate()){skillBegin();skillPlayerFlags|=0x12;kill(player);player=create(13,5,320+status.px,16+status.py,3);playerDirection=0;skillRoots[1]=skillSpawn(29,status.px-16,status.py);skillRoots[0]=skillSpawn(28,status.px-24,status.py+8);soundRequestAt(0x54,status.px);shotClock=-1;}}
 if(skillMode==1&&skillTimer>=60){signal(skillRoots[0],1);signal(skillRoots[1],2);skillMode=2;skillSetTimer();kill(player);player=create(13,0,320+status.px,16+status.py,3);playerDirection=0;}
 else if(skillMode==2&&skillTimer>=10){skillPlayerFlags&=~0x12u;soundStop(0x54);soundRequestAt(0x1b,status.px);skillSpawn(30,status.px,status.py-48);skillRoots[0]=skillSpawn(32,status.px,status.py-48);skillMode=0;skillSetTimer();skillCreateDamageCircle(status.px,status.py-48,32,3,10,runPrimaryParameter,4);}
}
static void skillPrimaryTick(bool edge,bool held){
 switch(state.primaryId){case 0:skillClothTick(edge,held);break;case 1:skillCameraTick(edge,held);break;case 2:skillUmbrellaTick(held);break;case 3:skillLanternTick(edge);break;case 4:skillOrbTick(edge,held);break;case 5:skillBombTick(edge);break;case 6:skillJizoTick();break;case 7:skillDollTick(edge);break;case 8:skillMalletTick(edge);break;}
 ui.invulnerable=(skillPlayerFlags&0x20)!=0;ui.itemTime=skillMode?std::max(0,runPrimaryParameter-skillElapsed):0;
 if(player>=0)vms[player].visible=!(state.primaryId==0&&skillMode);skillClock.step();skillTimer=skillClock.current;if(skillMode){skillElapsedClock.step();skillElapsed=skillElapsedClock.current;}
}
