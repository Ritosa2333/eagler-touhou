// Native combat: 00420400, 004515b0, 0041d610, 00428c90 and 004215f0.
#pragma once
// 00404f60: a rotated rectangle against a circle. Tangent corner contact
// is excluded, while contact on a side is included, as in the executable.
static bool nativeRectangleCircle(float dx,float dy,float w,float h,float angle,float radius){
 float co=std::cos(angle),si=std::sin(angle),x=std::abs(dx*co+dy*si),y=std::abs(dy*co-dx*si),hw=w*.5f,hh=h*.5f;
 if((x<=hw+radius&&y<=hh)||(x<=hw&&y<=hh+radius))return true;
 float cx=x-hw,cy=y-hh;return cx*cx+cy*cy<radius*radius;
}
// 00406490 performs corner/edge tests for the same four separating axes.
static bool nativeRectangles(float dx,float dy,float aw,float ah,float aa,float bw,float bh,float ba){
 float ac=std::cos(aa),as=std::sin(aa),bc=std::cos(ba),bs=std::sin(ba);
 float axes[4][2]{{ac,as},{-as,ac},{bc,bs},{-bs,bc}};
 for(auto&axis:axes){float ax=axis[0],ay=axis[1],a=.5f*(aw*std::abs(ax*ac+ay*as)+ah*std::abs(ay*ac-ax*as)),b=.5f*(bw*std::abs(ax*bc+ay*bs)+bh*std::abs(ay*bc-ax*bs));if(std::abs(dx*ax+dy*ay)>a+b)return false;}return true;
}
// Enemy projectiles are ordinary ECL entities carrying flag 0x800. The
// manager cancellation paths (0041fe20/004200f0) execute their death callback;
// they do not deal HP damage or cancel unmarked bosses.
static int skillCancelEnemiesCircle(float x,float y,float radius,int itemMode){
 int saved=currentEnemy,count=0;saveEnemy();
 for(int n=enemyHead;n>=0;){auto&e=enemies[n];int current=n;n=e.next;if(!e.alive||!(e.flags&0x800)||(e.flags&0x2000000))continue;
  float dx=e.x+e.rx-x,dy=e.y+e.ry-y,r=radius+e.contact[0]*.5f;
  bool hit=(e.flags&0x1000)?nativeRectangleCircle(dx,dy,e.contact[0],e.contact[1],e.rotation,radius):dx*dx+dy*dy<=r*r;
  if(hit){e.lastHitX=e.x+e.rx;e.lastHitY=e.y+e.ry;cancellationItem(e.x+e.rx,e.y+e.ry,itemMode);enemyDeathEffects(current);e.flags|=0x2000000;if(currentEnemy==current)flags=e.flags;++count;}
 }
 useEnemy(enemies[saved].alive?saved:primaryEnemy);return count;
}
static int skillCancelEnemiesRect(float x,float y,float halfWidth,float halfHeight,float angle,int itemMode){
 int saved=currentEnemy,count=0;saveEnemy();
 for(int n=enemyHead;n>=0;){auto&e=enemies[n];int current=n;n=e.next;if(!e.alive||!(e.flags&0x800)||(e.flags&0x2000000))continue;
  float dx=e.x+e.rx-x,dy=e.y+e.ry-y;
  // Unlike the circle path, 004200f0 uses the full contact[0] as the
  // round enemy radius. Its size-array axes are reversed at the API boundary.
  bool hit=(e.flags&0x1000)?nativeRectangles(dx,dy,halfWidth*2,halfHeight*2,angle,e.contact[0],e.contact[1],e.rotation):nativeRectangleCircle(dx,dy,halfWidth*2,halfHeight*2,angle,e.contact[0]);
  if(hit){e.lastHitX=e.x+e.rx;e.lastHitY=e.y+e.ry;cancellationItem(e.x+e.rx,e.y+e.ry,itemMode);enemyDeathEffects(current);e.flags|=0x2000000;if(currentEnemy==current)flags=e.flags;++count;}
 }
 useEnemy(enemies[saved].alive?saved:primaryEnemy);return count;
}
// 0041d6f0 / 0041d740 count every legacy drop, while only 13/14 create
// entities. Scatter consumes one signed random even for an empty list.
static void dropEnemyItems(){
 auto&e=enemy();
 if(e.dropItem){++enemyDropCount;if(e.dropItem>12)spawnItem(e.dropItem,status.bx,status.by,1.8f,-pi/2);}
 auto unit=[](){return float(random32())*2.3283064365386963e-10f;};
 auto signedUnit=[](){return float(random32())*4.656612873077393e-10f-1.f;};
 float angle=signedUnit()*pi;
 for(int type=1;type<=14;type++)for(int k=0;k<e.extraDrops[type-1];k++){
  float dx=float(std::cos(double(angle))*e.dropSpread[0]),dy=float(std::sin(double(angle))*e.dropSpread[1]),radius=unit()*.5f+.5f;
  ++enemyDropCount;if(type>12)spawnItem(type,status.bx+radius*dx,status.by+radius*dy,1.8f,-pi/2);
  angle=normalizeAngle(signedUnit()*pi*.25f+angle+pi/2);
 }
 std::fill(std::begin(e.extraDrops),std::end(e.extraDrops),0);e.dropItem=0;
}
// ECL 525 / 00421870 clears minor enemies with their native death callback.
// 0x20, 0x80, 0x400, 0x400000 and 0x800000 protect an entity; 0x100 overrides
// that protection. This is separate from the flag-0x800 projectile cancel path.
static void clearMinorEnemies(){
 int saved=currentEnemy;saveEnemy();
 for(int n=enemyHead;n>=0;){auto&e=enemies[n];int current=n;n=e.next;
  if(e.alive&&((!(e.flags&0xa0)&&!(e.flags&0xc00400))||(e.flags&0x100))){
   e.dropItem=0;std::fill(std::begin(e.extraDrops),std::end(e.extraDrops),0);e.dropSpread[0]=e.dropSpread[1]=32;
   enemyDeathEffects(current);e.flags|=0x2000000;if(currentEnemy==current)flags=e.flags;
  }
 }
 useEnemy(enemies[saved].alive?saved:primaryEnemy);
}
#include "DamageAreas.hpp"
static bool enemyShotHit(const Enemy&e,const Projectile&s){
 float dx=e.x+e.rx-s.x,dy=e.y+e.ry-s.y;
 return (e.flags&0x1000)?nativeRectangles(dx,dy,s.w,s.h,s.angle,e.hurt[0],e.hurt[1],e.rotation):nativeRectangleCircle(dx,dy,s.w,s.h,s.angle,e.hurt[0]*.5f);
}
struct EnemyInterruptResult {int sub=-1;bool escaped=false;};
// The first enabled HP slot masks later HP slots, independently of the first
// enabled timed slot. Native checks HP before time, including on the deadline.
static EnemyInterruptResult enemyInterrupt(){auto&e=enemy();e.phaseFloor=0;e.phaseHp=status.hp;
 for(auto&v:e.interrupts)if(v.hp>=0){e.phaseFloor=v.hp;e.phaseHp=status.hp-v.hp;if(status.hp<=v.hp){status.hp=v.hp;v.hp=-1;if(!v.keepTime)enemyResetTimer();flags&=~0x1000000;return {v.death,false};}break;}
 for(auto&v:e.interrupts)if(v.hp>=0&&v.time>0){if(flags&0x800000){status.time=std::max(0,v.time-e.phaseClock.current);e.timeLimit=v.time;}if(e.phaseClock.current>=v.time){status.hp=v.hp;v.hp=-1;enemyResetTimer();flags|=0x1000000;spellTimeout();return {v.escape,true};}break;}
 return {};
}
static void applyEnemyInterrupt(EnemyInterruptResult result,bool immediate){
 saveEnemy();if(result.sub<0)return;int n=currentEnemy;auto&e=enemy();enemyResetTimer();
 for(auto&t:threads)if(t.c.entity==n)t.alive=false;int k=thread(result.sub,n);
 if(n==primaryEnemy&&status.phase!=2){if(result.sub==stage_data::deathSub){status.phase=3;deadClock=0;}else if(result.sub==stage_data::escapeSub){status.phase=4;deadClock=0;}}
 saveEnemy();if(immediate&&k>=0){runThread(threads[k]);saveEnemy();if(!threads[k].alive&&!failedOp)destroyEnemy(n,false);}
}
static void enemyContact(){auto&e=enemy();if(!playerControlActive()||(flags&0x4000022)||e.contact[0]<=0)return;
 float dx=status.px-status.bx,dy=status.py-status.by,pr=stage_data::hitRadius;bool hit=false,graze=false;
 if(flags&0x1000){
  // 00420400 constructs the rectangle's start point from the ANM rotation;
  // 0044e990 then uses opcode 564's independent hitbox angle.
  float visual=bossAnims[0]>=0?vms[bossAnims[0]].rot:0,a=visual+pi/2,half=e.contact[1]*.5f;
  dx+=std::sin(a)*half;dy-=std::cos(a)*half;float ph=native_player_collision::halfExtent(pr,skillSecondaryEnabled(4));int contact=native_player_collision::beam(dx,dy,e.rotation,e.contact[1],e.contact[0],ph,ph);
  hit=contact==native_player_collision::Hit;graze=contact==native_player_collision::Graze;
 }else{float r=e.contact[0]*.5f,d=dx*dx+dy*dy;hit=d<pr*pr+r*r;float g=std::max(r/2.5f,40.f)+pr;graze=d<g*g+r*r;}
 if(hit&&!testInvulnerable&&!ui.invulnerable&&!skillOnHit()){playerDie();}
 else if(!hit&&graze&&(flags&0x200)&&e.age%6==0)grazeItem(status.px,status.py);
}
// 004209ac..00420b4f: tint only the main enemy VM through its secondary
// color. The cooldown counts combat callbacks, while warning pulses use
// the phase CTimer before 00421310 advances it (also at fractional/zero DT).
static void enemySpriteFlash(){auto&e=enemy();int n=bossAnims[0];if(n<0||!vms[n].alive)return;auto&v=vms[n];
 if(e.hitFlashCooldown){v.colorMode=0;--e.hitFlashCooldown;return;}
 bool pulse=e.phaseClock.current%4==0;
 auto tint=[&](bool magenta){v.r2=magenta?255.f:0.f;v.g2=0;v.b2=v.alpha2=255;v.colorMode=1;};
 if(uint32_t(flags)&0x80000000u){if(pulse)tint(true);else v.colorMode=0;}
 if(flags&0x200000){tint(false);e.hitFlashCooldown=4;return;}
 if(!pulse){v.colorMode=0;return;}
 if(!(flags&0x40800000))return;
 if((spellFlags&1)&&(spellFlags&8))return;
 if(e.phaseHp<((spellFlags&1)?100:500))tint(false);
}
static bool updateEnemyCombatOne(int n){auto&e=enemies[n];flags&=~0x200000;int damage=0;
  if(!(flags&0x21)){
   // 004515b0 returns before shots/areas and score when Player+690
   // has not advanced from +68c during a fractional-speed tick.
   if(e.hurt[0]>0&&deadGameClock.current!=deadGameClock.previous){for(auto&s:shots)if(s.alive&&enemyShotHit(e,s)){damage+=s.damage;e.lastHitX=s.x;e.lastHitY=s.y;s.alive=false;s.dyingMove=true;s.speed*=.125f;if(s.vm>=0)signal(s.vm,1);}damage+=damageAreasHit(e);}
   // SHT caps the complete hit pass before score, including penetrating shots.
   damage=std::min(damage,100000);if(damage)ui.score=nativeScoreAdd(ui.score,(damage/10+10)/10);
   if(e.pendingDamage>0){damage+=e.pendingDamage;e.pendingDamage=0;}
   // 00420400 reduces damage only in native Player states 0/2, not at scene start.
   if(status.phase==2&&deadStage==1)damage/=5;
   if(skillMode==1&&e.damageMultiplier<1)damage=int(float(damage)*e.damageMultiplier);
   if(damage){e.totalDamage+=damage;
    if(!(flags&0x10)&&e.invulnerability<=0){if(e.spellFlags&1){e.spellDamagePool-=damage;status.hp=(e.spellDamagePool-e.phaseFloor*7)/7+e.phaseFloor;}else status.hp-=damage;}
    applyEnemyInterrupt(enemyInterrupt(),true);if(!e.alive)return false;useEnemy(n);
    if(status.hp<=0&&!(flags&0x80)){saveEnemy();destroyEnemy(n,true);return false;}flags|=0x200000;
   }
  }
  applyEnemyInterrupt(enemyInterrupt(),false);if(!e.alive)return false;useEnemy(n);enemyContact();enemySpriteFlash();saveEnemy();return true;
}
