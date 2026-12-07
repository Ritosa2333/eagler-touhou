// Archive-driven scene runtime. Native instruction evidence is retained under analysis/all-scenes.
// Unsupported instructions remain explicit execution errors; scenes are never substituted.
#pragma once
#include "ArchiveStageData.hpp"
#include "StageReplay.hpp"
#include "NativePlayerCollision.hpp"
namespace stage {
constexpr float pi=3.14159265358979323846f,tau=2*pi;
// DAT_004e69e8 is independent of ANM/effect DAT_004e69e0.
// 00403610 returns the two pre-rotation words, not two 004035a0 outputs.
static uint16_t randomSeed=0x1234;
static uint32_t mainRngCalls=0;
static int runPrimaryCount=5,runPrimaryParameter=60;
static bool runSecondaryEnabled=false;
static void replayPrepare(bool retry=false);
static void replayActivate();
static u32 random32(){mainRngCalls+=2;uint16_t a=(randomSeed^0x9630)+0x9aad,b=uint16_t((a>>14)+a*4)^0x9630;b=uint16_t(b+0x9aad);randomSeed=uint16_t((b>>14)+b*4);return (u32(a)<<16)|b;}
struct Status {int active=0,frame=0,phase=0,bullets=0,shots=0,hp=6000,time=2100,emissions=0,totalBullets=0,unknown=0,lastUnknown=0,pc=0;float px=0,py=400,bx=0,by=128;};
static Status status;
// phase3/4 describe Enemy BossDead/BossEscape, not Player+684 states3/4.
// Player remains native state1 until collision or the result UI stops the world.
static bool playerControlActive(){return status.phase==1||status.phase==3||status.phase==4;}
// Supervisor 19 (result Next Scene) rebuilds a fresh attempt. The retained
// Supervisor 12 path is a separate native transition, not that menu action.
static bool nextAttemptPending=false,nextScenePending=false,nextSceneTransition=false;static GameClock nextSceneClock;
static std::vector<int> bgAnims;static int bgOverlay[8],bgOverlayLayer[8];
static u32 input=0;static bool testInvulnerable=false;static int player=-1,playerDirection=0,shotClock=-1,bossBank=12,bossAnims[24],bossActor=-1,chargeEffect=-1,flags=3,startTimer=-1,deadClock=0;struct BossHud {int root=-1,fixed[2]{-1,-1},phase[4]{-1,-1,-1,-1};float smooth=0;bool near=false;};static BossHud bossHuds[2];
// Player +6a4 / +6b8 are independent CTimers, reset by 0044c440.
static GameClock playerFocusClock,playerFireClock,playerShotClock,deadGameClock,stageMenuClock;static int deadStage=0;
static void resetDeathClock(){deadClock=0;deadStage=0;deadGameClock.set();}
static int bulletColor=6,bulletType=8,shotMode=3,way=6,layers=1;static float shotAngle=0,shotSpread=0,speed1=2,speed2=2;
#include "BulletState.hpp"
struct Projectile {int vm=-1,age=0,boost=0;float x=0,y=0,angle=0,speed=0,w=0,h=0;int damage=0;bool alive=true,grazed=false;int type=-1,color=0,transform=0,owner=0,sizeGroup=0,offscreenGrace=5,callbackTag=0,cancelInhibit=0;u32 transformFlags=0;float vx=0,vy=0,storedX=0,storedY=0,storedAngle=0,storedSpeed=0;bool appearing=false,hidden=false;std::array<BulletTransform,18> transforms;std::vector<TransformState> actions;GameClock clock;float bulletScale=1;Track bulletScaleTrack;bool dyingMove=false,drawQueued=false,suppressCancelBurst=false;int poolSlot=-1;};
static std::vector<int> freeBulletSlots;
static std::deque<Projectile> bullets;static std::vector<Projectile> shots;
struct Context {int sub=0,ip=0,entity=1;float time=0;u32 locals[256]{};std::vector<double> stack;Track interpolation[8];int interpolationTarget[8]{};};
struct Thread {bool alive=false;int asyncId=-2,next=-1;Context c;std::vector<Context> calls;};
static std::array<Thread,1024> threads;
static int failedOp=0;static float moveAngle=0,moveSpeed=0;static Track moveTrack,enemyPosition;static int deathSub=3,escapeSub=4;
static int remapIndex(int n,const VMIndexMap&map){return n>=0&&n<int(map.size())?map[n]:-1;}
static int focusVM=-1;
static int skillVM=-1,skillHud=-1,skillStats=-1,skillCount=-1;
static void compactBackgroundTransition(const VMIndexMap&);static void compactItems(const VMIndexMap&);static void compactPanels(const VMIndexMap&);static void compactEnemies(const VMIndexMap&);static void compactSpell(const VMIndexMap&);static void compactLasers(const VMIndexMap&);static void compactSkills(const VMIndexMap&);
static void compact(){if(used<5000)return;VMIndexMap map(used,-1);int n=0;for(int k=0;k<used;k++)if(vms[k].alive){bool ok=true;for(int p=vms[k].parent;p>=0;p=vms[p].parent)if(!vms[p].alive){ok=false;break;}if(ok)map[k]=n++;else vms[k].alive=false;}
 screen_transition::remap(map);story::remap(map);remapVMChains(map);for(int k=0;k<used;k++)if(map[k]>=0){VM v=vms[k];v.parent=remapIndex(v.parent,map);v.nativeOwner=remapIndex(v.nativeOwner,map);vms[map[k]]=v;}used=n;player=remapIndex(player,map);focusVM=remapIndex(focusVM,map);bossActor=remapIndex(bossActor,map);chargeEffect=remapIndex(chargeEffect,map);for(auto&h:bossHuds){h.root=remapIndex(h.root,map);for(int&v:h.fixed)v=remapIndex(v,map);for(int&v:h.phase)v=remapIndex(v,map);}skillVM=remapIndex(skillVM,map);skillHud=remapIndex(skillHud,map);skillStats=remapIndex(skillStats,map);skillCount=remapIndex(skillCount,map);for(int&v:bossAnims)v=remapIndex(v,map);compactEnemies(map);compactSpell(map);compactLasers(map);compactSkills(map);compactPanels(map);compactItems(map);compactBackgroundTransition(map);for(int&v:bgAnims)v=remapIndex(v,map);for(int&v:bgOverlay)v=remapIndex(v,map);for(auto&p:bullets)p.vm=remapIndex(p.vm,map);for(auto&p:shots)p.vm=remapIndex(p.vm,map);
}
static int create(int bank,int script,float x=0,float y=0,int domain=1){return spawn(bank,script,-1,false,domain,x,y);}
static void kill(int n){if(n>=0){vms[n].alive=false;}}
static void fail(int op){++status.unknown;status.lastUnknown=op;failedOp=op;}
static void clearMinorEnemies();
static void dropEnemyItems();
static void enemyBirth(int n);
#include "StageEntities.hpp"
static void compactEnemies(const VMIndexMap&map){for(auto&e:enemies)if(e.alive){for(int&n:e.anims)n=remapIndex(n,map);e.actor=remapIndex(e.actor,map);e.charge=remapIndex(e.charge,map);}}
static double var(Context&c,double id,bool floating){int n=int(id);if(n>=0&&n<1024){if(floating){float v;std::memcpy(&v,&c.locals[n/4],4);return v;}return int32_t(c.locals[n/4]);}if(n<0&&n>=-100){int at=int(c.stack.size())+n;double v=at>=0?c.stack[at]:0;return floating?double(float(v)):double(int32_t(v));}double v=enemyVariable(n,floating);return floating?double(float(v)):double(int32_t(v));}
static void set(Context&c,int id,double value,bool floating=false){if(id>=0&&id<1024){if(floating){float f=value;std::memcpy(&c.locals[id/4],&f,4);}else c.locals[id/4]=u32(int64_t(value));}else if(!setEnemyVariable(id,value,floating))fail(id);}
static double pop(Context&c){if(c.stack.empty()){fail(42);return 0;}double f=c.stack.back();c.stack.pop_back();return f;}
static void jump(Context&c,int byteOffset,int time){auto&s=stage_data::subs[c.sub];for(int k=0;k<s.count;k++)if(s.code[k].offset==byteOffset){c.ip=k;c.time=time;return;}fail(12);c.ip=s.count;}
static void unlinkThread(int n){int next=threads[n].next;for(auto&t:threads)if(t.next==n)t.next=next;for(auto&e:enemies)if(e.mainThread==n)e.mainThread=next;threads[n].next=-1;}
static int thread(int sub,int entity=1,int asyncId=-2){if(sub<0||sub>=stage_data::subCount)return -1;for(int k=0;k<int(threads.size());k++)if(!threads[k].alive){unlinkThread(k);threads[k]=Thread{};threads[k].alive=true;threads[k].asyncId=asyncId;threads[k].c.sub=sub;threads[k].c.entity=entity;auto&e=enemies[entity];if(asyncId==-2){e.mainThread=k;e.eclEnded=false;}else if(e.mainThread>=0){threads[k].next=threads[e.mainThread].next;threads[e.mainThread].next=k;}return k;}fail(15);return -1;}
static uint16_t random16(){++mainRngCalls;uint16_t v=(randomSeed^0x9630)+0x9aad;randomSeed=uint16_t((v>>14)+v*4);return randomSeed;}
#include "StageBullets.hpp"
#include "BulletDrops.hpp"
#include "BulletCancel.hpp"
// 00417650 / 00417a30 scan physical pool slots, unlike the active-list circle cutter.
static std::vector<Projectile*> physicalBullets(){std::vector<Projectile*> order;for(auto&b:bullets)order.push_back(&b);std::stable_sort(order.begin(),order.end(),[](auto*a,auto*b){return a->poolSlot<b->poolSlot;});return order;}
static void animation(int slot,int script){if(slot<0||slot>=24)return;kill(bossAnims[slot]);bossAnims[slot]=script>=0?create(bossBank,script,320+status.bx,16+status.by):-1;if(bossAnims[slot]>=0)vms[bossAnims[slot]].layer=enemy().animationLayer+7;}
#include "EnemyAnimations.hpp"
#include "EnemyMovement.hpp"
#include "StagePanels.hpp"
#include "StageItems.hpp"
#include "StageSkills.hpp"
#include "PlayerDeath.hpp"
#include "StageSpell.hpp"
#include "StageTitle.hpp"
#include "StageLasers.hpp"
static void compactSpell(const VMIndexMap&map){for(int&n:spellRoots)n=remapIndex(n,map);}
static void clearBullets(float radius,int itemMode,bool respectProtection){for(auto it=bullets.rbegin();it!=bullets.rend();++it){auto&b=*it;if(b.alive&&(!respectProtection||!b.cancelInhibit)){float dx=b.x-status.bx,dy=b.y-status.by,r=radius+b.w*.5f;if(dx*dx+dy*dy<=r*r)cancelBullet(b,false,itemMode);}}skillCancelEnemiesCircle(status.bx,status.by,radius,itemMode);}
#include "EnemyCallbacks.hpp"
static void run(Thread&t){int budget=100000;while(t.alive&&budget-->0){Context&c=t.c;auto&s=stage_data::subs[c.sub];if(c.ip>=s.count){if(t.calls.empty()){t.alive=false;break;}c=t.calls.back();t.calls.pop_back();continue;}
 const auto&i=s.code[c.ip];if(i.time>c.time)break;int off=i.offset;++c.ip;double a[12]{};for(int k=0;k<i.count;k++){
  bool floating=i.mask&(1<<(16+k));if((i.mask&(1<<k))&&(i.op==11||i.op==15||i.op==16)&&i.args[k]<0&&i.args[k]>=-100){double v=pop(c);a[k]=floating?double(float(v)):double(int32_t(v));}
  else a[k]=(i.mask&(1<<k))?var(c,i.args[k],floating):i.args[k];
 }
 // 00487540: refs is the number of bytes, each typed stack slot occupies 8.
 int consumed=(u32(i.refs)&255)/8;if(consumed>0&&consumed<=int(c.stack.size()))c.stack.resize(c.stack.size()-consumed);
 u32 callFloatMask=(u32(i.refs)&0x80000000u)?(u32(i.refs)>>16)&4095:u32(i.mask)>>16;
 switch(i.op){
 case 0:case 40:break;
 case 1:t.alive=false;break;
 case 10:if(t.calls.empty())t.alive=false;else{c=t.calls.back();t.calls.pop_back();}break;
 case 11:{Context next;next.sub=int(a[0]);next.entity=c.entity;for(int k=1;k<i.count;k++)set(next,(k-1)*4,a[k],callFloatMask&(1<<k));t.calls.push_back(c);c=next;break;}
 case 12:jump(c,off+int(a[0]),int(a[1]));break;
 case 13:case 14:{float condition=pop(c);if((i.op==13&&condition==0)||(i.op==14&&condition!=0))jump(c,off+int(a[0]),int(a[1]));break;}
 case 15:case 16:{int n=thread(int(a[0]),c.entity,i.op==15?-1:int(a[1])),first=i.op==15?1:2;if(n>=0){for(int k=first;k<i.count;k++)set(threads[n].c,(k-first)*4,a[k],callFloatMask&(1<<k));}break;}
 case 17:case 21:for(auto&other:threads)if(other.c.entity==c.entity&&other.asyncId!=-2&&(i.op==21||other.asyncId==int(a[0])))other.alive=false;break;
 // 00487540 waits subtract from the floating script clock. The next
 // instruction is still tested this tick; there is no independent wait timer.
 case 23:c.time-=int(a[0]);break;case 24:c.time-=float(a[0]);break;
 case 42:case 44:c.stack.push_back(i.op==44?double(float(a[0])):double(int32_t(a[0])));break;
 case 43:case 45:set(c,int(i.args[0]),pop(c),i.op==45);break;
 case 50:case 51:case 52:case 53:case 54:case 55:case 56:case 57:case 58:case 59:case 60:case 61:case 62:case 63:case 64:case 65:case 66:case 67:case 68:case 69:case 70:case 73:case 74:{double b=pop(c),a=pop(c),v=0;bool floating=(i.op<=57&&(i.op&1));switch(i.op){case 50:case 51:v=a+b;break;case 52:case 53:v=a-b;break;case 54:case 55:v=a*b;break;case 56:v=int32_t(b)?int64_t(int32_t(a))/int32_t(b):0;break;case 57:v=b?a/b:0;break;case 58:v=int32_t(b)?int64_t(int32_t(a))%int32_t(b):0;break;case 59:case 60:v=a==b;break;case 61:case 62:v=a!=b;break;case 63:case 64:v=a<b;break;case 65:case 66:v=a<=b;break;case 67:case 68:v=a>b;break;case 69:case 70:v=a>=b;break;case 73:v=a!=0||b!=0;break;case 74:v=a!=0&&b!=0;break;}c.stack.push_back(floating?double(float(v)):double(int32_t(u32(int64_t(v)))));break;}
 case 78:{int id=int(i.args[0]);double old=var(c,id,false);set(c,id,old-1);c.stack.push_back(old);break;}
 case 81:set(c,int(i.args[0]),std::cos(float(a[2]))*float(a[3]),true);set(c,int(i.args[1]),std::sin(float(a[2]))*float(a[3]),true);break;
 case 82:{float angle=a[0];while(angle>pi)angle-=tau;while(angle<-pi)angle+=tau;set(c,int(i.args[0]),angle,true);break;}
 case 84:c.stack.push_back(-float(pop(c)));break;
 case 87:set(c,int(i.args[0]),float(std::atan2(double(float(a[4]-a[2])),double(float(a[3]-a[1])))),true);break;
 case 89:{float from=float(a[1]),to=float(a[2]),d=to-from;if(d>pi)d=to-float(from+tau);else if(from-to>pi)d=to-float(from-tau);set(c,int(i.args[0]),d,true);break;}
 // 00488b65 / 00488c25 writes the start value immediately. The thread's
 // epilogue advances it after all instructions for this tick have run.
 case 91:case 92:{int n=int(a[0]);if(n<0||n>=8){fail(i.op);break;}float from=a[4],to=a[5],ta=a[6],tb=a[7];c.interpolationTarget[n]=int(i.args[1]);set(c,c.interpolationTarget[n],from,true);begin(c.interpolation[n],int(a[2]),int(a[3]),&from,&to,1,i.op==92?&ta:nullptr,i.op==92?&tb:nullptr);break;}
 case 300:case 301:{int n=allocateEnemy(c.entity,float(a[1])+(i.op==300?status.bx:0),float(a[2])+(i.op==300?status.by:0),int(a[3]));if(n>=0){thread(int(a[0]),n);enemyBirth(n);}else fail(i.op);break;}
 case 302:bossBank=enemyBank(int(a[0]));break;
 case 303:case 306:animation(int(a[0]),int(a[1]));if(int(a[0])==0){enemy().currentAnimation=int(a[1]);if(i.op==306){flags|=0x100000;enemy().baseAnimation=int(a[1]);enemy().animationDirection=0;}}break;
 case 313:animation(int(a[0]),enemy().baseAnimation+5);break;
 case 316:animation(int(a[0]),a[1]<0?enemy().baseAnimation:enemy().baseAnimation+int(a[1])+5);break;
 case 317:if(a[0]>=0&&a[0]<24)signal(bossAnims[int(a[0])],int(a[1]));break;
 case 307:{int n=create(enemyBank(int(a[0])),int(a[1]),320+status.bx,16+status.by);if(int(a[0])==1&&int(a[1])==54)bossActor=n;else if(int(a[0])==1&&int(a[1])==55)chargeEffect=n;break;}
 case 315:case 320:case 322:case 323:case 328:case 329:case 330:case 332:case 336:enemyAnimationInstruction(i.op,a);break;
 case 319:{int slot=int(a[0]);if(slot>=0&&slot<24&&bossAnims[slot]>=0)vms[bossAnims[slot]].rot=a[1];break;}
 case 318:animation(0,enemy().baseAnimation);flags&=~0x100000;enemy().animationDirection=0;enemy().currentAnimation=enemy().baseAnimation;break;
 case 401:{enemy().curves[0].active=false;if(a[0]<1){enemyPosition.active=false;break;}enemyLinearMode();float old[2]{enemy().absoluteX,enemy().absoluteY},target[2]{a[2]>-999999?float(a[2]):enemy().absoluteX,a[3]>-999999?float(a[3]):enemy().absoluteY};begin(enemyPosition,int(a[0]),int(a[1]),old,target,2);break;}
 case 400:if(c.entity){enemyLinearMode();if(a[0]>-999999)enemy().absoluteX=a[0];if(a[1]>-999999)enemy().absoluteY=a[1];status.bx=enemy().absoluteX+enemy().rx;status.by=enemy().absoluteY+enemy().ry;enemyConstrainPosition();}break;
 // 00421e40 -> 0042ba60 normalizes assigned PosVel angles before interpolation.
 case 404:enemyLinearMode();if(a[0]>-999999)moveAngle=normalizeAngle(float(a[0]));if(a[1]>-999999)moveSpeed=a[1];break;
 // 00421e40 case0x17 writes separate angle/speed interpolators. Their modes
 // persist after completion and are reused by directional movement (412).
 case 405:{auto&e=enemy();moveTrack.active=false;if(a[0]>=1)enemyLinearMode();if(a[0]<1){e.angleTween.active=e.speedTween.active=false;break;}int mode=int(a[1]);float from[2]{moveAngle,moveSpeed},to[2]{a[2]<=-999999?(mode==7?0:moveAngle):float(a[2]),a[3]<=-999999?(mode==7?0:moveSpeed):float(a[3])};if(mode!=7&&std::abs(from[0]-to[0])>=pi){if(to[0]<=from[0])to[0]+=tau;else from[0]+=tau;}begin(e.angleTween,int(a[0]),mode,from,to,1);begin(e.speedTween,int(a[0]),mode,from+1,to+1,1);break;}
 case 412:{enemyLinearMode(); // EXE 00423*: directional movement uses deterministic TH RNG and arena bounds.
  // This opcode reads 004c9d10 = 0.25 (not clamp helper 004c9d4c = 0.5).
  float r=float(random32())*(2.f/4294967296.f)-1,angle=r*pi*.25f;
  // Constructor 0041EE00 zeroes the movement rectangle; ec_0101 does not set opcode 504.
  // Branches and the +/-0.05 vertical exclusion are transcribed from EXE 00421E40 case 0x1a.
  auto&bounds=enemy().bounds;
  if(status.bx<bounds[0]-bounds[2]*.25f)angle=r*pi/3;else if(status.bx>bounds[0]+bounds[2]*.25f)angle=normalizeAngle(r*pi/3+pi);
  else if(status.px<=status.bx){if(random16()%3!=0)angle+=pi;}
  else if(random16()%3==0)angle+=pi;
  if(status.by<bounds[1]-bounds[3]*.25f)angle=std::abs(angle);else if(status.by>bounds[1]+bounds[3]*.25f)angle=-std::abs(angle);
  if(std::abs(angle+pi/2)<.05f)angle=angle>=-pi/2?-pi/2+.05f:-pi/2-.05f;
  else if(std::abs(angle-pi/2)<.05f)angle=angle>=pi/2?pi/2+.05f:pi/2-.05f;
  // 00424120 writes the requested interpolation mode to Angle twice;
  // Speed keeps its previous mode (initially linear), not the argument mode.
  moveTrack.active=false;moveAngle=angle;moveSpeed=a[2];float speed=float(a[2]),zero=0;auto&e=enemy();int speedMode=e.speedTween.mode;
  begin(e.angleTween,int(a[0]),int(a[1]),&angle,&angle,1);begin(e.speedTween,int(a[0]),speedMode,&speed,&zero,1);break;}
 case 420:case 421:case 422:case 423:case 425:case 426:case 427:enemyMovementInstruction(i.op,a);break;
 case 800:{for(int n=0;n<int(enemies.size());n++)if(enemies[n].alive&&enemies[n].id==int(a[0])&&int(a[0])){for(auto&other:threads)if(other.c.entity==n)other.alive=false;thread(int(a[1]),n);break;}break;}
 case 801:{for(auto&e:enemies)if(e.alive&&e.id==int(a[2])&&int(a[2])){set(c,int(i.args[0]),e.x+e.rx,true);set(c,int(i.args[1]),e.y+e.ry,true);break;}break;}
 case 436:{enemy().curves[0].active=false;if(a[0]<1){enemyPosition.active=false;break;}enemyLinearMode();float old[2]{status.bx,status.by},target[2]{status.bx+float(a[2]),status.by+float(a[3])};begin(enemyPosition,int(a[0]),int(a[1]),old,target,2);break;}
 case 440:enemyLinearMode();if(a[0]>-999999)moveAngle=normalizeAngle(float(a[0]));enemy().angleTween.active=false;break;
 case 444:enemyLinearMode();if(a[0]>-999999)moveSpeed=a[0];enemy().speedTween.active=false;break;
 case 441:{if(a[0]>=1)enemyLinearMode();if(a[0]<1){enemy().angleTween.active=false;break;}float from=moveAngle,to=a[2]<=-999999?moveAngle:float(a[2]);if(int(a[1])!=7&&std::abs(from-to)>=pi){if(to<=from)to+=tau;else from+=tau;}begin(enemy().angleTween,int(a[0]),int(a[1]),&from,&to,1);break;}
 case 445:{if(a[0]>=1)enemyLinearMode();if(a[0]<1){enemy().speedTween.active=false;break;}float to=a[2]<=-999999?moveSpeed:float(a[2]);begin(enemy().speedTween,int(a[0]),int(a[1]),&moveSpeed,&to,1);break;}
 case 526:enemy().bulletNoSpawnRadius=float(a[0])*float(a[0]);break;
 case 544:flags=(flags&~0x8000000)|((int(a[0])&1)<<27);break;
 case 552:enemy().animationLayer=int(a[0]);break;
 case 553:enemy().deathAnimation=int(a[0]);break; // EnemyInf +4094
 case 556:enemy().deathCallback=int(a[0]);break;
 case 564:enemy().rotation=a[0];break;
 case 565:enemy().damageMultiplier=a[0];break;
 case 536:set(c,int(i.args[0]),a[1],true);break;
 case 555:{int found=0;for(auto&e:enemies)if(e.alive&&e.id==int(a[1])&&e.id)found=1;set(c,int(i.args[0]),found);break;}
 case 535:set(c,int(i.args[0]),a[1]);break; // 004624e0 / 004650c0 set DAT_004e46fc to zero.
 case 543:spellHideCircle();break;
 case 542:spellFlags|=8;break; // SpellMgr survival flag, 00421e40 case51.
 case 567:spellFlags=(spellFlags&~0x100)|((int(a[0])&1)<<8);break; // 0041dfd0.
 case 637:enemyCallback(int(a[0]));break;
 case 632:enemy().callback=int(a[0]);enemy().callbackFrame=0;break;
 case 500:enemy().hurt[0]=a[0];enemy().hurt[1]=a[1];break;
 case 501:enemy().contact[0]=a[0];enemy().contact[1]=a[1];break;
 case 505:flags&=~0x20000;break;
 case 504:for(int k=0;k<4;k++)enemy().bounds[k]=a[k];flags|=0x20000;break;
 case 502:flags|=int(a[0]);break;
 case 503:flags&=~int(a[0]);break;
 case 511:status.hp=enemy().maxHp=enemy().phaseHp=int(a[0]);enemy().phaseFloor=0;enemy().spellDamagePool=int(a[0])*7;if(flags&0x800000)flags|=0x40000000;break;
 case 512:{auto&e=enemy();if(a[0]>=0){int slot=int(a[0]);if(slot>=16){fail(512);break;}e.bossSlot=slot;bossSlots[slot]=c.entity;if(slot==0)primaryEnemy=c.entity;flags|=0x800000;}else{if(e.bossSlot>=0&&bossSlots[e.bossSlot]==c.entity)bossSlots[e.bossSlot]=-1;e.bossSlot=-1;flags&=~0x800000;}break;}
 case 506:std::fill(std::begin(enemy().extraDrops),std::end(enemy().extraDrops),0);break;
 case 507:{int type=int(a[0]);if(type==0)enemy().dropItem=int(a[1]);else if(type>=1&&type<=15)enemy().extraDrops[type-1]=int(a[1]);else fail(507);break;}
 case 508:enemy().dropSpread[0]=float(a[0]);enemy().dropSpread[1]=float(a[1]);break;
 case 509:dropEnemyItems();break;
 case 510:enemy().dropItem=int(a[0]);break; // 00428ed0, EnemyInf+4034
 case 515:enemySetInvulnerability(int(a[0]));break;
 case 513:enemyResetTimer();break;
 case 514:{int slot=int(a[0]);if(slot<0||slot>=8){fail(514);break;}auto&v=enemy().interrupts[slot];v.hp=int(a[1]);if(v.hp>=0){v.time=int(a[2]);v.death=v.escape=int(a[3]);v.keepTime=false;}break;}
 case 521:{int slot=int(a[0]);if(slot<0||slot>=8){fail(521);break;}enemy().interrupts[slot].escape=int(a[1]);break;}
 case 547:gameTimeScale=enemy().savedGameTimeScale=float(a[0]);break; // 00421e40 case 0x56, DAT_004e40b0
 case 522:spellStart(int(a[0]),int(a[1]),int(a[3]));break;
 case 523:spellEnd();break;
 case 568:enemy().spellFlags=(enemy().spellFlags&~1)|(int(a[0])&1);break;
 case 525:clearMinorEnemies();break;
 case 524:break;
 case 545:clearLasersWithItems();break;
 case 517:native_screen_shake::start(int(a[0]),int(a[1]),int(a[2]));break; // 00421e40 -> type1 owner, priority20.
 case 700:case 701:case 702:case 703:case 704:case 705:case 706:case 707:case 708:case 709:case 710:case 711:laserInstruction(i.op,a);break;
 case 712:{float angle=bossAnims[0]>=0?vms[bossAnims[0]].rot:0;for(auto*p:physicalBullets()){auto&b=*p;if(b.alive&&!b.cancelInhibit&&skillCameraRectHit(b.x,b.y,b.w*b.bulletScale,status.bx,status.by,a[0]*.5f,a[1]*.5f,angle)&&skillCameraRectHit(b.x,b.y,b.w*b.bulletScale,0,224,192,224,0))cancelBullet(b,false,1);}skillCancelEnemiesRect(status.bx,status.by,a[0]*.5f,a[1]*.5f,angle,1);break;}
 case 613:for(auto*b:physicalBullets())cancelBullet(*b);cancelAllLasers(false);break;
 case 615:case 616:case 635:case 636:{int mode=(i.op==615||i.op==635)?1:0;clearBullets(a[0],mode,i.op>=635);skillCancelLasersCircle(status.bx,status.by,a[0],true,mode);break;}
 case 516:soundRequestAt(int(a[0]),status.bx);break; // 004253cb: XMM2 = EnemyInf+44.
 case 518:story::request(int(a[0]));break;
 case 519:if(story::busy()){--c.ip;return;}break;
 case 540:break;
 case 600:case 601:case 602:case 603:case 604:case 605:case 606:case 607:case 608:case 609:case 610:case 611:case 612:case 614:case 626:case 627:case 628:case 640:case 641:bulletInstruction(i.op,a);break;
 case 623:set(c,int(i.args[0]),float(std::atan2(double(skillAimY()-float(a[2])),double(skillAimX()-float(a[1])))),true);break;
 case 1004:++previewCaptureSerial;++previewCaptureCount;break; // 00421e40 case A8 requests the best-shot render, independently of clear.
 case 1005:ui.score=nativeScoreAdd(ui.score,10000);recordClear();if(story::enabled){progress::completeStory(state.page,requestedStoryMode==2);if(state.page==0){story::requestCompletion(3);break;}}uiOpen(3);break;
 case 1006:uiOpen(2);break;
 default:fail(i.op);t.alive=false;return;
 }
 if(failedOp){t.alive=false;return;}
 }
 if(budget<=0){fail(999);t.alive=false;}
}
// 00487540 -> 00488e0b/00488e1c: the script clock advances before its
// eight interpolation slots, after this tick's instruction execution.
static void runThread(Thread&t,float clockDelta=gameTimeScale){
 run(t);if(!t.alive)return;t.c.time+=clockDelta;
 for(int k=0;k<8;k++)if(t.c.interpolation[k].active){float v=var(t.c,t.c.interpolationTarget[k],true);advance(t.c.interpolation[k],&v,1);set(t.c,t.c.interpolationTarget[k],v,true);}
}
// 0041e270 chooses the default death ANM after the newborn's first ECL tick.
static void finishEnemyCreation(){auto&e=enemy();if(e.creationInitialized)return;e.creationInitialized=true;if(e.deathAnimation!=0)return;e.deathAnimation=35;e.deathAnimationBank=1;
 if(e.bank==11)switch(e.currentAnimation){case 5:case 25:case 53:case 79:e.deathAnimation=31;break;case 10:case 56:case 83:e.deathAnimation=39;break;case 15:case 91:e.deathAnimation=43;break;case 30:e.deathAnimation=49;break;case 35:e.deathAnimation=48;break;case 40:e.deathAnimation=47;break;}
}
// 004215f0 performs death effects/callbacks without unlinking the entity.
// Cancellation paths defer its destructor to Enemy manager priority26.
static void enemyDeathEffects(int n){auto&e=enemies[n];if(!e.alive)return;int saved=currentEnemy;saveEnemy();useEnemy(n);
 if(e.deathAnimation>=0){int vm=create(enemyBank(e.deathAnimationBank),e.deathAnimation,320+status.bx,16+status.by);if(vm>=0){float dx=status.bx-e.lastHitX,dy=status.by-e.lastHitY;vms[vm].rot=dx*dx+dy*dy>=.04000000283122063f?std::atan2(dy,dx):-pi/2;vms[vm].layer=3;}}dropEnemyItems();if(e.deathCallback>=0){int sub=e.deathCallback;e.deathCallback=-1;for(auto&t:threads)if(t.c.entity==n)t.alive=false;int k=thread(sub,n);if(k>=0)runThread(threads[k]);}
 saveEnemy();useEnemy(enemies[saved].alive?saved:primaryEnemy);
}
static void destroyEnemy(int n,bool death){auto&e=enemies[n];if(!e.alive)return;int saved=currentEnemy;saveEnemy();if(death)enemyDeathEffects(n);useEnemy(n);
 for(int vm:e.anims)kill(vm);kill(e.actor);kill(e.charge);for(auto&t:threads)if(t.c.entity==n)t.alive=false;if(e.bossSlot>=0&&bossSlots[e.bossSlot]==n)bossSlots[e.bossSlot]=-1;e.alive=false;unlinkEnemy(n);e.mainThread=-1;useEnemy(enemies[saved].alive?saved:primaryEnemy);
}
// 00489040 caches next before each thread; 15/16 insert after main.
// New async work therefore starts on a later entity tick, not in array order.
static bool updateEnemyEcl(int n){
 if(enemies[n].eclEnded||enemies[n].mainThread<0)return false;
 // 00421359/00489040 retain the entry delta across all ECL threads,
 // including when instruction 547 changes the global time scale.
 const float clockDelta=gameTimeScale;
 for(int k=enemies[n].mainThread;k>=0;){auto&t=threads[k];int next=t.next;bool main=t.asyncId==-2;
  if(t.alive&&t.c.entity==n){runThread(t,clockDelta);saveEnemy();if(!enemies[n].alive)return false;}
  if(!t.alive){if(main){enemies[n].eclEnded=true;return false;}unlinkThread(k);}k=next;
 }return true;
}
// 0041f3b0/004040d0: interpolated targets become float velocity before position addition.
// 004070e0 uses x87 fsincos, multiplies by speed, then stores Float32.
// Rounding sin/cos before multiplication can cross the PosVel floor boundary
// (native Day7 Scene1 input619: y=-0.50, previously web y=-0.49).
static bool updateEnemyMovement(){auto&e=enemy();float oldX=status.bx,oldY=status.by;float m[2]{moveAngle,moveSpeed};advance(moveTrack,m,2);moveAngle=m[0];moveSpeed=m[1];advance(e.angleTween,&moveAngle,1);moveAngle=normalizeAngle(moveAngle);advance(e.speedTween,&moveSpeed,1);float pos[2]{e.absoluteX,e.absoluteY};bool positionActive=enemyPosition.active;advance(enemyPosition,pos,2);float dx=positionActive?pos[0]-e.absoluteX:float(std::cos(double(moveAngle))*double(moveSpeed))*gameTimeScale,dy=positionActive?pos[1]-e.absoluteY:float(std::sin(double(moveAngle))*double(moveSpeed))*gameTimeScale;e.absoluteX+=dx;e.absoluteY+=dy;status.bx=e.absoluteX+e.rx;status.by=e.absoluteY+e.ry;
 enemyAdvancedMotion(oldX,oldY);enemyAnimationTick(e.animationVx,e.animationVy);
 // 0041f919 refreshes cached dimensions only while the ANM handle resolves.
  if(bossAnims[0]>=0&&vms[bossAnims[0]].alive){auto&v=vms[bossAnims[0]];int sprite=v.spriteOverride>=0?v.spriteOverride:v.sprite;for(auto&s:banks[v.bank].sprites)if(s.id==sprite){e.cullWidth=std::abs(s.h*v.sy);e.cullHeight=std::abs(s.w*v.sx);break;}}float halfW=e.cullWidth*.5f,halfH=e.cullHeight*.5f;
 bool outsideX=status.bx+halfW<-192||status.bx-halfW>192,outsideY=status.by+halfH<0||status.by-halfH>448;bool remove=(flags&0x10000)&&((outsideX&&!(flags&4))||(!outsideX&&outsideY&&!(flags&8)));if(!outsideX&&!outsideY)flags|=0x10000;
 saveEnemy();return !remove;}
#include "EnemyCombat.hpp"
// EnemyInf 00421310 guards its complete tick with +52f0 bit0x40000.
// Native manager 0041ecd0 clears that bit only AFTER visiting each node.
static bool tickEnemy(int n){
 useEnemy(n);auto&e=enemy();EnemyTimeScope localTime(e);if(flags&0x40000)return true;flags|=0x40000;saveEnemy();
 if(!updateEnemyMovement()||!updateEnemyEcl(n))return false;
 if(e.callback){enemyCallback(e.callback);++e.callbackFrame;saveEnemy();}
 if(!updateEnemyCombatOne(n))return false;
 enemyAnimationPosition();enemyAdvanceClocks(e);saveEnemy();return true;
}
static void enemyBirth(int n){
 int saved=currentEnemy;saveEnemy();tickEnemy(n);
 if(enemies[n].alive){useEnemy(n);finishEnemyCreation();saveEnemy();linkEnemy(n);}
 useEnemy(enemies[saved].alive?saved:primaryEnemy);
}
static void updateEnemyManager(){
 saveEnemy();for(int n=enemyHead;n>=0;){auto&e=enemies[n];int next=e.next;
  if(e.alive){if((e.flags&0x2000000)||!tickEnemy(n))destroyEnemy(n,false);else if(e.alive){useEnemy(n);flags&=~0x40000;saveEnemy();}}
  n=next;
 }useEnemy(primaryEnemy);status.pc=threads[2].c.ip;
}
#include "StageBackground.hpp"
static void frontHudInit(){for(auto&h:bossHuds)h=BossHud{};for(int&n:countdownRoots)n=-1;countdownSeconds=-1;}
// Front0042d260: whole-second changes interrupt ascii.anm2/3.
// Labels8/9 own the original color and eight-frame scale animation.
static void countdownTick(){
 bool visible=startTimer>=0&&status.phase!=3;
 for(int k=0;k<2;k++){if(countdownRoots[k]<0)countdownRoots[k]=create(3,2+k);if(countdownRoots[k]>=0){vms[countdownRoots[k]].flag316=visible;vms[countdownRoots[k]].hires=false;}}
 if(!visible)return;
 int seconds=std::min(status.time/60,99),label=0;
 if(seconds<countdownSeconds){if(seconds<5){label=9;soundRequest(12);}else if(seconds<10){label=8;soundRequest(11);}}
 else if(seconds>countdownSeconds)label=7;
 for(int k=0;k<2;k++)if(countdownRoots[k]>=0){if(label)signalNowSingle(countdownRoots[k],label);vms[countdownRoots[k]].sprite=239+(k?seconds%10:seconds/10);}
 countdownSeconds=seconds;
}
// 0042d260: two displayed boss slots (slot 2 is script targeting only),
// seven ANM VMs each, .025/frame refill, and 80/96px proximity hysteresis.
static void frontHudTick(){for(int slot=0;slot<2;slot++){auto&h=bossHuds[slot];int id=bossSlots[slot];bool visible=id>=0&&enemies[id].alive&&enemies[id].hp<100000&&!(enemies[id].flags&0x31)&&enemies[id].invulnerability<=0;
 if(!visible){kill(h.root);for(int n:h.fixed)kill(n);for(int n:h.phase)kill(n);h.root=-1;for(int&n:h.fixed)n=-1;for(int&n:h.phase)n=-1;if(id<0)h.smooth=0;continue;}
 auto&e=enemies[id];float target=std::clamp(e.hp/float(std::max(1,e.maxHp)),0.f,1.f);h.smooth=std::min(target,h.smooth+.025f);
 if(h.root<0){h.root=create(8,223);h.fixed[0]=create(8,224);h.fixed[1]=create(8,225);for(int&n:h.phase){n=create(8,226);if(n>=0)vms[n].visible=false;}}
 if(h.root>=0)vms[h.root].rx=-tau*h.smooth;
 for(int n:{h.root,h.fixed[0],h.fixed[1]})if(n>=0){vms[n].offsetX=640+2*(e.x+e.rx);vms[n].offsetY=32+2*(e.y+e.ry);}
 float dx=e.x+e.rx-status.px,dy=e.y+e.ry-status.py,dist=dx*dx+dy*dy;bool near=h.near?dist<9216.f:dist<6400.f;
 if(near!=h.near){for(int n:{h.root,h.fixed[0],h.fixed[1],h.phase[0],h.phase[1],h.phase[2],h.phase[3]})signal(n,near?3:2);h.near=near;}
 }}
#include "StageReplayIntegration.hpp"
#include "StageTransition.hpp"
static void start(bool retry){if(nextScenePending&&!retry){startNextScene();return;}++previewRunSerial;previewCaptureCount=0;native_screen_shake::clear();bool nextAttempt=nextAttemptPending;nextAttemptPending=false;nextScenePending=nextSceneTransition=false;backgroundDiscardTransition();gameTimeScale=1.f;if(!replay::playback())++attempts;ui=UIState{};state.unknown=0;state.lastUnknown=0;status=Status{};status.active=1;status.phase=1;input=0;shotClock=-1;playerFocusClock.set();playerFireClock.set();playerShotClock.set(-1);stageMenuClock.set();startTimer=-1;resetDeathClock();failedOp=0;mainRngCalls=0;replayPrepare(retry);hudScore=ui.score;hudScoreStep=0;hudHighScore=std::max(highScore,hudScore);clearAwarded=false;flags=3;bossBank=12;bullets.clear();freeBulletSlots.clear();for(int n=0;n<2000;n++)freeBulletSlots.push_back(n);cancelledItemCount=0;lasers.clear();reflectedLasers.clear();shots.clear();for(auto&t:threads)t=Thread{};story::reset();screen_transition::clearWorldPreserving();pageRoots.clear();bgRoot=logoRoot=versionRoot=-1;stdIp=stdTime=0;bgClear=0xff000000;cameraEffect=cameraEffectAge=0;cameraOffset=targetOffset=Vec{};camera={};direction={0,0,1};up={0,1,0};cameraTrack=directionTrack=fogTrack=fogRangeTrack=moveTrack=enemyPosition=Track{};deathSub=stage_data::deathSub;escapeSub=stage_data::escapeSub;moveAngle=moveSpeed=0;
 for(int&i:bossAnims)i=-1;bossActor=chargeEffect=-1;frontHudInit();bgAnims.resize(stage_data::bgObjects.size());for(size_t k=0;k<bgAnims.size();k++){bgAnims[k]=spawn(7,stage_data::bgObjects[k].script,-1,false,3);if(bgAnims[k]>=0)vms[bgAnims[k]].visible=false;}focusVM=-1;player=create(13,0,320,416,3);playerDirection=0;spawn(8,0);state.screen=11;state.screenFrame=0;int track=native_data::scenes[sceneOrdinal()].track;progress::hearMusic(track);if(!nextAttempt||state.track!=track){state.track=track;++state.audioSerial;}for(int&v:bgOverlay)v=-1;resetEnemies();resetItems();resetDamageAreas();spellReset();skillInit();story::configure(requestedStoryMode!=0&&!replay::playback(),state.page,retry?1:0,requestedStoryMode==2);replayActivate();thread(stage_data::mainSub,0);frontHudInit();enemyBirth(0);useEnemy(primaryEnemy);sceneTitleStart(requestedStoryMode==2&&!replay::playback());screen_transition::finishLoading();}
static void exit(bool replayList){replayRestoreEquipment();if(replay::playback())replay::clear();native_screen_shake::clear();story::reset();progress::titleCreated();nextAttemptPending=nextScenePending=nextSceneTransition=false;backgroundDiscardTransition();gameTimeScale=1.f;status.active=0;screen_transition::discard();for(int k=0;k<used;k++)if(vms[k].bank!=18)vms[k].alive=false;story::reset();screen_transition::clearWorldPreserving();pageRoots.clear();bgRoot=logoRoot=versionRoot=-1;selectorBackground();state.screen=2;if(replayList)enterPage(4,0);else enterPage(9,1,true);state.track=0;++state.audioSerial;}
static void syncBulletPosition(Projectile&b){if(b.vm>=0){vms[b.vm].offsetX=320+b.x;vms[b.vm].offsetY=16+b.y;}}
// 004131a0: normal state-1 bullets test immediately. Only the appearing
// state-2 branch requires eight completed manager ticks (+13c4).
// 0044e880 returns outer Graze even in native player states2/4;
// only the inner Hit branch checks whether the player can be hit.
static bool bulletContact(Projectile&b){
 float dx=b.x-status.px,dy=b.y-status.py,d2=dx*dx+dy*dy,r=b.w*b.bulletScale,pr=stage_data::hitRadius;
 if(d2<pr*pr+r*r){if(playerControlActive()&&!testInvulnerable&&!ui.invulnerable){if(!skillOnHit()){playerDie();}if(!b.cancelInhibit)cancelBullet(b,true);return true;}}
 else if(!b.grazed&&d2<(std::max(r/2.5f,40.f)+pr)*(std::max(r/2.5f,40.f)+pr)+r*r){b.grazed=true;grazeItem(b.x,b.y);}
 return false;
}
// Native manager caches the next active node before updating the current
// one. Head-inserted children wait until the next pass, and freed slots are
// available immediately to later bullets in this pass (00413550/00413410).
static void updateProjectile(Projectile&b){
 b.age=b.clock.current;

 if(!b.alive){if(b.dyingMove){b.x+=b.vx*gameTimeScale*.5f;b.y+=b.vy*gameTimeScale*.5f;syncBulletPosition(b);}if(!(b.transformFlags&0x100)&&b.offscreenGrace<=0&&bulletOutside(b)){kill(b.vm);return;}if(b.offscreenGrace>0)--b.offscreenGrace;if(!(b.transformFlags&0x4000000))tickVM(b.vm);b.clock.step();return;}
 if(b.transformFlags&0x400000){advance(b.bulletScaleTrack,&b.bulletScale,1);if(!b.bulletScaleTrack.active)b.transformFlags&=~0x400000u;if(b.vm>=0)vms[b.vm].scale2X=vms[b.vm].scale2Y=b.bulletScale;}
 if(b.appearing){
  // State2 moves half velocity before possibly entering state1 this tick.
  b.x+=b.vx*gameTimeScale*.5f;b.y+=b.vy*gameTimeScale*.5f;
  bool hit=b.age>=8&&bulletContact(b);
  if(!hit&&b.vm>=0&&vms[b.vm].ivars[0]!=0)b.appearing=false;
 }
 if(b.alive&&!b.appearing){stepTransforms(b);/* 00412a70 finishes state1 movement/contact even when a transform cancels it. */if(!(b.transformFlags&0x4000000)){b.x+=b.vx*gameTimeScale;b.y+=b.vy*gameTimeScale;bulletContact(b);}}
 if(!(b.transformFlags&0x100)&&b.offscreenGrace<=0&&bulletOutside(b)){b.alive=false;kill(b.vm);return;}
 if(b.offscreenGrace>0)--b.offscreenGrace;
 if(b.cancelInhibit)--b.cancelInhibit;

 syncBulletPosition(b);if(!(b.transformFlags&0x4000000))tickVM(b.vm);if(b.vm<0||!vms[b.vm].alive)b.alive=false;b.clock.step();

}
static void updateProjectiles(){
 for(auto&b:bullets)b.drawQueued=false;
 for(size_t index=bullets.size();index-->0;){
  updateProjectile(bullets[index]);auto&b=bullets[index];
  if(b.vm<0||!vms[b.vm].alive){if(b.poolSlot>=0)freeBulletSlots.push_back(b.poolSlot);bullets.erase(bullets.begin()+index);}
  else b.drawQueued=!(b.transformFlags&0x4000000);
 }
 status.bullets=std::count_if(bullets.begin(),bullets.end(),[](auto&b){return b.alive;});
}
// 0044d540 -> 00451130 -> 00451500: shot positions advance in the
// Player callback. Their handles belong to the later world ANM pass.
// 00451230 tests the previous ANM quad, before updating its owner offset.
// 0047e1d0 uses the axis-aligned helper for modes 0/2/3, rotated for 1.
static bool playerShotQuadInside(const VM&v){
 const Sprite*sp=nullptr;int sprite=v.spriteOverride>=0?v.spriteOverride:v.sprite;
 for(auto&candidate:banks[v.bank].sprites)if(candidate.id==sprite){sp=&candidate;break;}
 if(!sp)return true;
 float factor=(v.hires||v.resolution==2)?.5f:1.f;
 float sx=v.sx*v.scale2X,sy=v.sy*v.scale2Y,w=sp->w*factor*sx,h=sp->h*factor*sy;
 float x=(v.x+v.offsetX+v.motionX)*factor,y=(v.y+v.offsetY+v.motionY)*factor;
 float cx=(v.anchorX==0?0:v.anchorX==1?w*.5f:-w*.5f)-v.pivotX*factor*sx;
 float cy=(v.anchorY==0?0:v.anchorY==1?h*.5f:-h*.5f)-v.pivotY*factor*sy;
 float angle=v.renderMode==1?v.rot:0,co=float(std::cos(double(angle))),si=float(std::sin(double(angle)));
 for(int a:{-1,1})for(int b:{-1,1}){float qx=cx+a*w*.5f,qy=cy+b*h*.5f;
  float px=x+qx*co-qy*si,py=y+qx*si+qy*co;
  if(px>128&&px<512&&py>16&&py<464)return true;
 }
 return false;
}
static void updatePlayerShots(){
 // 00451950 leaves state2 shots moving at one eighth speed until ANM ends.
 for(auto&s:shots){if(!s.alive&&!s.dyingMove)continue;bool outside=s.vm<0||!vms[s.vm].alive||(s.age>=10&&!playerShotQuadInside(vms[s.vm]));s.clock.step();s.age=s.clock.current;float distance=s.speed*gameTimeScale;s.x+=float(std::cos(double(s.angle))*double(distance));s.y+=float(std::sin(double(s.angle))*double(distance));
  // PlayerShot's 00451230 calls PosVel 004040d0, including its hundredth
  // pixel floor after every movement, before copying the damage-area center.
  s.x=std::floor(s.x*100.f)/100.f;s.y=std::floor(s.y*100.f)/100.f;
  if(s.vm>=0){vms[s.vm].offsetX=320+s.x;vms[s.vm].offsetY=16+s.y;}
  if(outside){s.alive=false;s.dyingMove=false;kill(s.vm);}
 }
 shots.erase(std::remove_if(shots.begin(),shots.end(),[](auto&s){return !s.alive&&!s.dyingMove;}),shots.end());status.shots=std::count_if(shots.begin(),shots.end(),[](auto&s){return s.alive;});
}
static void updatePlayerAnimation(){
 if(player>=0){vms[player].offsetX=320+status.px;vms[player].offsetY=16+status.py;tickVM(player);}
}
// 0044cb40: effect.anm 16 (or 18 for the miniature-mallet secondary)
// creates its counter-rotating child; interrupt 1 performs the eight-frame exit.
static bool playerHasEnemies(){return std::any_of(enemies.begin(),enemies.end(),[](const Enemy&e){return e.alive;});}
#include "HostInput.hpp"
static bool playerFocus(){return (input&64)&&playerControlActive()&&playerFocusClock.current>=4&&playerHasEnemies()&&!skillMoveLocked();}
static void focusTick(){
 bool wanted=playerFocus()||(hostAlwaysHitbox&&playerControlActive());
 if(wanted){if(focusVM<0)focusVM=create(10,runSecondaryEnabled&&state.secondaryId==4?18:16);if(focusVM>=0){vms[focusVM].offsetX=320+status.px;vms[focusVM].offsetY=16+status.py;vms[focusVM].layer=14;}}
 else if(focusVM>=0){signal(focusVM,1);focusVM=-1;}
}
static void tick(u32 pressed){if(!status.active)return;if(pressed&512){start(true);return;}compact();skillHudTick(pressed);tickVMs(0,1.f,2);bool uiBlocked=uiTick(pressed);achievement_ui::tick();if(uiBlocked){if(status.active)hudScoreTick();return;}story::tick(pressed,input,status.phase==2);int storyEvent=story::takeEvent();if(storyEvent==1){progress::enqueueHint(3);progress::enqueueHint(2);progress::enqueueHint(1);tutorialComplete=progress::tutorialDone();exit();return;}if(storyEvent==2||storyEvent==4){uiOpen(3);return;}if(storyEvent==3){skillHudStop();skillHudBegin();}if(story::blocked())return;if((pressed&256)&&playerControlActive()&&stageMenuClock.current>44){uiOpen(1);return;}// Stage callback 0x0f starts Main at transition CTimer 30, before Player 0x17.
 if(nextSceneTransition){if(nextSceneClock.current>=30)finishNextScene();else nextSceneClock.step();}
 // Replay callback priority16 supplies gameplay input after live pause handling.
 // 004549a0 returns 1 after the EOF marker opens 00448490. Priority17+
 // callbacks still finish this invocation; ItemMgr29 can collect points.
 if(!nextSceneTransition&&!replay::tick(input))uiOpen(9);
 ++status.frame;++state.screenFrame;stageMenuClock.step();hudScoreTick();
 if(focusVM>=0&&!(input&64)&&!hostAlwaysHitbox){signal(focusVM,1);focusVM=-1;}
 // Ascending native priority: skill HUD 7, UI ANM 9, STD 0x11, Skill 0x16, Player
 // 0x17, Enemy 0x1a, Laser 0x1b, Bullet 0x1c, Item 0x1d, Front 0x21, World ANM 0x22.
 backgroundTick();native_screen_shake::tick();updateItemScores();skillTick();if(playerControlActive()){
 if(status.phase==3||status.phase==4)++deadClock;
 // 0044e3d0 skips Player23 at DT<=0; Enemy26 retains its own time scope.
 if(gameTimeScale>0){
 // 00432fd0 enables Player in state 1 at y=400; state 0 is respawn only.
 bool focus=playerFocus();if(!skillMovePlayer()&&!skillMoveLocked()){
  // 0044cb40 selects UL, DL, UR, DR before single D/U/L/R.
  // Opposing held bits in native replays do not cancel arithmetically.
  int dx=0,dy=0;if((input&17)==17){dx=-1;dy=-1;}else if((input&18)==18){dx=-1;dy=1;}else if((input&33)==33){dx=1;dy=-1;}else if((input&34)==34){dx=1;dy=1;}else if(input&2)dy=1;else if(input&1)dy=-1;else if(input&16)dx=-1;else if(input&32)dx=1;float speed=focus?(dx&&dy?stage_data::focusDiagonal:stage_data::focusSpeed):(dx&&dy?stage_data::playerDiagonal:stage_data::playerSpeed);
  // 0044cb40 adds truncated DT-scaled integer velocity to 1/128-pixel position.
  int velocity=skillSecondaryEnabled(1)?(focus?(dx&&dy?181:256):(dx&&dy?543:768)):int(speed*128.f),px=int(status.px*128.f)+int(float(dx*velocity)*gameTimeScale),py=int(status.py*128.f)+int(float(dy*velocity)*gameTimeScale);status.px=std::clamp(px,-23552,23552)/128.f;status.py=std::clamp(py,4096,55296)/128.f;
  hostMove(focus,dx);
  if(dx!=playerDirection){int script=dx<0?1:dx>0?3:playerDirection<0?2:4;kill(player);player=create(13,script,0,0,3);playerDirection=dx;}
 }
 // Native Player+0x14 is embedded; only the focus effect uses the world list.
 focusTick();updateDamageAreas();updatePlayerAnimation();
 // 0044d540 increments +6a4/+6b8 after body ANM and before firing.
 playerFocusClock.step();playerFireClock.step();
 if(playerFireClock.current<=19||!playerHasEnemies()||(skillPlayerFlags&10)){shotClock=-1;playerShotClock.set(-1);}else{
  // 00451130 / 00453ea0: emit only when the integer CTimer changes.
  // Releasing Z finishes the current cycle; the wrap subtracts 14 * DT.
  if(shotClock<0)playerShotClock.set((input&4)?0.f:-1.f);
  if(playerShotClock.current>=0){
   if(playerShotClock.current!=playerShotClock.previous){bool subShot=skillSecondaryEnabled(7);auto&pattern=subShot?(focus?stage_data::secondaryFocusShots:stage_data::secondaryNormalShots):(focus?stage_data::focusShots:stage_data::normalShots);auto&sounds=subShot?(focus?stage_data::secondaryFocusSounds:stage_data::secondaryNormalSounds):(focus?stage_data::focusShotSounds:stage_data::normalShotSounds);for(size_t k=0;k<pattern.size();k++){auto&s=pattern[k];if(playerShotClock.current%s.interval==s.delay){int vm=create(13,s.script);if(vm>=0)vms[vm].rot=s.angle;
    // 00450dcc subtracts velocity before the same tick's 00451500 movement.
    // 004070e0 rounds the x87 sin/cos product only after scaling by velocity.
    float distance=s.speed*gameTimeScale,vx=float(std::cos(double(s.angle))*double(distance)),vy=float(std::sin(double(s.angle))*double(distance));
    shots.push_back({vm,0,0,(s.x-vx)+status.px,(s.y-vy)+status.py,s.angle,s.speed,s.w,s.h,s.damage,true});
    // 00450f74: signed SHT+24 sound uses the created shot's X, not Player X.
    if(k<sounds.size()&&sounds[k]>=0)soundRequestAt(sounds[k],status.px+s.x);
   }}}
   if(playerShotClock.current<14)playerShotClock.step();else if(!(input&4))playerShotClock.set(-1);else playerShotClock.step(-14.f*nativeTimerDelta());
  }shotClock=playerShotClock.current;
 }
 updatePlayerShots();deadGameClock.step();}if(!nextSceneTransition)updateEnemyManager();

 }else if(status.phase==2){
  // 0044e3d0 skips Player entirely at DT<=0. Enemy26 still receives its
  // own callback (including per-entity time-stop exemptions).
  if(gameTimeScale>0){
   if(playerDeathBeginTick())return; // native callback return3 stops later owners
   updateDamageAreas();playerDeathTint();updatePlayerAnimation();playerFocusClock.step();playerFireClock.step();updatePlayerShots();
   deadGameClock.step();deadClock=deadGameClock.current;
  }
  if(!nextSceneTransition)updateEnemyManager();
 }else{updateDamageAreas();updatePlayerAnimation();playerFocusClock.step();playerFireClock.step();updatePlayerShots();}

 updateLasers();if(!nextSceneTransition)updateProjectiles();updateItems(status.phase==2?(deadStage==0?4:2):1);spellTick();frontHudTick();countdownTick();tickVMs(0,gameTimeScale,1);
}
// Native owner callbacks: Player draw 0x1c (0044bd00), Laser draw 0x22
// (00438c60), Bullet draw 0x24 (00412490). Bullet size groups are six
// separate lists, appended in manager order (00413550/00413730).
// 00413b30 inserts each newly allocated projectile at the active-list head.
static void collectManualDraws(std::vector<DrawVM>&out){
 std::vector<bool>owned(used,false);
 auto add=[&](int n,float priority){if(n>=0&&n<used){owned[n]=true;if(vms[n].tickDomain==3)out.push_back({n,vms[n].layer,priority});}};
 if(status.active){
  // 0044e3f0 hides only native state2 or Player flag0x80. State4's first
  // twelve ticks keep the reset body visible beside effect20.
  if(player>=0&&player<used)owned[player]=true;
  if(!(status.phase==2&&deadStage==1)&&!(skillPlayerFlags&0x80))add(player,28.f);collectItemDraws(out,owned);
  for(int k=0;k<int(lasers.size());k++){auto&l=lasers[k];auto&b=l.body;
   if(b.vm>=0){owned[b.vm]=true;if(l.kind!=2)vms[b.vm].rot=normalizeAngle(b.angle+pi/2);}
   if(l.kind==2)out.push_back({-1-k,12,34.f});else add(b.vm,34.f);
   if(l.kind==0)add(l.tip,34.f);add(l.orb,34.f);
  }
  for(auto&b:bullets)if(b.vm>=0&&b.vm<used)owned[b.vm]=true;
  if(!nextSceneTransition)for(int group=0;group<6;group++)for(auto it=bullets.rbegin();it!=bullets.rend();++it){auto&b=*it;if(!b.drawQueued||b.sizeGroup!=group)continue;if(b.vm>=0&&vms[b.vm].autoRotate)vms[b.vm].rot=normalizeAngle(b.angle+pi/2);add(b.vm,36.f);}
 }
 // STD overlays remain in their explicit owner layers. Unrecognised manual
 // instances retain their previous layer mapping until their owner is mapped.
 for(int k=0;k<used;k++)if(vms[k].tickDomain==3&&!owned[k])out.push_back({k,vms[k].layer});
}
static void drawManualSpecial(int id){int index=-1-id;if(index>=0&&index<int(lasers.size()))laserOverlayOne(lasers[index]);}
// Original TH143 front.lifebar: segments are placed around the enemy, not in a side HUD.
static void overlay(){if(!status.active)return;skillOverlay();uiHud();drawItemScores();drawSpellBonus();


}
}
