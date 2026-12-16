// TH143 boot/menu reconstruction. Evidence: analysis/boot/00443*.c and 0045f*.c.
// ANM v8 bytes remain unmodified; unsupported instructions are reported.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <cstdio>
#include <vector>
#include <deque>
#include <emscripten/emscripten.h>
#include "NativeTables.hpp"
#include "GameTime.hpp"
using u8=uint8_t;using u32=uint32_t;using i32=int32_t;
static u32 rd(const u8*p){u32 x;std::memcpy(&x,p,4);return x;}
static uint16_t r16(const u8*p){return p[0]|p[1]<<8;}
static float rf(const u8*p){float x;std::memcpy(&x,p,4);return x;}
struct Sprite{int id,entry;float x,y,w,h;};
struct Script{int id;u32 start,end;};
static float anmCamera[3]{},anmDirection[3]{0,0,1};
// DAT_004e4e88..90: STD opcode 2 displacement, copied with the complete
// camera structure by 0040d630. ANM306 accumulates it once per full tick.
static float anmMotion[3]{};
struct Track{bool active=false;int duration=0,mode=0;float elapsed=0;float a[3]{},b[3]{},ta[3]{},tb[3]{};};
struct NativeCurve{bool active=false;int age=0,duration=1;float elapsed=0;float a[3]{},b[3]{},ta[3]{},tb[3]{};};
struct VM{bool alive=true,stopped=false,terminated=false,freezeClock=false;int pendingInterrupt=0,tickDomain=1,tickPrev=-1,tickNext=-1,childPrev=-1,childNext=-1;bool tickRegistered=false,flag315=false;int bank=0,script=0,parent=-1,time=-1,sprite=-1,layer=0,anchorX=0,anchorY=0;u32 start=0,ip=0,end=0,returnIp=0;int returnTime=0;GameClock clock,returnClock;int spriteOverride=-1,bulletType=-1,bulletColor=0;float rx=0,ry=0;float x=0,y=0,z=0,sx=1,sy=1,rot=0,vrot=0,alpha=255,r=255,g=255,b=255;bool hires=false,ignoreSlowdown=false,pointFilter=false;float slowdown=0;int blend=0,textKey=-1,renderMode=0,colorMode=0,segments=0,resolution=0;int rotationOrder=0,wrapU=0,wrapV=0;bool rotateChildPosition=false,autoRotate=false,followMotion=false;float motionX=0,motionY=0,motionZ=0;float pivotX=0,pivotY=0,uvScaleX=1,uvScaleY=1,scale2X=1,scale2Y=1,vrx=0,vry=0;float radius=0,thickness=1,r2=255,g2=255,b2=255,alpha2=255,offsetX=0,offsetY=0;bool visible=true,scriptVisible=true,flag316=true,zWrite=true;int nativeEffect=0,nativeAge=0,nativeOwner=-1,curveStage=0,nativePreviousAge=-1;float nativeElapsed=0;NativeCurve curve;std::vector<float> trail;float vars[4]{},extra[3]{},randomScale=1,randomAngle=3.14159265f,uvX=0,uvY=0,uvOffsetX=0,uvOffsetY=0;int ivars[4]{},intExtra[3]{0,0,65536};Track uvScale,scale2,pos,scale,opacity,color,rotation,rotationX,rotationY,color2,opacity2;};
struct Bank{std::vector<u8> bytes;std::vector<Sprite> sprites;std::vector<Script> scripts;std::vector<VM> templates;int templateUnknown=0,templateLastUnknown=0;};
static Bank banks[32];
// ANM instances are heap-backed in the original. Deque growth preserves VM&
// references while an executing parent spawns child effects.
using VMIndexMap=std::vector<int>;
static std::deque<VM> vms;static int used=0;
static int vmHead[3]{-1,-1,-1},vmTail[3]{-1,-1,-1};
struct DrawVM{int id,layer;float priority=-1;};static std::vector<DrawVM> vmDraw[3];
struct Command{float texture,x0,y0,w0,h0,x,y,w,h,rotation,alpha,r,g,b,blend,layer;};
static std::vector<Command> commands;
// Native owner callbacks (Player/Bullet/Laser) have priorities independent of
// the ANM layer. Keep this sorting metadata outside the 16-float renderer ABI.
static std::vector<float> commandPriorities;
struct CommandPriorityScope{size_t start;float priority;CommandPriorityScope(float value):start(commands.size()),priority(value){}
 ~CommandPriorityScope(){if(priority<0)return;commandPriorities.resize(commands.size(),-1.f);for(size_t k=start;k<commands.size();k++)if(commandPriorities[k]<0)commandPriorities[k]=priority;}};
struct BootState{int screen=0,substate=0,selected=0,frame=0,ready=0,unknown=0,lastUnknown=0,message=0,bgm=100,se=80,page=0,screenFrame=0,detail=0,track=0,audioSerial=0,scene=0,request=0,requestSerial=0,itemSlot=0,primary=0,secondary=0,primaryId=0,secondaryId=0;};
static BootState state;static int mainRoot=-1,cursorRoot=-1,titleFrames=0,pending=-1,transition=0;
#include "SoundEvents.hpp"
static const Script* findScript(int bank,int id){if(bank<0||bank>=32)return nullptr;for(auto& s:banks[bank].scripts)if(s.id==id)return &s;return nullptr;}
// Sprite assignment also refreshes the VM geometry dimensions (00479d*).
// The procedural rectangle opcodes overwrite these same width/height values.
static void assignSprite(VM&v,int id){v.sprite=id;for(const auto&sp:banks[v.bank].sprites)if(sp.id==id){v.radius=sp.w;v.thickness=sp.h;break;}}
// Native interpolation family, EXE 00404460 (jump table at 00404a94).
// Modes 7/8/17 are stateful and are handled by advance, not by ease.
// 00404494..00404734 multiply in Float32 after every step. powf rounds
// differently for cubic/quartic curves, changing ECL interpolation values.
static float interpolationPower(float x,int power){
 float result=x*x;if(power>=3)result*=x;if(power>=4)result*=x;return result;
}
static float ease(int mode,float t){
 if(mode>=1&&mode<=3)return interpolationPower(t,mode+1);
 if(mode>=4&&mode<=6)return 1.f-interpolationPower(1.f-t,mode-2);
 if(mode>=9&&mode<=11){int power=mode-7;float x=t*2;return x<1?interpolationPower(x,power)*.5f:(2-interpolationPower(2-x,power))*.5f;}
 if(mode>=12&&mode<=14){int power=mode-10;float x=t*2;return x<1?.5f-interpolationPower(1-x,power)*.5f:.5f+interpolationPower(x-1,power)*.5f;}
 if(mode==15)return 0.f;if(mode==16)return 1.f;
 constexpr float pi=3.1415927410125732f,halfPi=1.5707963705062866f;
 if(mode==18)return std::sin(t*pi*.5f);
 if(mode==19)return 1.f-std::sin(t*pi*.5f+halfPi);
 if(mode==20){float x=t*2,sv=std::sin(x*pi*.5f);return x<1?sv*.5f:(1-sv)*.5f+.5f;}
 if(mode==21){float x=t*2;return x<1?(1-std::sin(x*pi*.5f+halfPi))*.5f:.5f+std::sin((x-1)*pi*.5f)*.5f;}
 if(mode>=22&&mode<=31){
  // Exact float constants from 004c9ce8..004c9d84. The last five modes
  // reverse the first five curves and overshoot the destination.
  static constexpr float constants[5][4]={{.25f,.5625f,.1111111119389534f,.8888888955116272f},{.30000001192092896f,.4899999797344208f,.18367348611354828f,.8163264989852905f},{.3499999940395355f,.42249995470046997f,.28994083404541016f,.7100591659545898f},{.3799999952316284f,.38440001010894775f,.3756503462791443f,.6243496537208557f},{.4000000059604645f,.36000001430511475f,.4444444477558136f,.5555555820465088f}};
  const auto&c=constants[(mode-22)%5];float x=(mode>=27?1-t:t)-c[0],value=(x*x/c[1]-c[2])/c[3];return mode>=27?1-value:value;
 }
 return t;
}
// 0042a5b6..0042a6da (movement) / 00409a51..00409b7c (ANM):
// preserve the Float32 factored basis and weighted-sum order. Expanding the
// cubic polynomial changes coordinates before PosVel's hundredth-pixel floor.
static void hermiteValue(float t,const float*a,const float*b,const float*ta,const float*tb,float*out,int n){
 float q=t-1.f,h0=(q*q)*(2.f*t+1.f),h1=(t*t)*(3.f-2.f*t),h2=((1.f-t)*(1.f-t))*t,h3=(q*t)*t;
 for(int k=0;k<n;k++)out[k]=((a[k]*h0+b[k]*h1)+ta[k]*h2)+tb[k]*h3;
}
static void begin(Track&t,int duration,int mode,const float*a,const float*b,int n,const float*ta=nullptr,const float*tb=nullptr){
 t.active=duration!=0;t.duration=duration;t.elapsed=0;t.mode=mode;
 for(int k=0;k<n;k++){t.a[k]=a[k];t.b[k]=b[k];t.ta[k]=ta?ta[k]:0;t.tb[k]=tb?tb[k]:0;}
}
// 00417e00 / 00409880: positive durations advance CTimer before evaluation;
// negative durations run indefinitely without advancing it. Accumulator modes
// add once per invocation (also at fractional/zero DT), excluding the end tick.
static void advance(Track&t,float*out,int n,float dt=nativeTimerDelta()){
 if(!t.active)return;
 if(t.duration>0){t.elapsed+=dt;if(int(t.elapsed)>=t.duration){t.elapsed=float(t.duration);for(int k=0;k<n;k++)out[k]=(t.mode==7||t.mode==17)?t.a[k]:t.b[k];t.active=false;return;}}
 if(t.mode==7){for(int k=0;k<n;k++)out[k]=(t.a[k]+=t.b[k]);return;}
 if(t.mode==17){for(int k=0;k<n;k++){out[k]=(t.a[k]+=t.tb[k]);t.tb[k]+=t.b[k];}return;}
 float x=t.elapsed/t.duration;
 if(t.mode==8){hermiteValue(x,t.a,t.b,t.ta,t.tb,out,n);return;}
 float e=ease(t.mode,x);for(int k=0;k<n;k++)out[k]=t.a[k]+(t.b[k]-t.a[k])*e;
}
// EXE 00403610, 004743a0, 00474030 and 00474510. Seed is deterministic for capture tests.
static uint16_t randomSeed=0x1234;
static u32 random32(){uint16_t a=(randomSeed^0x9630)+0x9aad,b=uint16_t((a>>14)+a*4)^0x9630;b=uint16_t(b+0x9aad);randomSeed=uint16_t((b>>14)+b*4);return (u32(a)<<16)|b;}
#include "NativeScreenShake.hpp"
static float variable(VM&v,int id){
 if(id>=10000&&id<=10003)return float(v.ivars[id-10000]);if(id>=10004&&id<=10007)return v.vars[id-10004];
 if(id==10022)return float(random32()%std::max(v.intExtra[2],1));
 if(id==10008||id==10009)return float(v.intExtra[id-10008]);
 if(id>=10010&&id<=10012){float r=float(random32())*(1.f/4294967296.f);return id==10010?(r*2-1)*v.randomAngle:(id==10011?r:r*2-1)*v.randomScale;}
 if(id>=10016&&id<=10018)return anmCamera[id-10016];if(id>=10019&&id<=10021)return anmDirection[id-10019];
 if(id==10013)return v.x;if(id==10014)return v.y;if(id==10015)return v.z;if(id==10025)return v.rot;
 if(id==10027)return v.randomScale;if(id==10028)return v.randomAngle;if(id==10029)return float(v.intExtra[2]);
 if(id>=10033&&id<=10035)return v.extra[id-10033];return float(id);
}
static bool setFloat(VM&v,int id,float value){if(id>=10004&&id<=10007)v.vars[id-10004]=value;else if(id==10013)v.x=value;else if(id==10014)v.y=value;else if(id==10015)v.z=value;else if(id==10025)v.rot=value;else if(id==10027)v.randomScale=value;else if(id==10028)v.randomAngle=value;else if(id>=10033&&id<=10035)v.extra[id-10033]=value;else return false;return true;}
static bool setInt(VM&v,int id,int value){if(id>=10000&&id<=10003)v.ivars[id-10000]=value;else if(id==10008||id==10009)v.intExtra[id-10008]=value;else if(id==10029)v.intExtra[2]=value;else return false;return true;}
// 004087f0 / 00479ca0 reset both fractional and integer script time.
static void setVMTime(VM&v,int time){v.clock.set(float(time));v.time=time;}
static void execute(int index);static void nativeEffectInit(int index,int effect);
static void tickVM(int index,float dt=gameTimeScale);
static bool screenTransitionTick(int,float);
static void resetScreenTransition();
// 00483d50: the +580 child list is intrusive, not one vector per parent.
// Removing its sentinel marks every linked descendant for deletion.
static void unlinkChildVM(int index){auto&v=vms[index];if(v.childPrev<0)for(int k=v.childNext;k>=0;k=vms[k].childNext){vms[k].parent=-1;vms[k].alive=false;}
 if(v.childNext>=0)vms[v.childNext].childPrev=v.childPrev;if(v.childPrev>=0)vms[v.childPrev].childNext=v.childNext;v.childPrev=v.childNext=-1;}
