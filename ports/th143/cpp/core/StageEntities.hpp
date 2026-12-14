// EnemyInf (0041ee00), creation (00426db0), and variable callbacks
// (004274d0 / 00427cd0 / 00427e50 / 004289d0). Positions are in playfield units.
#pragma once
struct EnemyOrbit {bool active=false;float x=0,y=0,p[6]{};Track angular,radial,axis;};
struct EnemyInterrupt {int hp=-1,time=-1,death=-1,escape=-1;bool keepTime=false;};
struct Enemy {
 bool alive=false;int id=0,parent=-1,bossSlot=-1,age=0,bank=12,anims[24],actor=-1,charge=-1,flags=0;bool creationInitialized=false,linked=false,eclEnded=false;int next=-1,previous=-1,mainThread=-1;
 int hp=4000,maxHp=4000,time=2100,timeLimit=2100,timer=-1,death=0,escape=0,invulnerability=0;
 int phaseHp=4000,phaseFloor=0,spellDamagePool=28000,totalDamage=0,hitFlashCooldown=0;EnemyInterrupt interrupts[8];
 // EnemyInf +35c/+370 are phase and lifetime CTimers (00421310).
 GameClock phaseClock,lifeClock,invulnerabilityClock;
 int baseAnimation=0,currentAnimation=0,animationDirection=0,animationLayer=0,spellFlags=0;
 float animationVx=0,animationVy=0;float animationOffset[24][2]{};int animationParent[24];
 // 0041f3b0 retains EnemyInf +3ffc/+4000 when the main ANM handle is absent.
 float cullWidth=0,cullHeight=0;
 // 004211e0: local slowdown, saved global DT, and same-tick ECL DT.
 float slowdown=0,savedGameTimeScale=1,localGameTimeScale=1;int timeScopeFrame=-1;
 int bulletColor=6,bulletType=8,shotMode=3,way=6,layers=1;float shotAngle=0,shotSpread=0,speed1=2,speed2=2;
 float x=0,y=0,absoluteX=0,absoluteY=0,rx=0,ry=0,angle=0,speed=0,relAngle=0,relSpeed=0,rotation=0;
 float bounds[4]{},hurt[2]{24,24},contact[2]{24,24},bulletNoSpawnRadius=0,damageMultiplier=1;
 int callback=0,callbackFrame=0,pendingDamage=0,deathCallback=-1,dropItem=0,deathAnimation=0,deathAnimationBank=1;
 // DropInfo: EnemyInf +4034 primary, +4038 extra counts, +4074 spread.
 int extraDrops[15]{};float dropSpread[2]{32,32};
 float lastHitX=0,lastHitY=0;
 int integers[4]{};float floats[8]{};
 EnemyOrbit orbit[2];NativeCurve curves[2];
 Track motion,position,angleTween,speedTween;std::array<ShotConfig,18> shooters;
 Enemy(){for(int&v:anims)v=-1;for(int&v:animationParent)v=-1;}
};
static std::array<Enemy,512> enemies;
static int currentEnemy=0,primaryEnemy=1,nextEnemyId=1,lastCreatedEnemyId=0,enemyGlobals[7]{};
static uint32_t enemyDropCount=0;static int enemyHead=-1,enemyTail=-1;
static void linkEnemy(int n){auto&e=enemies[n];if(e.linked)return;e.linked=true;e.previous=enemyTail;e.next=-1;if(enemyTail>=0)enemies[enemyTail].next=n;else enemyHead=n;enemyTail=n;}
static void unlinkEnemy(int n){auto&e=enemies[n];if(!e.linked)return;if(e.previous>=0)enemies[e.previous].next=e.next;else enemyHead=e.next;if(e.next>=0)enemies[e.next].previous=e.previous;else enemyTail=e.previous;e.linked=false;e.next=e.previous=-1;}
// Enemy manager 0041ec00: pointers 0x5c..0x98, followed by flags at 0x9c.
static float enemyGlobalFloats[8]{};static int bossSlots[16];
static Enemy& enemy(){return enemies[currentEnemy];}
struct EnemyTimeScope {
 Enemy&e;bool retain;
 EnemyTimeScope(Enemy&value,bool resume=false):e(value),retain(resume){
  e.savedGameTimeScale=gameTimeScale;
  if(resume&&e.timeScopeFrame==status.frame)gameTimeScale=e.localGameTimeScale;
  else if(e.slowdown>0||(e.flags&0x2000)){gameTimeScale=std::clamp(gameTimeScale-e.slowdown*gameTimeScale,0.f,1.f);if(e.flags&0x2000)gameTimeScale=1.f;}
  for(int n:e.anims)if(n>=0&&vms[n].alive)vms[n].slowdown=e.slowdown;
 }
 ~EnemyTimeScope(){if(retain){e.localGameTimeScale=gameTimeScale;e.timeScopeFrame=status.frame;}gameTimeScale=e.savedGameTimeScale;}
};
static void enemyResetTimer(){auto&e=enemy();e.phaseClock.set();e.age=0;startTimer=status.frame;}
static void enemySetInvulnerability(int ticks){auto&e=enemy();e.invulnerabilityClock.set(float(ticks));e.invulnerability=ticks;}
// Native advances these after ECL, combat and ANM origin synchronization.
static void enemyAdvanceClocks(Enemy&e){if(e.invulnerability>0){e.invulnerabilityClock.step(-nativeTimerDelta());e.invulnerability=e.invulnerabilityClock.current;}e.lifeClock.step();
 // Purple 004215c8 NOPs only the integral INC in the native DT~=1 path.
 // Preserve its fractional accumulator and leave ECL/lifetime clocks running.
 if(nativeTimerDelta()==1.f){e.phaseClock.previous=e.phaseClock.current;e.phaseClock.value+=1.f;if(!thprac::timeLock())++e.phaseClock.current;}else e.phaseClock.step();e.age=e.phaseClock.current;}
