// Player state4 -> state2: 0044f140 / 0044ef20 / 0044d540.
#pragma once
static GameClock playerDeathInvulnerability;
static void resetPlayerBody(){
 // Player+5a8 is embedded ANM+594 (parent), not a visibility field.
 // Reinitialize original script0 and execute its full birth tick.
 kill(player);player=create(13,0,320+status.px,16+status.py,3);
}
static void playerDie(){
 if(status.phase==2)return;
 if(!(skillPlayerFlags&4))soundRequest(2);
 create(10,20,320+status.px,16+status.py);
 // Purple changes Player+684 from death state4 to active state1 at 0044f272.
 // The hit sound and inversion effect above still execute in that patch.
 status.phase=thprac::muteki()?1:2;resetDeathClock();playerDeathInvulnerability.set(6);resetPlayerBody();
}
static bool playerDeathBeginTick(){
 // Native dispatch tests state before damage areas, body ANM and clock tail.
 if(deadStage==0&&deadGameClock.current>11){
  create(10,19,320+status.px,16+status.py);
  deadStage=1;deadGameClock.set();playerDeathInvulnerability.set(180);resetPlayerBody();
 }
 if(deadStage==1&&deadGameClock.current>29){uiOpen(2);return true;}
 return false;
}
static void playerDeathTint(){
 bool protectedFrame=playerDeathInvulnerability.current>0||(skillPlayerFlags&0x20);
 if(protectedFrame)playerDeathInvulnerability.step(-nativeTimerDelta());
 if(player>=0){auto&v=vms[player];bool flash=protectedFrame&&deadGameClock.current!=deadGameClock.previous&&deadGameClock.current%3==0;
  v.colorMode=flash?1:0;if(flash){v.r2=v.g2=0;v.b2=v.alpha2=255;}
 }
}