static void unregisterVM(int index){auto&v=vms[index];unlinkChildVM(index);if(!v.tickRegistered)return;int d=v.tickDomain;if(v.tickPrev>=0)vms[v.tickPrev].tickNext=v.tickNext;else vmHead[d]=v.tickNext;if(v.tickNext>=0)vms[v.tickNext].tickPrev=v.tickPrev;else vmTail[d]=v.tickPrev;v.tickRegistered=false;v.tickPrev=v.tickNext=-1;}
static void registerVM(int index,bool front=false){auto&v=vms[index];if(v.tickDomain<1||v.tickDomain>2)return;int d=v.tickDomain;v.tickRegistered=true;
 if(front){v.tickNext=vmHead[d];if(v.tickNext>=0)vms[v.tickNext].tickPrev=index;else vmTail[d]=index;vmHead[d]=index;}
 else{v.tickPrev=vmTail[d];if(v.tickPrev>=0)vms[v.tickPrev].tickNext=index;else vmHead[d]=index;vmTail[d]=index;}}
// Called before either compactor copies VM storage. Both update-list order and
// the cached traversal successor are independent of allocation/index order.
static void remapVMChains(const VMIndexMap&map){for(int k=0;k<used;k++)if(map[k]<0)unregisterVM(k);auto mapped=[&](int i){return i>=0?map[i]:-1;};for(int k=0;k<used;k++)if(map[k]>=0){vms[k].tickPrev=mapped(vms[k].tickPrev);vms[k].tickNext=mapped(vms[k].tickNext);vms[k].childPrev=mapped(vms[k].childPrev);vms[k].childNext=mapped(vms[k].childNext);}for(int d=1;d<=2;d++){vmHead[d]=mapped(vmHead[d]);vmTail[d]=mapped(vmTail[d]);for(auto&entry:vmDraw[d])entry.id=mapped(entry.id);vmDraw[d].erase(std::remove_if(vmDraw[d].begin(),vmDraw[d].end(),[](const DrawVM&e){return e.id<0;}),vmDraw[d].end());}}
// 004822e0 pre-executes every script at -1 once; 0040ab20 copies that VM
// through +540 and resets the script clock to 0. Negative-time interpolation
// has therefore already advanced before an instance's first normal tick.
static void prepareTemplates(int bank){auto&b=banks[bank];if(b.templates.size()==b.scripts.size())return;b.templates.clear();b.templates.reserve(b.scripts.size());int unknownBefore=state.unknown;
 for(auto&script:b.scripts){int n=used++;if(n==int(vms.size()))vms.emplace_back();vms[n]=VM{};auto&v=vms[n];v.bank=bank;v.script=script.id;v.start=v.ip=script.start;v.end=script.end;v.tickDomain=3;setVMTime(v,-1);tickVM(n,1.f);b.templates.push_back(v);--used;}b.templateUnknown=state.unknown-unknownBefore;b.templateLastUnknown=b.templateUnknown?state.lastUnknown:0;}
static int spawn(int bank,int id,int parent=-1,bool detached=false,int domain=0,float offsetX=0,float offsetY=0,bool atFront=false){auto*s=findScript(bank,id);if(!s)return -1;const int templateIndex=int(s-banks[bank].scripts.data());prepareTemplates(bank);int n=used++;if(n==int(vms.size()))vms.emplace_back();vms[n]=banks[bank].templates[templateIndex];auto&v=vms[n];setVMTime(v,0);v.tickPrev=v.tickNext=v.childPrev=v.childNext=-1;v.tickRegistered=false;v.tickDomain=domain?domain:parent>=0?vms[parent].tickDomain:1;v.parent=detached?-1:parent;v.offsetX=offsetX;v.offsetY=offsetY;v.motionX=v.motionY=v.motionZ=0;
 if(parent>=0){auto&o=vms[parent];v.flag315=o.flag315;if(detached){v.layer=o.layer;v.offsetX=o.offsetX+o.x;v.offsetY=o.offsetY+o.y;v.rx=o.rx;v.ry=o.ry;v.rot=o.rot;}}
 // 00483f00/00484080 register after initialization; children consequently
 // precede their parent in the native update chain.
 tickVM(n);registerVM(n,atFront);
 if(parent>=0&&!detached){auto&o=vms[parent];if(o.childNext>=0){v.childNext=o.childNext;vms[o.childNext].childPrev=n;}o.childNext=n;v.childPrev=parent;}return n;}