// 0041e6a0 reserves 0=bullet and 1=effect; ECL ANIM imports start at 2.
static int enemyBank(int native){static const int map[]{9,10,11,12,15};return native>=0&&native<5?map[native]:-1;}
static void saveEnemy(){auto&e=enemy();e.x=status.bx-e.rx;e.y=status.by-e.ry;e.hp=status.hp;e.time=status.time;e.bank=bossBank;e.flags=flags;e.timer=startTimer;e.death=deathSub;e.escape=escapeSub;e.angle=moveAngle;e.speed=moveSpeed;e.motion=moveTrack;e.position=enemyPosition;e.actor=bossActor;e.charge=chargeEffect;std::copy(bossAnims,bossAnims+24,e.anims);e.bulletColor=bulletColor;e.bulletType=bulletType;e.shotMode=shotMode;e.way=way;e.layers=layers;e.shotAngle=shotAngle;e.shotSpread=shotSpread;e.speed1=speed1;e.speed2=speed2;}
static void useEnemy(int n){currentEnemy=n;auto&e=enemy();status.bx=e.x+e.rx;status.by=e.y+e.ry;status.hp=e.hp;status.time=e.time;bossBank=e.bank;flags=e.flags;startTimer=e.timer;deathSub=e.death;escapeSub=e.escape;moveAngle=e.angle;moveSpeed=e.speed;moveTrack=e.motion;enemyPosition=e.position;bossActor=e.actor;chargeEffect=e.charge;std::copy(e.anims,e.anims+24,bossAnims);bulletColor=e.bulletColor;bulletType=e.bulletType;shotMode=e.shotMode;way=e.way;layers=e.layers;shotAngle=e.shotAngle;shotSpread=e.shotSpread;speed1=e.speed1;speed2=e.speed2;}
// Original root EnemyInf consumes ID1 before its script creates other enemies.
static void resetEnemies(){enemyDropCount=0;enemyHead=enemyTail=-1;for(auto&e:enemies)e=Enemy{};currentEnemy=0;primaryEnemy=1;nextEnemyId=2;lastCreatedEnemyId=1;for(int&n:bossSlots)n=-1;std::fill(std::begin(enemyGlobals),std::end(enemyGlobals),0);std::fill(std::begin(enemyGlobalFloats),std::end(enemyGlobalFloats),0);enemies[0].alive=true;enemies[0].id=1;enemies[0].hp=enemies[0].maxHp=enemies[0].phaseHp=enemies[0].spellDamagePool=0;enemies[0].death=stage_data::deathSub;enemies[0].escape=stage_data::escapeSub;useEnemy(0);}
static int allocateEnemy(int parent,float x,float y,int hp){for(int n=1;n<int(enemies.size());n++)if(!enemies[n].alive){auto&e=enemies[n];e=Enemy{};e.alive=true;e.id=nextEnemyId++;lastCreatedEnemyId=e.id;e.parent=parent;e.x=e.absoluteX=x;e.y=e.absoluteY=y;e.hp=e.maxHp=e.phaseHp=hp;e.spellDamagePool=hp*7;if(hp>999)e.flags|=0x40000000;e.invulnerability=2;e.invulnerabilityClock.set(2);e.death=stage_data::deathSub;e.escape=stage_data::escapeSub;std::copy(enemies[parent].integers,enemies[parent].integers+4,e.integers);std::copy(enemies[parent].floats,enemies[parent].floats+8,e.floats);return n;}return -1;}
// 0041de60 redirects ECL player-target reads to the active doll.
static float skillAimX();static float skillAimY();
static double enemyVariable(int id,bool floating){auto&e=enemy();auto&boss=enemies[primaryEnemy];int k=id+10000;
 if(k>=15&&k<=18)return e.integers[k-15];if(k>=19&&k<=22)return e.floats[k-19];
 if(k>=57&&k<=60)return boss.integers[k-57];if(k>=61&&k<=64)return boss.floats[k-61];
 if(k>=65&&k<=68)return e.floats[k-61];if(k>=74&&k<=77)return enemyGlobals[k-71];if(k>=78&&k<=85)return enemyGlobalFloats[k-78];
 switch(k){case 0:return random32()&0x7fffffff;case 1:return float(random32())*(1.f/4294967296.f);case 2:return (float(random32())*(2.f/4294967296.f)-1)*pi;
 case 3:case 23:return status.bx;case 4:case 24:return status.by;case 5:case 25:return e.absoluteX;case 6:case 26:return e.absoluteY;case 7:case 27:return e.rx;case 8:case 28:return e.ry;
 case 9:case 35:return skillAimX();case 10:case 36:return skillAimY();case 11:return float(std::atan2(double(skillAimY()-status.by),double(skillAimX()-status.bx)));
 case 12:return floating?e.phaseClock.value:e.phaseClock.current;case 13:return (float(random32())*(2.f/4294967296.f)-1);case 14:return floating?((flags>>24)&1):e.lifeClock.current;
 case 29:return moveSpeed;case 30:return e.relSpeed;case 31:return moveAngle;case 32:return e.relAngle;case 33:case 34:return 0;
 case 37:return boss.x+boss.rx;case 38:return boss.y+boss.ry;case 39:return bossAnims[0]>=0?vms[bossAnims[0]].script:0;case 40:case 41:return 0;
 // 004282f6: Enemy +1268/+126c retain the last completed movement delta.
 case 42:return float(std::atan2(double(e.animationVy),double(e.animationVx)));case 43:return 1;
 case 44:return float(std::atan2(double(skillAimY()-e.absoluteY),double(skillAimX()-e.absoluteX)));case 45:return float(std::atan2(double(skillAimY()-e.ry),double(skillAimX()-e.rx)));
 case 46:return status.hp;case 47:return 1;case 48:case 49:case 50:return 0;
 case 51:case 52:case 53:return enemyGlobals[k-51];case 54:{int n=0;for(auto&v:enemies)n+=v.alive&&v.linked;return n;}
 case 55:return 0;case 56:{float dx=status.bx-skillAimX(),dy=status.by-skillAimY();float distance=float(std::sqrt(double(dx*dx+dy*dy)));return floating?double(distance):double(int(distance));}
 // 004274d0 / 00427e50: -9931 reads EnemyManager+e0, written by
 // 0041ee00 with the newly created entity ID (not the stage frame).
 case 71:case 72:return 0;case 69:return lastCreatedEnemyId;
 // -9930 reads Player power DAT004e4750, not score. 0044bd00 forces
 // SHT+24=100; original pl00a.sht+20=0, and 00432440 initializes power
 // to that positive 100 step even though maxPower=0. TH143 types13/14
 // never modify it; only unused legacy power pickups can do so.
 case 70:return 100;case 73:return 0;
 case 86:return e.id;case 89:return std::atan2(boss.y+boss.ry-status.by,boss.x+boss.rx-status.bx);case 90:return boss.angle;case 91:return e.parent>=0?enemies[e.parent].id:0;
 case 92:case 93:return 0;case 94:return (flags>>19)&1;case 95:return story::enabled?story::variableSeen():1;case 96:return floating?e.lifeClock.value:e.lifeClock.current;
 default:fail(id);return 0;}
}
static bool setEnemyVariable(int id,double value,bool floating){auto&e=enemy();auto&boss=enemies[primaryEnemy];int k=id+10000;
 if(k>=15&&k<=18){e.integers[k-15]=int32_t(value);return true;}if(k>=19&&k<=22){e.floats[k-19]=float(value);return true;}
 if(k>=57&&k<=60){boss.integers[k-57]=int32_t(value);return true;}if(k>=61&&k<=64){boss.floats[k-61]=float(value);return true;}
 if(k>=65&&k<=68){e.floats[k-61]=float(value);return true;}if(k>=51&&k<=53){enemyGlobals[k-51]=int32_t(value);return true;}if(k>=74&&k<=77){enemyGlobals[k-71]=int32_t(value);return true;}if(k>=78&&k<=85){enemyGlobalFloats[k-78]=float(value);return true;}
 if(floating&&k>=5&&k<=8){if(k==5){e.x=e.absoluteX=value;status.bx=e.x+e.rx;}if(k==6){e.y=e.absoluteY=value;status.by=e.y+e.ry;}if(k==7){status.bx+=float(value)-e.rx;e.rx=value;}if(k==8){status.by+=float(value)-e.ry;e.ry=value;}return true;}return false;
}