// 00484320 is queued, unconditional last-write-wins. 00484390 ticks
// immediately. Only a +580 sentinel broadcasts, following its actual next
// links (which can include descendants initialized before their parent).
static void signal(int root,int label){if(root<0||root>=used||!vms[root].alive)return;vms[root].pendingInterrupt=label;if(vms[root].childPrev<0)for(int k=vms[root].childNext;k>=0;k=vms[k].childNext)if(vms[k].alive)vms[k].pendingInterrupt=label;}
static void signalNowSingle(int root,int label){if(root<0||root>=used||!vms[root].alive)return;vms[root].pendingInterrupt=label;tickVM(root);}
static void signalNow(int root,int label){if(root<0||root>=used||!vms[root].alive)return;signalNowSingle(root,label);if(vms[root].childPrev<0)for(int k=vms[root].childNext;k>=0;k=vms[k].childNext)signalNowSingle(k,label);}
static void execute(int index){auto&v=vms[index];if(!v.alive||v.terminated)return;auto&data=banks[v.bank].bytes;
 if(v.pendingInterrupt){int label=v.pendingInterrupt;v.pendingInterrupt=0;u32 target=0,fallback=0;bool found=false,hasFallback=false;
  for(u32 a=v.start;a+12<=v.end;){int op=r16(data.data()+a),len=r16(data.data()+a+2);if(op==65535||len<8)break;if(op==5){int id=i32(rd(data.data()+a+8));if(id==-1){fallback=a;hasFallback=true;}if(id==label){target=a;found=true;break;}}a+=len;}
  if(!found&&hasFallback){target=fallback;found=true;}if(!found){v.freezeClock=true;return;}
  v.returnIp=v.ip;v.returnTime=v.time;v.returnClock=v.clock;v.ip=target+r16(data.data()+target+2);setVMTime(v,int16_t(r16(data.data()+target+4)));v.stopped=false;v.scriptVisible=true;
 }
 if(v.stopped){v.freezeClock=true;return;}
 for(int budget=0;budget<512&&v.ip+8<=v.end;budget++){
  auto*p=data.data()+v.ip;int op=r16(p),len=r16(p+2),time=int16_t(r16(p+4));if(op==65535){v.alive=false;return;}if(len<8||v.ip+len>v.end){v.alive=false;return;}if(time>v.time)return;
  int mask=r16(p+6);u32 here=v.ip;v.ip+=len;auto I=[&](int n){int raw=8+4*n+4<=len?i32(rd(p+8+4*n)):0;return mask&(1<<n)?int(variable(v,raw)):raw;};auto F=[&](int n){float raw=8+4*n+4<=len?rf(p+8+4*n):0.f;return mask&(1<<n)?variable(v,int(raw)):raw;};float a[3],b[3];
  switch(op){
   case 0:case 5:case 307:case 438:break;
   case 311:v.pointFilter=len>=12&&(rd(p+8)&1)!=0;break; // 00474710 case10 -> VM+1c bit400; 00479d50 sampler1/2.
   case 315:v.flag315=(I(0)&1)!=0;break;
   case 432:v.ignoreSlowdown=(I(0)&1)!=0;break;
   case 423:v.colorMode=I(0)&3;break;
   case 312:v.wrapU=I(0);v.wrapV=I(1);break;
   case 306:v.followMotion=(I(0)&1)!=0;break; // 004773df: accumulate DAT_004e4e88..90 into +59c
   case 305:v.zWrite=I(0)==0;break; // Z-write disable, EXE 004758* bit 13
   case 313:v.resolution=I(0);break;
   case 316:v.flag316=true;break;
   case 317:v.flag316=false;break;
   case 1:v.alive=false;return;
   case 2:v.ip=0;v.terminated=true;v.stopped=true;return;
   case 4:v.scriptVisible=false;[[fallthrough]];
   case 3:v.ip=here;v.stopped=true;v.freezeClock=true;return;
   case 6:v.clock.previous=v.time;v.clock.value-=I(0);v.clock.current=v.time=int(v.clock.value);break;
   case 7:if(v.returnIp){v.ip=v.returnIp;v.clock=v.returnClock;v.time=v.clock.current;v.returnIp=0;}else v.stopped=true;break;
   case 100:case 102:case 104:case 112:case 116:{int id=i32(rd(p+8)),value=I(1);if(op==102)value=I(0)+value;else if(op==104)value=I(0)-value;else if(op==112)value+=I(2);else if(op==116)value*=I(2);if(!setInt(v,id,value)){++state.unknown;state.lastUnknown=op;}break;}
   case 101:case 103:case 105:case 107:case 113:case 115:case 117:case 119:{int id=int(rf(p+8));float value=F(1);if(op==103)value=F(0)+value;else if(op==105)value=F(0)-value;else if(op==107)value=F(0)*value;else if(op==113)value+=F(2);else if(op==115)value-=F(2);else if(op==117)value*=F(2);else if(op==119){float denominator=F(2);value=denominator!=0?value/denominator:0;}if(!setFloat(v,id,value)){++state.unknown;state.lastUnknown=op;}break;}
   case 118:case 120:{int id=i32(rd(p+8)),value=I(1),denom=I(2);setInt(v,id,denom?(op==118?value/denom:value%denom):0);break;}
   case 121:{int id=int(rf(p+8));float value=F(1),denom=F(2);setFloat(v,id,float(std::fmod(double(value),double(denom))));break;}
   case 202:case 203:case 204:case 205:case 206:case 207:case 208:case 209:case 210:case 211:case 212:case 213:{double x=(op&1)?F(0):I(0),y=(op&1)?F(1):I(1);int cmp=(op-202)/2;bool yes=cmp==0?x==y:cmp==1?x!=y:cmp==2?x<y:cmp==3?x<=y:cmp==4?x>y:x>=y;if(yes){v.ip=v.start+I(2);setVMTime(v,I(3));}break;}
   case 433:{float from[3]{v.x,v.y,v.z},to[3]{std::cos(F(2))*F(3),std::sin(F(2))*F(3),0};begin(v.pos,I(0),I(1),from,to,3);break;}
   case 122:{int id=i32(rd(p+8)),bound=I(1);setInt(v,id,bound>0?random32()%bound:0);break;}
   case 124:case 125:{int id=int(rf(p+8));setFloat(v,id,op==124?std::sin(F(1)):std::cos(F(1)));break;}
   case 130:{float angle=F(2),radius=F(3);setFloat(v,int(rf(p+8)),std::cos(angle)*radius);setFloat(v,int(rf(p+12)),std::sin(angle)*radius);break;}
   case 131:{float angle=(float(random32())*(2.f/4294967296.f)-1.f)*3.141592653589793f,lo=F(2),hi=F(3),radius=lo+(float(random32())*(2.f/4294967296.f)-1.f)*(hi-lo);setFloat(v,int(rf(p+8)),std::cos(angle)*radius);setFloat(v,int(rf(p+12)),std::sin(angle)*radius);break;}
   case 201:{int id=i32(rd(p+8)),value=I(0)-1;setInt(v,id,value);if(value>0){v.ip=v.start+I(1);setVMTime(v,I(2));}break;}
   case 200:if(I(0)>=0&&v.start+u32(I(0))<v.end){v.ip=v.start+I(0);setVMTime(v,I(1));}else v.alive=false;break;
   case 300:v.scriptVisible=true;assignSprite(v,I(0));break;
   case 301:v.scriptVisible=true;assignSprite(v,I(0)+(I(1)>0?random32()%I(1):0));break;
   case 308:v.sx=-v.sx;break;
   case 309:v.sy=-v.sy;break;
   case 310:v.scriptVisible=(I(0)&1)!=0;break;
   case 314:v.rotateChildPosition=I(0)!=0;break;
   // EXE 004758*: 302 writes bits 25..29 (geometry), 303 bits 5..8 (blend).
   case 302:v.renderMode=I(0);break;
   case 303:v.blend=I(0);break;
   case 304:v.layer=I(0);break;
   case 400:v.x=F(0);v.y=F(1);v.z=F(2);v.pos.active=false;break;
   case 401:v.rx=F(0);v.ry=F(1);v.rot=F(2);break;
   case 402:v.sx=F(0);v.sy=F(1);v.scale.active=false;break;
   case 403:v.alpha=I(0);v.opacity.active=false;break;
   case 404:v.r=I(0);v.g=I(1);v.b=I(2);v.color.active=false;break;
   case 405:v.alpha2=I(0);v.opacity2.active=false;break;
   case 406:v.r2=I(0);v.g2=I(1);v.b2=I(2);v.color2.active=false;break;
   case 407:a[0]=v.x;a[1]=v.y;a[2]=v.z;b[0]=F(2);b[1]=F(3);b[2]=F(4);begin(v.pos,I(0),I(1),a,b,3);break;
   case 408:a[0]=v.r;a[1]=v.g;a[2]=v.b;b[0]=I(2);b[1]=I(3);b[2]=I(4);begin(v.color,I(0),I(1),a,b,3);break;
   case 409:a[0]=v.alpha;b[0]=I(2);begin(v.opacity,I(0),I(1),a,b,1);break;
   case 410:a[0]=v.rot;b[0]=F(4);begin(v.rotation,I(0),I(1),a,b,1);a[0]=v.rx;b[0]=F(2);begin(v.rotationX,I(0),I(1),a,b,1);a[0]=v.ry;b[0]=F(3);begin(v.rotationY,I(0),I(1),a,b,1);break;
   case 411:++state.unknown;state.lastUnknown=op;break;
   case 412:a[0]=v.sx;a[1]=v.sy;b[0]=F(2);b[1]=F(3);begin(v.scale,I(0),I(1),a,b,2);break;
   case 413:a[0]=v.r2;a[1]=v.g2;a[2]=v.b2;b[0]=I(2);b[1]=I(3);b[2]=I(4);begin(v.color2,I(0),I(1),a,b,3);break;
   case 414:a[0]=v.alpha2;b[0]=I(2);begin(v.opacity2,I(0),I(1),a,b,1);break;
   case 415:v.vrx=F(0);v.vry=F(1);v.vrot=F(2);break;
   // 00474710 case 0x25: position Hermite = current, args 4..6 target,
   // args 1..3 start tangent, args 7..9 end tangent (00409880 mode 8).
   case 420:{float ta[3]{F(1),F(2),F(3)},tb[3]{F(7),F(8),F(9)};a[0]=v.x;a[1]=v.y;a[2]=v.z;b[0]=F(4);b[1]=F(5);b[2]=F(6);begin(v.pos,I(0),8,a,b,3,ta,tb);break;}
   case 421:{u32 q=rd(p+8);v.anchorX=q&65535;v.anchorY=q>>16;break;}
   case 424:v.autoRotate=I(0)!=0;break;
   case 425:v.uvX=F(0);break;
   case 426:v.uvY=F(0);break;
   case 429:v.uvScaleX=F(0);v.uvScaleY=F(1);v.uvScale.active=false;break;
   case 430:a[0]=v.uvScaleX;a[1]=v.uvScaleY;b[0]=F(2);b[1]=F(3);begin(v.uvScale,I(0),I(1),a,b,2);break;
   case 436:v.pivotX=F(0);v.pivotY=F(1);break;
   case 437:v.rotationOrder=I(0);break;
   case 431:v.hires=I(0)!=0;break;
   case 609:case 610:v.renderMode=op==609?24:25;v.segments=I(0);break;
   case 600:case 601:case 602:v.renderMode=op==600?9:op==601?13:14;v.segments=I(0);break;
   case 603:case 607:case 608:v.renderMode=op==603?16:op==607?21:22;v.radius=F(0);v.thickness=F(1);break; // 00474710 case 0x45: solid rectangle
   case 604:v.renderMode=17;v.radius=F(0);v.segments=I(1);break;
   case 611:v.renderMode=19;v.radius=F(0);v.thickness=F(1);v.segments=I(2);break;
   case 605:v.renderMode=18;v.radius=F(0);v.segments=I(1);break;
   // 00474710 case 0x48 / 0047df0b / 0047e240: untextured rectangle, first RGBA on
   // the left two vertices, second RGBA on the right; rotate about its anchor.
   case 606:v.renderMode=20;v.radius=F(0);v.thickness=F(1);break;
   case 500:case 501:case 502:case 503:spawn(v.bank,I(0),index,false,(op&1)?2:1,0,0,op>=502);break;
   case 504:spawn(v.bank,I(0),index,true,1);break;
   case 509:if(v.parent>=0){auto&o=vms[v.parent];std::memcpy(v.ivars,o.ivars,sizeof(v.ivars));std::memcpy(v.vars,o.vars,sizeof(v.vars));std::memcpy(v.extra,o.extra,sizeof(v.extra));std::memcpy(v.intExtra,o.intExtra,sizeof(v.intExtra));v.randomScale=o.randomScale;v.randomAngle=o.randomAngle;}break;
   // 004758ca: child creation plus an independent parent-space offset.
   case 505:case 506:{int n=spawn(v.bank,I(0),index,op==506,1);if(n>=0){vms[n].offsetX=F(1);vms[n].offsetY=F(2);}break;}
   case 508:if(I(0)==7||I(0)==5)nativeEffectInit(index,I(0));else{++state.unknown;state.lastUnknown=op;}break;
   default:++state.unknown;state.lastUnknown=op;break;
  }

  if(!v.alive||v.stopped)return;
 }
}
#include "NativeEffects.hpp"
// 00477a60 bounds running angles and wraps scrolling UVs with period two.
// Static assignments are intentionally left untouched until velocity is nonzero.
static void advanceAngle(float&angle,float velocity,float dt){
 if(velocity==0)return;angle+=velocity*dt;int count=0;
 while(angle>3.1415927410125732f){angle-=6.2831854820251465f;if(count++>=33)break;}
 while(angle< -3.1415927410125732f){angle+=6.2831854820251465f;if(count++>=33)break;}
}
static void advanceUV(float&offset,float velocity,float dt){
 if(velocity==0)return;offset+=velocity*dt;
 if(offset>=2.f)offset-=2.f;else if(offset<0.f)offset+=2.f;
}
// A paused menu explicitly passes dt=1. Script stops freeze their clock while
// 00478480 interpolators and 00477a60 velocity tracks continue to advance.
static void storyVMTick(int);
static void tickVM(int k,float dt){
 if(k<0||k>=used)return;auto&v=vms[k];if(!v.alive||v.terminated)return;
 if(screenTransitionTick(k,dt))return;
  // 00474710 temporarily replaces global DT before script, velocity,
  // interpolator and native callback updates; 432 applies to the entire VM.
  const VM*timeRoot=&v;for(int depth=0;timeRoot->parent>=0&&depth<used;depth++)timeRoot=&vms[timeRoot->parent];
  float rawDt=v.ignoreSlowdown?1.f:dt;
  // 00408670 inherits slowdown from the root; 00474710 applies this
  // after 432, using the incoming scale rather than the overridden one.
  if(timeRoot->slowdown>0)rawDt=std::max(0.f,dt-timeRoot->slowdown*dt);
  const float timerDt=rawDt>.9900000095367432f&&rawDt<1.0099999904632568f?1.f:rawDt;
  struct TimeScope{float saved;TimeScope(float value):saved(gameTimeScale){gameTimeScale=value;}~TimeScope(){gameTimeScale=saved;}} timeScope(rawDt);
  v.freezeClock=false;execute(k);if(!v.alive||v.terminated)return;
  // The native stop instruction subtracts one timer delta before the common
  // tail adds it back. A newly installed interpolation still runs this tick.
  if(v.freezeClock){v.clock.previous=v.time;v.clock.value-=timerDt;v.clock.current=v.time=int(v.clock.value);}
  advanceAngle(v.rx,v.vrx,rawDt);advanceAngle(v.ry,v.vry,rawDt);advanceAngle(v.rot,v.vrot,rawDt);advanceUV(v.uvOffsetX,v.uvX,rawDt);advanceUV(v.uvOffsetY,v.uvY,rawDt);
  if(v.followMotion){v.motionX+=anmMotion[0];v.motionY+=anmMotion[1];v.motionZ+=anmMotion[2];}
  float p[3]{v.x,v.y,v.z};advance(v.pos,p,3,timerDt);v.x=p[0];v.y=p[1];v.z=p[2];
  float s[2]{v.sx,v.sy};advance(v.scale,s,2,timerDt);v.sx=s[0];v.sy=s[1];
  float s2[2]{v.scale2X,v.scale2Y};advance(v.scale2,s2,2,timerDt);v.scale2X=s2[0];v.scale2Y=s2[1];
  advance(v.opacity,&v.alpha,1,timerDt);float c[3]{v.r,v.g,v.b};advance(v.color,c,3,timerDt);v.r=c[0];v.g=c[1];v.b=c[2];
  float c2[3]{v.r2,v.g2,v.b2};advance(v.color2,c2,3,timerDt);v.r2=c2[0];v.g2=c2[1];v.b2=c2[2];
  advance(v.opacity2,&v.alpha2,1,timerDt);advance(v.rotation,&v.rot,1,timerDt);advance(v.rotationX,&v.rx,1,timerDt);advance(v.rotationY,&v.ry,1,timerDt);
  float us[2]{v.uvScaleX,v.uvScaleY};advance(v.uvScale,us,2,timerDt);v.uvScaleX=us[0];v.uvScaleY=us[1];
  nativeEffectTick(k,timerDt);storyVMTick(k);v.clock.step(timerDt);v.time=v.clock.current;
}
// 00483740/00483830 cache next before each update. A child appended while
// updating the old tail waits until the next pass, but one appended before
// reaching the old tail is visited in the same pass.
static void tickVMs(int first=0,float dt=gameTimeScale,int domain=0){
 auto chain=[&](int d){vmDraw[d].clear();for(int k=vmHead[d];k>=0;){int next=vms[k].tickNext;if(k>=first)tickVM(k,dt);if(!vms[k].alive)unregisterVM(k);else{
   auto&v=vms[k];if(d==2){if(v.layer>=24&&v.layer<=30)v.layer+=11;else if(v.layer<35||v.layer>41)v.layer=37;}
   vmDraw[d].push_back({k,v.layer});}k=next;}};
 if(!domain){chain(2);chain(1);for(int k=first;k<used;k++)if(vms[k].tickDomain==3)tickVM(k,dt);}
 else if(domain==1||domain==2)chain(domain);else for(int k=first;k<used;k++)if(vms[k].tickDomain==domain)tickVM(k,dt);
}
static void clearVMs(){resetScreenTransition();used=0;for(int d=0;d<3;d++){vmHead[d]=vmTail[d]=-1;vmDraw[d].clear();}mainRoot=cursorRoot=-1;}
static void rootsForMenu(bool config){mainRoot=spawn(1,config?1:0);cursorRoot=spawn(1,config?79:78);}
static void oldSelectAnimation(){signalNow(mainRoot,3);signal(mainRoot,27+state.selected);signal(cursorRoot,7+state.selected);}
#include "ReplayRuntime.hpp"
#include "ReplayMenu.hpp"
#include "ScreenTransition.hpp"
static void resetScreenTransition(){screen_transition::reset();}
#include "MenuFlow.hpp"
#include "Achievement.hpp"
#include "StoryFlow.hpp"
#include "NoticeFlow.hpp"
static bool noticeMenuBusy(){return notice::busy();}
static void compactNotice(const VMIndexMap&map){notice::remap(map);}
static void storyVMTick(int n){story::vmTick(n);}
static int requestedStoryMode=0;
#include "StageRuntime.hpp"

namespace stage {
static void skillConsume(){--ui.uses;}

static void skillSecondaryBegin(){
    ++runItemUses;
    int cost=1;
    skillSecondaryUses-=cost;
    skillSecondaryMode=1;
    skillSecondaryClock.set();
    skillSecondaryElapsedClock.set();
    skillHudSignal(12,6);
    skillHudSignal(8,6);
    skillHudSignal(12,59);
}

static void playerDie(){
    if(status.phase==2)return;
    if(!(skillPlayerFlags&4))soundRequest(2);
    create(10,20,320+status.px,16+status.py);
    int nextPhase=2;
    status.phase=nextPhase;
    resetDeathClock();
    playerDeathInvulnerability.set(6);
    resetPlayerBody();
}

static void spellTick(){if(!spellActive())return;
 bool decay=spellClock.current>299&&!(spellFlags&8);
 if(decay)spellBonus=((spellBonus-(spellInitialBonus-spellInitialBonus/3)/(spellDuration-300))/10)*10;
 spellClock.step();
 if(spellClock.current>119){bool invert=spellFlags&0x100,near=spellFlags&4;
  if(!near&&(!invert?status.py<96:status.py>352)){for(int k=0;k<3;k++)signal(spellRoots[k],3);spellFlags|=4;}
  else if(near&&(!invert?status.py>128:status.py<320)){for(int k=0;k<3;k++)signal(spellRoots[k],2);spellFlags&=~4;}
 }
 if(primaryEnemy>=0&&enemies[primaryEnemy].alive){auto&e=enemies[primaryEnemy];spellX+=(e.x+e.rx-spellX)*.05000000074505806f;spellY+=(e.y+e.ry-spellY)*.05000000074505806f;}
 if(spellRoots[3]>=0){vms[spellRoots[3]].offsetX=320+spellX;vms[spellRoots[3]].offsetY=16+spellY;}
}

static void enemyAdvanceClocks(Enemy& e){
    if(e.invulnerability>0){
        e.invulnerabilityClock.step(-nativeTimerDelta());
        e.invulnerability=e.invulnerabilityClock.current;
    }
    e.lifeClock.step();
    if(nativeTimerDelta()==1.f){
        e.phaseClock.previous=e.phaseClock.current;
        e.phaseClock.value+=1.f;
        e.phaseClock.current=e.phaseClock.current+1;
    }else e.phaseClock.step();
    e.age=e.phaseClock.current;
}
}

extern "C" {
EMSCRIPTEN_KEEPALIVE int boot_load(int slot,const u8*ptr,u32 size){
 if(slot<0||slot>=32||size<64)return 0;Bank bank;bank.bytes.assign(ptr,ptr+size);u32 base=0;int entry=0;
 while(base+64<=size){auto*h=ptr+base;if(rd(h)!=8)return 0;u32 ns=r16(h+4),nc=r16(h+6),next=rd(h+36);if(base+64+4*ns+8*nc>size)return 0;
  for(u32 k=0;k<ns;k++){u32 a=base+rd(h+64+4*k);if(a+20>size)return 0;// 0040b160 selects ascii_1280 at this renderer's physical resolution.
   // Normalize its entry0 atlas coordinates into our640 logical command ABI;
   // original entry1 is shared at unchanged resolution (loading/particle sprites).
   u32 th=base+rd(h+28);float scale=slot==3&&entry==0&&th+16<=size&&r16(ptr+th+8)==512?.5f:1.f;
   bank.sprites.push_back({int(rd(ptr+a)),entry,rf(ptr+a+4)*scale,rf(ptr+a+8)*scale,rf(ptr+a+12)*scale,rf(ptr+a+16)*scale});}
  for(u32 k=0;k<nc;k++){auto*t=h+64+4*ns+8*k;u32 a=base+rd(t+4),end=a;if(a+8>size)return 0;for(int n=0;n<10000&&end+8<=size;n++){int op=r16(ptr+end),len=r16(ptr+end+2);if(op==65535){end+=8;break;}if(len<8||end+len>size)return 0;end+=len;}bank.scripts.push_back({int(rd(t))<0?int(bank.scripts.size()):int(rd(t)),a,end});}
  ++entry;if(!next)break;if(next<64||base+next<=base)return 0;base+=next;
 }banks[slot]=std::move(bank);prepareTemplates(slot);return banks[slot].scripts.size();
}
EMSCRIPTEN_KEEPALIVE void boot_start(){native_screen_shake::clear();notice::reset();story::reset();requestedStoryMode=0;achievement_ui::reset();stage::replayRestoreEquipment();replay::clear();progress::titleCreated();soundReset();selectorSlowEntry=false;selectorPreviousDay=0;stage::backgroundDiscardTransition();stage::nextAttemptPending=stage::nextScenePending=stage::nextSceneTransition=false;stage::status.active=0;state=BootState{};pageRoots.clear();queuedFrames=0;clearVMs();bgRoot=logoRoot=versionRoot=-1;spawn(0,0);int loading=spawn(3,17);if(loading>=0){vms[loading].x=960;vms[loading].y=784;}}
EMSCRIPTEN_KEEPALIVE void stage_host_options(int alwaysHitbox){stage::hostAlwaysHitbox=alwaysHitbox!=0;}
EMSCRIPTEN_KEEPALIVE void stage_host_motion(float x,float y,int mode){stage::hostMotionPending=mode>=0&&mode<=2&&std::isfinite(x)&&std::isfinite(y);stage::hostMotionX=x;stage::hostMotionY=y;stage::hostMotionMode=mode;}
EMSCRIPTEN_KEEPALIVE const float* stage_host_applied(){return stage::hostApplied;}
EMSCRIPTEN_KEEPALIVE void boot_host_config(int music,int effects){state.bgm=std::clamp(music,0,100);state.se=std::clamp(effects,0,100);}
EMSCRIPTEN_KEEPALIVE void boot_resources_ready(){state.ready=1;}
EMSCRIPTEN_KEEPALIVE void boot_step(u32 pressed){
 stage::hostApplied[0]=0;soundFlush(); ++state.frame;if(stage::status.active){stage::tick(pressed);return;}if(stage::nextScenePending)return;compactVMs();state.message=0;
 // Supervisor19 has destroyed the completed attempt before resource I/O.
 // Only surviving effects and Now Loading tick; no selector or old world.
 if(stage::nextAttemptPending){tickVMs(0,1.f,2);achievement_ui::tick();tickVMs(0,1.f,1);tickVMs(0,1.f,3);return;}
 // 0045f010 registers the menu at priority6; 0047f3c0 registers UI ANM9
 // and World ANM34. A synchronous 0045eac0/00484390 interrupt therefore
 // runs its full tick before the regular same-frame ANM update.
 if(state.screen==0){if(state.ready&&state.frame>=10){clearVMs();titleBackground();state.screen=1;state.frame=0;titleFrames=0;}}
 else if(state.screen==1){++titleFrames;if(titleFrames==90){mainRoot=pageSpawn(1,0);cursorRoot=pageSpawn(1,78);versionRoot=spawn(2,0);}if(titleFrames>100){state.screen=2;state.substate=2;state.selected=0;state.screenFrame=11;animateSelection();}}
 else menuFlow(pressed);
 tickVMs(0,1.f,2);notice::tick(pressed,menuNoticeCanStart());achievement_ui::tick();tickVMs(0,1.f,1);tickVMs(0,1.f,3);
}
EMSCRIPTEN_KEEPALIVE void boot_bind_button(int button){if(state.screen!=8||state.selected>=4||button<0||button>=31)return;int old=keyButtons[state.selected];for(int k=0;k<4;k++)if(k!=state.selected&&keyButtons[k]==button)keyButtons[k]=old;keyButtons[state.selected]=button;}
EMSCRIPTEN_KEEPALIVE void boot_set_progress(int tutorial,int days){tutorialComplete=tutorial!=0;unlockedDays=std::clamp(days,1,10);progress::data[progress::Tutorial]=tutorialComplete;progress::data[progress::Day]=unlockedDays-1;++progress::revision;}
EMSCRIPTEN_KEEPALIVE void boot_set_scene_record(int day,int scene,int attempts,int clears,int score,int mask){setSceneRecord(day,scene,attempts,clears,score,mask);}
EMSCRIPTEN_KEEPALIVE void boot_declaration(int day,float width,int lines){selectorSetDeclaration(day,width,lines);}
EMSCRIPTEN_KEEPALIVE const int* boot_progress_state(){return progress::data.data();}
EMSCRIPTEN_KEEPALIVE int boot_progress_size(){return progress::data.size();}
EMSCRIPTEN_KEEPALIVE int boot_progress_revision(){return progress::revision;}
EMSCRIPTEN_KEEPALIVE int boot_progress_restore(const int*data,int size){if(!progress::restore(data,size))return 0;tutorialComplete=progress::tutorialDone();unlockedDays=progress::unlockedDays();return 1;}
EMSCRIPTEN_KEEPALIVE void boot_progress_migrate(){progress::migrate();tutorialComplete=progress::tutorialDone();unlockedDays=progress::unlockedDays();}
EMSCRIPTEN_KEEPALIVE void boot_progress_clock(double seconds,int eligible){progress::clock(seconds,eligible&&!replay::playback());}
// 004624e0 case4 sets global 0x400 and forces the first reward equipment.
// 0045fb70 bypasses selection for the initial 0xc00 tutorial.
EMSCRIPTEN_KEEPALIVE int boot_story_mode(int day,int scene){if(testUnlocks||scene!=0)return 0;if(day==0&&!progress::tutorialDone()){state.primary=state.secondary=0;itemIds();return 2;}
 if(day==2&&!progress::storyDone(day)){state.primary=item_data::idToCell[4];itemIds();}
 if(day==4&&!progress::storyDone(day)){state.primary=item_data::idToCell[6];itemIds();}
 if(day==5&&!progress::storyDone(day)){state.secondary=item_data::idToCell[4];progress::enableSecondary();itemIds();}
 return (day==0&&state.primaryId==0)||(day==2&&state.primaryId==4)||(day==4&&state.primaryId==6)||(day==5&&state.secondaryId==4)||day==7?1:0;}
EMSCRIPTEN_KEEPALIVE int stage_load_story(const u8*data,int size){return story::load(data,size);}
EMSCRIPTEN_KEEPALIVE void stage_story_mode(int mode){requestedStoryMode=std::clamp(mode,0,2);}
EMSCRIPTEN_KEEPALIVE const int* stage_story_state(){static int out[14];int values[]{story::enabled,story::active,story::pending,story::sub,story::ip,story::clock.current,story::wait.current,story::tutorial.id,story::tutorial.phase,story::tutorial.page,story::tutorial.timer.current,story::event,story::skipFlag,story::firstTutorial};std::copy(values,values+14,out);return out;}
EMSCRIPTEN_KEEPALIVE void stage_test_story_request(int id){story::request(id);}
EMSCRIPTEN_KEEPALIVE void boot_test_unlocks(int enabled){testUnlocks=enabled!=0;tutorialComplete=testUnlocks;unlockedDays=testUnlocks?10:1;}
EMSCRIPTEN_KEEPALIVE int boot_key_button(int index){return index>=0&&index<4?keyButtons[index]:-1;}
EMSCRIPTEN_KEEPALIVE int stage_load_data(const u8*ptr,u32 size){if(stage::status.active)return 0;return stage_data::load(ptr,size);}
EMSCRIPTEN_KEEPALIVE int stage_start(int day,int scene){if(!stage_data::ready||day!=stage_data::day||scene!=stage_data::scene)return 0;if(banks[7].bytes.empty()||banks[13].bytes.empty())return 0;state.page=day;state.scene=scene;stage::start();return 1;}
EMSCRIPTEN_KEEPALIVE void stage_return_to_select(){stage::exit();}
EMSCRIPTEN_KEEPALIVE const stage::UIState* stage_ui_state(){return &stage::ui;}
EMSCRIPTEN_KEEPALIVE const int* stage_record(){static int record[4];record[0]=stage::attempts;record[1]=stage::clears;record[2]=stage::highScore;record[3]=stage::clearMask;return record;}
// Actual run evidence for scoreth143.dat's per-item counters. The frontend
// observes these only when the aggregate attempt/clear counters change.
EMSCRIPTEN_KEEPALIVE const int* stage_save_stats(){static int out[2];out[0]=state.primaryId;out[1]=stage::resultEarned;return out;}
EMSCRIPTEN_KEEPALIVE void stage_restore_record(int attempts,int clears,int score,int mask){stage::attempts=std::clamp(attempts,0,99999999);stage::clears=std::clamp(clears,0,stage::attempts);stage::highScore=std::clamp(score,0,999999999);stage::clearMask=mask&1023;}
EMSCRIPTEN_KEEPALIVE void stage_input(u32 held){stage::input=held;}
EMSCRIPTEN_KEEPALIVE const stage::Status* stage_state(){return &stage::status;}
#ifdef TH143_PARITY
EMSCRIPTEN_KEEPALIVE const float* stage_parity_vms(){static std::vector<float> out;out.clear();out.push_back(0);for(int k=0;k<used;k++){auto&v=vms[k];if(!v.alive)continue;float row[]{float(k),float(v.bank),float(v.script),float(v.parent),float(v.time),float(v.sprite),float(v.layer),float(v.renderMode),float(v.visible),float(v.scriptVisible),float(v.flag316),v.x,v.y,v.z,v.rx,v.ry,v.rot,v.sx,v.sy,v.alpha,v.r,v.g,v.b,v.offsetX,v.offsetY,v.motionX,v.motionY,v.motionZ,float(v.colorMode),v.alpha2,float(v.nativeEffect),float(v.tickDomain)};out.insert(out.end(),row,row+32);out[0]++;}return out.data();}
EMSCRIPTEN_KEEPALIVE const float* stage_parity_background(){static float out[21];int n=0;out[n++]=stage::stdTime;out[n++]=float(stage::cameraEffect);out[n++]=stage::cameraEffectAge;for(auto v:{stage::camera,stage::direction,stage::up,stage::cameraOffset,stage::targetOffset}){out[n++]=v.x;out[n++]=v.y;out[n++]=v.z;}out[n++]=stage::fov;out[n++]=stage::fogNear;out[n++]=stage::fogFar;return out;}
EMSCRIPTEN_KEEPALIVE int stage_parity_player_state(){return stage::status.phase==2?(stage::deadStage?2:4):1;}
EMSCRIPTEN_KEEPALIVE const float* stage_parity_contacts(){static std::vector<float> out;out.clear();out.push_back(0);for(int n=stage::enemyHead;n>=0;n=stage::enemies[n].next){auto&e=stage::enemies[n];if(!e.alive)continue;const int vm=e.anims[0];float row[10]{float(e.id),e.x+e.rx,e.y+e.ry,e.contact[0],e.contact[1],e.rotation,vm>=0?vms[vm].rot:0,float(e.flags),float(e.age),0};out.insert(out.end(),row,row+10);out[0]++;}return out.data();}
EMSCRIPTEN_KEEPALIVE const int* stage_parity_hud(){static int out[3];out[0]=stage::hudScore;out[1]=stage::hudScoreStep;out[2]=stage::hudHighScore;return out;}
EMSCRIPTEN_KEEPALIVE uint32_t stage_parity_rng_calls(){return stage::mainRngCalls;}
EMSCRIPTEN_KEEPALIVE int stage_parity_seed(){return stage::randomSeed;}
EMSCRIPTEN_KEEPALIVE const int* stage_parity_bullets(){
 static std::vector<int> out;out.clear();out.push_back(int(stage::bullets.size()));
 for(size_t n=stage::bullets.size();n-->0;){auto&b=stage::bullets[n];int row[13]{b.poolSlot,0,0,0,0,b.type,b.color,b.alive?(b.appearing?2:1):0,int(b.transformFlags),0,0,int(b.grazed),b.age};std::memcpy(row+9,&b.w,4);std::memcpy(row+10,&b.bulletScale,4);std::memcpy(row+1,&b.x,4);std::memcpy(row+2,&b.y,4);std::memcpy(row+3,&b.angle,4);std::memcpy(row+4,&b.speed,4);out.insert(out.end(),row,row+13);}return out.data();
}
EMSCRIPTEN_KEEPALIVE const int* stage_parity_lasers(){
 static std::vector<int> out;out.clear();out.push_back(int(stage::lasers.size()));
 for(auto&l:stage::lasers){int row[13]{l.id,l.kind,l.age,l.phase,0,0,0,0,0,0,0,int(l.body.transformFlags),int(l.nodes.size())};const float values[]{l.body.x,l.body.y,l.body.angle,l.body.speed,l.length,l.width,l.travel};std::memcpy(row+4,values,sizeof(values));out.insert(out.end(),row,row+13);for(auto&p:l.nodes){int bits[4];const float v[]{p.x,p.y,p.angle,p.speed};std::memcpy(bits,v,sizeof(v));out.insert(out.end(),bits,bits+4);}}
 return out.data();
}
EMSCRIPTEN_KEEPALIVE const int* stage_parity_entities(){
 static int out[1+512*9];int count=0;
 for(int n=stage::enemyHead;n>=0;n=stage::enemies[n].next){auto&e=stage::enemies[n];if(!e.alive)continue;int*row=out+1+count*9;float x=e.x+e.rx,y=e.y+e.ry;row[0]=e.id;row[1]=e.hp;row[2]=e.totalDamage;std::memcpy(row+3,&x,4);std::memcpy(row+4,&y,4);row[5]=e.flags;row[6]=e.phaseClock.current;row[7]=e.spellDamagePool;row[8]=e.age;++count;}
 out[0]=count;return out;
}
#endif
EMSCRIPTEN_KEEPALIVE const int* stage_skill_state(){static int out[10];int v[]{stage::skillMode,stage::skillTimer,stage::runPrimaryCount,stage::runPrimaryParameter,int(stage::runSecondaryEnabled),stage::skillSecondaryMode,stage::skillSecondaryClock.current,stage::skillSecondaryUses,stage::skillSecondaryHudCount>=0,stage::skillSecondaryHudUses};std::copy(v,v+10,out);return out;}
EMSCRIPTEN_KEEPALIVE int stage_shot_count(){return stage::shots.size();}
EMSCRIPTEN_KEEPALIVE const float* stage_shot_state(int index){if(index<0||index>=int(stage::shots.size()))return nullptr;auto&s=stage::shots[index];static float out[8];float v[]{float(s.alive),s.x,s.y,s.angle,s.speed,s.w,s.h,float(s.damage)};std::copy(v,v+8,out);return out;}
EMSCRIPTEN_KEEPALIVE int stage_laser_count(){return stage::lasers.size();}
EMSCRIPTEN_KEEPALIVE int stage_test_cancel_lasers(int shape,float x,float y,float a,float b,float angle,int respect){return shape?stage::skillCancelLasersRect(x,y,a,b,angle,respect!=0):stage::skillCancelLasersCircle(x,y,a,respect!=0);}
EMSCRIPTEN_KEEPALIVE const float* stage_laser_state(int index){static float row[16];std::fill(row,row+16,0);if(index<0||index>=int(stage::lasers.size()))return row;auto&l=stage::lasers[index];float data[16]{float(l.kind),float(l.age),float(l.phase),l.body.x,l.body.y,l.body.angle,l.body.speed,l.length,l.width,l.travel,float(l.nodes.size()),float(l.body.transformFlags),l.nodes.empty()?0:l.nodes.front().x,l.nodes.empty()?0:l.nodes.front().y,l.nodes.empty()?0:l.nodes.back().x,l.nodes.empty()?0:l.nodes.back().y};std::copy(data,data+16,row);return row;}
EMSCRIPTEN_KEEPALIVE void stage_test_invulnerable(int v){stage::testInvulnerable=v!=0;}
EMSCRIPTEN_KEEPALIVE void stage_test_time_scale(float v){if(std::isfinite(v)&&v>=0&&v<=4)gameTimeScale=v;}
EMSCRIPTEN_KEEPALIVE const int* stage_camera_state(){return stage::skillCameraState();}
EMSCRIPTEN_KEEPALIVE void stage_camera_ready(int v){stage::cameraEnabled=v!=0;}
// Native replay bytes are decoded in the worker; the engine consumes the exact
// native scene snapshot and six-byte input records at update priority 16.
EMSCRIPTEN_KEEPALIVE int stage_replay_load(const uint8_t*data,int size){stage_replay::Snapshot snapshot;if(size<replay::prefixSize||!stage_replay::decode(snapshot,data,replay::metadataSize,data+replay::metadataSize,replay::stageSize))return 0;return replay::load(data,size);}
EMSCRIPTEN_KEEPALIVE void stage_replay_clear(){stage::replayRestoreEquipment();replay::clear();}
EMSCRIPTEN_KEEPALIVE void stage_seed(uint32_t seed){stage::randomSeed=::randomSeed=uint16_t(seed);}
EMSCRIPTEN_KEEPALIVE int stage_replay_mode(){return int(replay::mode);}
EMSCRIPTEN_KEEPALIVE int stage_replay_frame(){return replay::frame;}
EMSCRIPTEN_KEEPALIVE void stage_replay_fps(float fps){if(std::isfinite(fps))replay::measuredFps=std::clamp(fps,0.f,255.f);}
EMSCRIPTEN_KEEPALIVE void stage_replay_clock(double seconds){replay_menu::wallTime=seconds;}
EMSCRIPTEN_KEEPALIVE int stage_replay_body_size(){return int(replay::exportBody().size());}
EMSCRIPTEN_KEEPALIVE const uint8_t* stage_replay_body_ptr(){return replay::body.data();}
EMSCRIPTEN_KEEPALIVE void stage_replay_metadata(const char*name,double timestamp,uint32_t score,float slowRate){replay::finishMetadata(name,uint64_t(std::max(timestamp,0.)),score,slowRate);}
EMSCRIPTEN_KEEPALIVE void stage_replay_finalize(const char*name,double timestamp,float slowRate){replay::finishMetadata(name,uint64_t(std::max(timestamp,0.)),stage::ui.score,slowRate);}
EMSCRIPTEN_KEEPALIVE void boot_replay_ready(int value){replay_menu::storageReady=value!=0;}
EMSCRIPTEN_KEEPALIVE int boot_replay_entry(int slot,const uint8_t*meta,const char*row,const char*saveRow){return replay_menu::setEntry(slot,meta,row,saveRow);}
EMSCRIPTEN_KEEPALIVE const int* boot_replay_save_state(){static int value[5];value[0]=replay_menu::saveSerial;value[1]=replay_menu::saveSlot;value[2]=replay_menu::waiting;value[3]=replay_menu::saveResult;value[4]=replay_menu::chosen;return value;}
EMSCRIPTEN_KEEPALIVE const char* boot_replay_name(){return replay_menu::name;}
EMSCRIPTEN_KEEPALIVE double boot_replay_timestamp(){return replay_menu::selectedTime;}
EMSCRIPTEN_KEEPALIVE void boot_replay_saved(int success){replay_menu::saved(success!=0);}

EMSCRIPTEN_KEEPALIVE int stage_bg_commands(){stage::buildMesh();return stage::mesh.size();}
// 0040df80: normal STD Clear and D3DRS_FOGCOLOR both read Stage+439c.
// STD opcode 13 writes a different global, not this render target clear color.
EMSCRIPTEN_KEEPALIVE const float* stage_bg_fog(){static float range[8];range[0]=stage::fogNear;range[1]=stage::fogFar;range[2]=range[5]=stage::fogChannel(stage::fogR);range[3]=range[6]=stage::fogChannel(stage::fogG);range[4]=range[7]=stage::fogChannel(stage::fogB);return range;}
EMSCRIPTEN_KEEPALIVE const stage::BgTriangle* stage_bg_buffer(){return stage::mesh.data();}
EMSCRIPTEN_KEEPALIVE const BootState* boot_state(){return &state;}
EMSCRIPTEN_KEEPALIVE const int* stage_preview_state(){static int out[6];out[0]=stage::previewSerial;out[1]=stage::previewDay;out[2]=stage::previewScene;out[3]=stage::previewCaptureSerial;out[4]=stage::previewRunSerial;out[5]=stage::previewCaptureCount;return out;}
EMSCRIPTEN_KEEPALIVE int boot_preview_revision(){return selectorPreviewRevision;}
EMSCRIPTEN_KEEPALIVE void boot_preview_available(int day,int scene,int available){if(state.screen==9&&state.page==day&&state.selected==scene+1)selectorChildSignal(selectorStatsScript(),98,available?2:57);}
EMSCRIPTEN_KEEPALIVE int boot_sound_count(){return int(soundEvents.size());}
EMSCRIPTEN_KEEPALIVE const int* boot_sound_buffer(){return reinterpret_cast<const int*>(soundEvents.data());}
EMSCRIPTEN_KEEPALIVE void boot_sound_consume(){soundEvents.clear();}
// FPS owner 0042bec0 queues "%2.1ffps" at (588,470); 0040ba50
// forces font1 (byte+0x42, advance6). It retains left/top alignment,
// scale1 and no extra shadow; ascii_1280 contains the original glyph pixels.
static float displayFps=0.f;static bool displayFpsVisible=false;
EMSCRIPTEN_KEEPALIVE void boot_fps(float fps,int visible){if(std::isfinite(fps)&&fps>=0)displayFps=fps;displayFpsVisible=visible!=0;}
static void drawFps(){
 if(!displayFpsVisible||state.screen!=11||!stage::status.active)return;
 CommandPriorityScope priority(78.f);char text[48];
 // 0042bf3a adds the original double constant 004c9dd0 before printf.
 std::snprintf(text,sizeof(text),"%2.1ffps",double(displayFps)+.05);
 const float rg=displayFps<30.f?80.f/255.f:displayFps<40.f?160.f/255.f:1.f;
 float x=588.f;for(const unsigned char*p=(const unsigned char*)text;*p;++p,x+=6.f){
  const auto*s=spriteFor(3,int(*p)+0x42);if(!s)continue;
  commands.push_back({float(3000+s->entry),s->x,s->y,s->w,s->h,x,470.f,s->w,s->h,0,1,rg,rg,1,0,31});
 }
}
// 0047f3c0 registers layers 24..30 interleaved with UI 35..41.
// 31..34 are not native global callbacks; layer34 is retained for the
// reconstructed text overlay until its own owner callback is mapped.
static float drawPriority(float layer){static constexpr int priority[42]={5,7,9,10,11,13,16,18,19,20,21,23,26,27,30,31,33,35,38,40,43,44,50,52,55,57,59,61,74,76,79,80,80,80,60,56,58,60,62,75,77,80};int n=int(layer);return n>=0&&n<42?float(priority[n]):layer+42;}
EMSCRIPTEN_KEEPALIVE int boot_commands(){
 commands.clear();commandPriorities.clear();std::vector<DrawVM> order;order.reserve(used);
 if(stage::status.active){
  // 00471650 supplies independent raster/projection offsets. Native draw82
  // clears them after submission; repeated RAF paints reuse this frame's copy.
  const auto&shake=native_screen_shake::capture(state.frame);CommandPriorityScope priority(0.f);
  commands.push_back({-429.f,shake.x,shake.y,shake.projectionX,shake.projectionY,0,0,0,0,0,0,0,0,0,0,0});
 }
 if(stage::status.active){stage::buildDrawMesh();for(const auto&pass:stage::backgroundDrawPasses){
  uintptr_t address=reinterpret_cast<uintptr_t>(stage::drawMesh.data())+size_t(pass.offset)*sizeof(stage::BgTriangle);CommandPriorityScope priority(pass.pass==0?3.f:6.f);
  // Split pointers into exact 16-bit floats. Each STD owner retains its own fog.
  commands.push_back({-427.f,float(address&65535),float((address>>16)&65535),float(pass.count),float(pass.flags),pass.near,pass.far,pass.r,pass.g,pass.b,float(pass.pass),0,0,0,0,0});
 }stage::backgroundDrawTransition();}
 // Embedded/manual VMs are drawn by their owner; global instances enter
 // the per-layer chain only when visited by 00483740/00483830 that frame.
 stage::collectManualDraws(order);
 for(int d=1;d<=2;d++)order.insert(order.end(),vmDraw[d].begin(),vmDraw[d].end());
 screen_transition::collectDraws(order);
 for(const auto&entry:order){CommandPriorityScope commandPriority(entry.priority);int k=entry.id,drawLayer=entry.layer;if(stage::status.active&&(drawLayer==31||drawLayer==32))continue;if(k<0){if(!screen_transition::drawSpecial(k))stage::drawManualSpecial(k);continue;}auto&v=vms[k];if(stage::status.active&&v.bank==5&&v.script>=58&&v.script<=64)continue;bool proceduralMode=v.renderMode>=16&&v.renderMode<=22;bool dualAlpha=(!proceduralMode&&v.colorMode)||v.renderMode==17||v.renderMode==20||v.renderMode==22;if(!v.alive||!v.visible||!v.scriptVisible||!v.flag316||(v.sprite<0&&!proceduralMode)||(v.renderMode!=17&&v.alpha<=0&&(!dualAlpha||v.alpha2<=0)))continue;
  // FUN_00460540: the options page replaces digit sprites by decimal place.
  int sprite=v.spriteOverride>=0?v.spriteOverride:v.sprite;
  if(v.bulletType>=0&&v.bulletType<43){auto&t=native_data::bulletTypes[v.bulletType];int index=4*v.bulletColor+sprite;if(t.sprites[0]>=0&&index>=0&&index<64)sprite=t.sprites[index];}
  if(v.bank==1&&v.parent>=0&&vms[v.parent].script==1){
   int id=v.script,first=-1,value=state.bgm,base=36;
   if(id>=25&&id<=27)first=25;
   else if(id>=29&&id<=31){first=29;base=47;}
   else if(id>=33&&id<=35){first=33;value=state.se;}
   else if(id>=37&&id<=39){first=37;value=state.se;base=47;}
   if(first>=0){int divisor=(id-first==0)?100:((id-first==1)?10:1);sprite=base+(value/divisor)%10;}
  }
  // 00461870: foreground 53..60, shadow 61..68; both use sprite base 0x24.
  if(v.bank==1&&v.parent>=0&&vms[v.parent].script==2){int id=v.script;if(id>=53&&id<=68){int digit=(id-53)%8,row=digit/2;sprite=36+(keyButtons[row]/(digit%2?1:10))%10;}}
  if(state.screen==9&&v.bank==1&&v.parent>=0&&vms[v.parent].script==110){if(v.script>=115&&v.script<=124&&v.script-115>=menu_data::days[state.page])continue;if(v.script>=125&&v.script<=134&&v.script-125>=menu_data::days[state.page])continue;}
  Sprite procedural{0,0,0,0,v.radius,v.thickness};const Sprite*s=proceduralMode?&procedural:nullptr;for(auto&sp:banks[v.bank].sprites)if(sp.id==sprite&&!proceduralMode){s=&sp;break;}if(!s)continue;
  float factor=(v.hires||v.resolution==2)?.5f:1.f,x=(v.x+v.offsetX+v.motionX)*factor,y=(v.y+v.offsetY+v.motionY)*factor,sx=v.sx*v.scale2X,sy=v.sy*v.scale2Y,rotation=v.rot;
  bool spatial=v.renderMode==8||v.renderMode==15;
  // 0047c6d0 builds mode 8 from this VM's scale/XYZ rotation. Its parent
  // contributes position only; the pivot is subtracted before parent translation.
  if(spatial){x-=v.pivotX*factor*sx;y-=v.pivotY*factor*sy;}
  else if(v.parent>=0){auto&p=vms[v.parent];sx*=p.sx*p.scale2X;sy*=p.sy*p.scale2Y;rotation+=p.rot;}
  int parent=v.parent,child=k;bool visible=true;
  for(int depth=0;parent>=0&&depth<30;depth++){auto&p=vms[parent];if(!p.alive||!p.visible){visible=false;break;}if(vms[child].rotateChildPosition){float co=std::cos(p.rot),si=std::sin(p.rot),nx=x*co-y*si;y=x*si+y*co;x=nx;}float f=(p.hires||p.resolution==2)?.5f:1.f;x+=(p.x+p.offsetX+p.motionX)*f;y+=(p.y+p.offsetY+p.motionY)*f;child=parent;parent=p.parent;}if(!visible)continue;
  float w=s->w*factor*sx,h=s->h*factor*sy;
  if(v.colorMode&&!proceduralMode)commands.push_back({-423.f,float(spatial?1:v.colorMode),v.r2/255.f,v.g2/255.f,v.b2/255.f,v.alpha2/255.f,0,0,0,0,0,0,0,0,0,float(drawLayer)});
  // 0047a0b0 / 00477c60 / 00479d50: UV offsets are normalized texture
  // coordinates; addressing and annulus blend are per VM, not per texture.
  if(!proceduralMode&&(v.pointFilter||v.uvOffsetX!=0||v.uvOffsetY!=0||v.uvScaleX!=1||v.uvScaleY!=1||v.wrapU||v.wrapV||v.renderMode==9||v.renderMode==13||v.renderMode==14))
   commands.push_back({-424.f,v.uvOffsetX,v.uvOffsetY,v.uvScaleX,v.uvScaleY,float(v.wrapU),float(v.wrapV),float(v.blend),float(v.ivars[1]),float(v.pointFilter),0,0,0,0,0,float(drawLayer)});
  // 00477c60 modes 9/13/14: thickness and radius are scale values, not sprite dimensions.
  if(v.renderMode==9||v.renderMode==13||v.renderMode==14){float sweep=v.renderMode==9?6.283185307f:v.rx,angle=rotation-(v.renderMode==13?sweep*.5f:0);
   // Keep texture and segment count separate: native scripts use 128+ segments.
   commands.push_back({-431.f,float(v.bank*1000+s->entry),float(v.segments),0,0,0,0,0,0,0,0,0,0,0,0,float(drawLayer)});
   commands.push_back({-1000000.f,s->x,s->y,s->w,s->h,x,y,sy*factor,sx*factor,angle,v.alpha/255.f,v.r/255.f,v.g/255.f,v.b/255.f,sweep,float(drawLayer)});continue;}

  if(v.renderMode==16||v.renderMode==20||v.renderMode==21||v.renderMode==22){bool solid=v.renderMode==16||v.renderMode==21;
   // 0047ddce..0047de23 use primary scales, without scale2.
   w=s->w*factor*v.sx;h=s->h*factor*v.sy;if(v.parent>=0){w*=vms[v.parent].sx;h*=vms[v.parent].sy;}
   auto rectangle=[&](float height,float alpha,float alpha2){commands.push_back({-606.f,float(v.anchorX+4*v.anchorY+16*v.blend),(solid?v.r:v.r2)/255.f,(solid?v.g:v.g2)/255.f,(solid?v.b:v.b2)/255.f,x,y,w,height,rotation,std::clamp(alpha/255.f,0.f,1.f),v.r/255.f,v.g/255.f,v.b/255.f,std::clamp(alpha2/255.f,0.f,1.f),float(drawLayer)});};
   // 0047e570: the soft edge is a same-width rectangle one raster pixel
   // taller, drawn first with the packed alpha byte shifted right by one.
   if(v.renderMode==21||v.renderMode==22)rectangle(h+.5f,float((int(v.alpha)&255)>>1),float((int(solid?v.alpha:v.alpha2)&255)>>1));
   rectangle(h,v.alpha,solid?v.alpha:v.alpha2);continue;
  }
  if(v.renderMode==17||v.renderMode==18||v.renderMode==19){commands.push_back({v.renderMode==17?-604.f:(v.renderMode==18?-605.f:-611.f),float(v.segments+8192*v.blend),v.r2/255.f,v.g2/255.f,v.b2/255.f,x,y,w,v.renderMode==17?v.alpha2/255.f:h,rotation,std::clamp(v.alpha/255.f,0.f,1.f),v.r/255.f,v.g/255.f,v.b/255.f,0,float(drawLayer)});continue;}
  // 0047db40: modes 0/2 use the axis-aligned 0047aae0; 1/3 use only Z.
  if(v.renderMode==0||v.renderMode==2)rotation=0;
  if(spatial){
   // 004831e0 switches layer 3..19 to the 408x472 camera, 00483430
   // uses the 384x448 camera for 20..23; ordinary UI uses 640x480.
   float cameraHeight=(drawLayer>=3&&drawLayer<20)?472.f:((drawLayer>=20&&drawLayer<24)||drawLayer==27||drawLayer==38)?448.f:480.f;
   commands.push_back({-425.f,v.rx,v.ry,float(v.rotationOrder),v.z+v.motionZ,float(v.anchorX),float(v.anchorY),float(v.zWrite),cameraHeight,0,0,0,0,0,0,float(drawLayer)});
  }else{
   float cx=(v.anchorX==0?0:v.anchorX==1?w*.5f:-w*.5f)-v.pivotX*factor*sx,cy=(v.anchorY==0?0:v.anchorY==1?h*.5f:-h*.5f)-v.pivotY*factor*sy;
   x+=cx*std::cos(rotation)-cy*std::sin(rotation)-w*.5f;y+=cx*std::sin(rotation)+cy*std::cos(rotation)-h*.5f;
  }
  int texture=v.bank*1000+s->entry;float x0=s->x,y0=s->y;
  // 0047a0b0 translates quad modes only. Camera3 remains active from STD
  // draw3 through draw42; camera1 spans43..50, then ASCII draw51 selects
  // the fullscreen camera. Procedural fans/strips and 3D quads bypass it.
  if(stage::status.active&&v.renderMode>=0&&v.renderMode<=7){float priority=entry.priority>=0?entry.priority:drawPriority(float(drawLayer));const auto&shake=native_screen_shake::cachedOffset;
   float dx=priority>=3&&priority<43?shake.x:priority>=43&&priority<51?shake.projectionX:0.f,dy=priority>=3&&priority<43?shake.y:priority>=43&&priority<51?shake.projectionY:0.f;
   if(v.renderMode==0&&(dx!=0||dy!=0)){float scale=priority>=43?2.f:1.f,left=(std::nearbyint((x+dx)*scale)-std::nearbyint(x*scale))/scale,top=(std::nearbyint((y+dy)*scale)-std::nearbyint(y*scale))/scale;
    // 0047a183..0047a1e5 rounds both opposite edges independently. Animated
    // fractional dimensions can make their displacement differ by one pixel.
    w+=(std::nearbyint((x+w+dx)*scale)-std::nearbyint((x+w)*scale))/scale-left;
    h+=(std::nearbyint((y+h+dy)*scale)-std::nearbyint((y+h)*scale))/scale-top;dx=left;dy=top;
   }
   x+=dx;y+=dy;
  }
  if(v.textKey>=0){texture=v.textKey;x0=y0=0;}
  if(v.bank==4&&s->id==9&&v.textKey<0){texture=70001+state.selected;x0=y0=0;}
  if(state.screen==9&&v.bank==1&&s->entry==1)texture=71001+state.page;
  commands.push_back({float(texture),x0,y0,s->w,s->h,x,y,w,h,rotation,std::clamp(v.alpha/255.f,0.f,1.f),v.r/255.f,v.g/255.f,v.b/255.f,float(v.blend),float(drawLayer)});
 }if(stage::status.active)stage::overlay();else menuOverlay();drawFps();std::vector<size_t> indices(commands.size());for(size_t k=0;k<indices.size();k++)indices[k]=k;
 auto priority=[&](size_t k){return k<commandPriorities.size()&&commandPriorities[k]>=0?commandPriorities[k]:drawPriority(commands[k].layer);};
 std::stable_sort(indices.begin(),indices.end(),[&](size_t a,size_t b){return priority(a)<priority(b);});std::vector<Command> sorted;sorted.reserve(commands.size()+4);int previousShakePhase=-1;
 for(size_t k:indices){float p=priority(k);int phase=p<15?0:p<25?1:p<42?2:3;
  // Preserve exact owner priorities, including manual draws, across the
  // flattened command ABI. Metadata does not reset pending tint/UV state.
  if(stage::status.active&&commands[k].texture!=-429.f&&phase!=previousShakePhase){sorted.push_back({-430.f,p,0,0,0,0,0,0,0,0,0,0,0,0,0,0});previousShakePhase=phase;}
  sorted.push_back(commands[k]);
 }commands.swap(sorted);return commands.size();}
EMSCRIPTEN_KEEPALIVE const Command* boot_draw_buffer(){return commands.data();}
}
