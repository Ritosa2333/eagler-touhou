#include "OriginalFeatures.h"
#include "OriginalMath.h"
#include "../Game.h"
#include <algorithm>
#include <cstdlib>
#include <cmath>
#include <fstream>
#include <filesystem>
#include <string>
#include <stdexcept>
#include <iostream>
namespace th5w { namespace original {
namespace {constexpr double pi=3.1415926535897932384626433832795;
RunStats stats;DemoState demo;int frameDelay=1;
uint32_t Fraction(uint16_t total,uint16_t share){return total?(total==share?1000000u:(1000000u/total)*share):0;}
void ReadDemo(int file){char name[16];sprintf_s(name,"DEMO%d.REC",file);auto& pack=CGame::s_pCurGame->m_th5Dat2;const int idx=pack.GetChildFileIndex(name);demo.data.clear();if(idx>=0){auto* p=pack.GetChildFileContentPointer(idx);const int n=pack.GetChildFileLength(idx);demo.data.assign(p,p+n);}}
}
float PatternOffsetX(float angle,float radius){
 return BossGeometryEnabled()?float(math::X(int(angle),int(radius))):float(std::cos(angle/256.0f*2*pi))*radius;
}
float PatternOffsetY(float angle,float radius){
 return BossGeometryEnabled()?float(math::Y(int(angle),int(radius))):float(std::sin(angle/256.0f*2*pi))*radius;
}
RunStats& Stats(){return stats;}
void BeginTimingFrame(){frameDelay=1;}
void RequestSlowdown(int factor){if(frameDelay<factor)frameDelay=factor;}
int FrameDelay(){return frameDelay;}
void BulletSlowdown(int bullets,int frame,int difficulty,int playperf){
 // ReC98 th04/main/bullet/update.cpp (GAME=4): threshold = 24 + playperf + rank * 8.
 if(!CGame::GVar().m_runTurboMode&&!(frame&1)&&bullets>=24+playperf+difficulty*8)frameDelay=2;
}
void BeginRun(){if(!demo.active)demo.number=0;stats=RunStats();const auto& g=CGame::GVar();stats.initialLives=g.m_nCurLife;stats.initialBombs=g.m_nCurBomb;stats.difficulty=g.m_playDifficulty;stats.stage=g.m_playStage;stats.turbo=g.m_runTurboMode;BeginTimingFrame();}
void Frame(bool scrolling,int score){if(scrolling)++stats.stdFrames;stats.highestScore=(std::max)(stats.highestScore,score*10);}
void CompleteFrame(){++stats.frames;stats.pendingFrame=true;}
void PausedFrame(){++stats.frames;++stats.slowFrames;stats.pendingFrame=false;}
// ReC98 th04_main.asm:404-419 & slowdown.cpp: only increment slow_frames when
// elapsed VSyncs reached slowdown_factor BEFORE waiting, not merely because factor>1.
// TX_BLINK is a property of the master GDC. An untimed simulation
// starts on the first visible scan, preserving the old deterministic phase.
static unsigned tramVSync=TramFirstVisibleScan;
unsigned& TramVSync(){return tramVSync;}
void SampleDisplayTime(double elapsedMs){
    // 24 kHz PC-98 timing: DOSBox-X vga.cpp:1311-1313, vga_draw.cpp:6488.
    // One scan per 106 character clocks x 8 dots x 440 raster lines.
    constexpr double scansPerMs=21052600.0/(106*8*440*1000.0);
    tramVSync=static_cast<unsigned>(static_cast<uint64_t>(elapsedMs*scansPerMs));
}
bool TramBlinkVisible(int stageFrame){
    // PC-98 GDC master: state 0 masks blinking glyphs, states 1..3 show
    // them. A stage trace can start at any point in the 128-scan cycle.
    if (stageFrame>=0 && TraceReplayActive()) {
        const auto& scans=Trace().displayScans;
        if (size_t(stageFrame)<scans.size()) return (scans[stageFrame]&127u)>=TramFirstVisibleScan;
    }
    return (tramVSync&127u)>=TramFirstVisibleScan;
}
void RenderTiming(bool slow){
#ifdef __EMSCRIPTEN__
    const auto& g=CGame::GVar();
    const bool replayInputDrivesTram=g.m_bReplayMode && g.m_replay.ReadStage()>=0;
    if (!replayInputDrivesTram)
#endif
        tramVSync+=static_cast<unsigned>(FrameDelay());
    if(stats.pendingFrame&&slow)++stats.slowFrames;
    stats.pendingFrame=false;
}
void EndStage(int stage,int score,bool clear,bool allMissed){
 const auto& g=CGame::GVar();
 stats.stage=stage;
 // MAIN 3720-3729 copies all eight digits. MAINE 904-930 draws the
 // continues digit on the verdict screen as well as on the ranking.
 stats.finalScore=score*10+g.m_nContinueUsed;
 stats.highestScore=(std::max)(stats.highestScore,stats.finalScore);
 if(stage<6)stats.stageScores[stage]=stats.finalScore;
 const bool stage5End=clear&&stage==4&&(g.m_playDifficulty==0||g.m_nContinueUsed>0);
 if(allMissed && stage==5){
  stats.endSequence=2;
  stats.complete=true;
 }else if(clear&&(stage>=5||stage5End)){
  stats.endSequence=stage==6?1:((stage5End||g.m_nContinueUsed)?2:3);
  stats.complete=true;
 }
}
void ItemSpawned(){++stats.itemsSpawned;}void ItemCollected(bool point,bool maxPoint){++stats.itemsCollected;if(point)++stats.points;if(maxPoint)++stats.maxPoints;}
void EnemyGone(bool killed){++stats.enemiesGone;if(killed)++stats.enemiesKilled;}void Miss(){++stats.misses;}void Bomb(){++stats.bombs;}
Verdict Evaluate(const RunStats& s){
 // ReC98 th04_maine.asm: sub_B9F2 & sub_BB81 (TH04 UDE.PI verdict formula)
 Verdict v;const int rank=s.stage==6?4:s.difficulty;
 const uint16_t total=s.stage==6?12000:44000;
 const bool fullClear=(s.stage==6)?(s.endSequence==1):(s.endSequence==3);
 const uint16_t done=fullClear?total:s.stdFrames;
 v.fractions[0]=Fraction(total,done);v.fractions[1]=Fraction(s.enemiesGone,s.enemiesKilled);v.fractions[2]=Fraction(s.itemsSpawned,s.itemsCollected);v.fractions[3]=Fraction(s.points,s.maxPoints);
 const int lives=(std::max)(0,(std::min)(5,s.initialLives-1));const int liveBonus[]={2500,2000,1500,1000,500,0};
 uint32_t spirit=uint32_t(liveBonus[lives]+(s.initialBombs==0?2500:s.initialBombs==1?1500:0)+(s.turbo?2000:0));
 if(s.graze>0)spirit+=uint16_t(s.graze*2);
 const uint32_t missSpan=s.itemsSpawned==s.itemsCollected?0u:(1000000u-v.fractions[2])/100u;
 // ReC98 th04_maine.asm:1097-1099,1200-1209: seed master.lib PRNG from resident->rand
 demo.seed=CGame::GVar().m_titleRandSeed;
 if(missSpan>0)spirit+=uint32_t(IRandom())%missSpan;
 v.fractions[4]=(std::min)(1000000u,spirit*100u);
 v.fractions[5]=Fraction(uint16_t(s.frames/10),uint16_t(s.slowFrames/10));
 int skill=int((v.fractions[0]+v.fractions[1]+v.fractions[2]+v.fractions[3]+v.fractions[4]+v.fractions[5])/5u);
 if(s.finalScore>=90000000)skill+=600000;
 else{
  const int d6=(s.finalScore/1000000)%10;
  const int d7=(s.finalScore/10000000)%10;
  skill+=d6*10000;
  if(d7>3)skill+=(d7-3)*100000;
 }
 const int caps[]={800000,1000000,1200000,1400000,1500000};int cap=caps[rank];
 const int rankBonus[]={-50000,0,150000,300000,450000};skill+=rankBonus[rank];
 const int sb[]={50000,25000,0,0,0,0},cb[]={100000,50000,0,-25000,-50000,-75000};skill+=sb[lives];cap+=cb[lives];
 if(s.initialBombs==0){skill+=50000;cap+=100000;}else if(s.initialBombs==1){skill+=20000;cap+=50000;}
 if(!s.turbo)skill-=100000;
 skill-=(s.misses>=15?300000:int(s.misses)*20000)+(s.bombs>=30?90000:int(s.bombs)*3000);
 if(s.endSequence<1){if(rank!=4)skill/=2;else skill-=200000;}
 else if(s.endSequence==2)cap-=100000;
 v.maximum=cap;v.skill=(std::max)(0,(std::min)(cap,skill));v.valid=(s.frames>>1)>s.slowFrames;
 v.row=v.skill>=1500000?0:v.skill>=1350000?1:v.skill>=1200000?2:v.skill>=1050000?3:v.skill==0?25:24-v.skill/50000;
 if(s.endSequence==3||s.endSequence==1)v.comment=rank==0?4:s.finalScore<80000000?1:s.misses>=6?7:s.legacyUnknown>=15?8:0;
 else if(s.endSequence==2)v.comment=2;else v.comment=s.bombs<=s.misses*2?5:s.stage>=4&&s.points<=350?6:3;
 return v;
}
namespace {
bool UsesCombatRevision(CombatRevision revision){
 return CGame::GVar().m_replay.m_combatRevision>=revision;
}
}
bool BossGeometryEnabled(){return UsesCombatRevision(OriginalBossGeometry);}
bool MotionEnabled(){return UsesCombatRevision(OriginalMotion);}
bool BombAndRageEnabled(){return UsesCombatRevision(OriginalBombAndRage);}
bool StageRulesEnabled(){return UsesCombatRevision(OriginalStageRules);}
DemoState& Demo(){return demo;}bool DemoActive(){return demo.active;}
int IRandom(){demo.seed=demo.seed*0x015a4e35u+1;return int((demo.seed>>16)&32767);}
#ifdef TH05_BROWSER_TESTS
bool auditRandom=false;
#endif
int Random(){
 // ReC98 th04/math/randring.inc + th02/math/randring[bss].asm:
 // word ptr _randring[bx] is read BEFORE inc byte ptr _randring_p, so at index 255
 // the high byte reads the current cursor byte (255).
 const unsigned int i=demo.ringIndex;const int value=demo.ring[i]|((i==255?demo.ringIndex:demo.ring[i+1])<<8);++demo.ringIndex;return value;
}
void ResetStageRng(uint32_t seed){
 // th04_main.asm session_init: randring_fill -> items_init -> sparks_init.
 // A trace supplies post-init state; ApplyTraceStart restores it after constructors.
 if(traceRngActive)return;
 demo.bulletTemplateAngle=0;demo.seed=seed;
 for(int i=255;i>=0;i--)demo.ring[i]=static_cast<unsigned char>(IRandom());
 demo.ringIndex=0;demo.itemDropIndex=static_cast<unsigned char>(IRandom()&15);
}
void RefillStageRngFromLivePrng(){
 // ReC98 th04_main.asm:320-325,943: sequential stage advance continues live PRNG
 // state into randring_fill without reseeding from the initial stage seed array.
 if(traceRngActive)return;
 for(int i=255;i>=0;i--)demo.ring[i]=static_cast<unsigned char>(IRandom());
 demo.ringIndex=0;demo.itemDropIndex=static_cast<unsigned char>(IRandom()&15);
}
void StopDemo(bool reset){demo.active=false;demo.data.clear();demo.index=0;demo.extraPart2=false;if(reset)demo.number=0;}
bool StartDemo(bool extra){
 // ReC98 th04/op/start.cpp + th04/main/demo.cpp:
 // TH04 cycles DEMO1.REC..DEMO4.REC (each 4000 frames x 2 bytes = 8000 bytes),
 // with fixed Hard difficulty, power=128, playperf=20 after Hard setup, seed=318, and no Extra demo.
 if(extra){demo.number=0;return false;}
 auto& g=CGame::GVar();
 demo.number=demo.number%4+1;
 demo.frames=4000;
 demo.extraPart2=false;
 demo.index=0;
 ReadDemo(demo.number);
 if(demo.data.size()!=size_t(demo.frames*2)){StopDemo();return false;}
 static constexpr int kStages[4]={3,0,2,1};
 static constexpr int kCharas[4]={0,1,0,1};
 static constexpr int kShots[4]={0,0,1,1};
 const int slot=demo.number-1;
 g.m_bReplayMode=g.m_bPracticeMode=false;
 g.m_playChara=kCharas[slot];
 g.m_playShotType=kShots[slot];
 g.m_playStage=kStages[slot];
 g.m_playDifficulty=2;
 demo.active=true;
 g.OnBeginGame();
 g.m_nCurLife=3;
 g.m_nCurBomb=3;
 g.m_nBombOnMiss=3;
 g.m_curPower=128;
 g.m_curDream=0;
 g.m_curScore=g.m_totalNPointItem=0;
 g.m_playerPerformance=20;
 g.m_runTurboMode=true;
 g.m_randomSeed[g.m_playStage]=318;
 g.m_nContinueLimit=0;
 g.DisableReplaySave();
 ResetStageRng(318);
 return true;
}
bool DemoInput(unsigned short live,unsigned short& input,int stageFrame){
 if(!demo.active)return false;
 // ReC98 th04/main/demo.cpp:46-53 & hardware/input_s.asm:142-150:
 // key_det excludes Shift (0x40) and Ctrl (0x80); index DemoBuf by stage_frame.
 const unsigned short det=live&static_cast<unsigned short>(~0xC0);
 const int idx=(stageFrame>=0)?stageFrame:demo.index;
 if(det!=0||idx>=demo.frames-4)return false;
 input=demo.data[idx]|(demo.data[demo.frames+idx]?64:0);
 demo.index=idx+1;
 return true;
}
void DemoDialogueEnded(){if(demo.active&&demo.number==5&&!demo.extraPart2){ReadDemo(5);demo.index=0;demo.extraPart2=true;}}
// Flat JSONL reader for the recorder schema, not a general JSON parser.
namespace {
TraceStart trace;
bool traceReplay=false,liveMirror=false;
int liveBody=-1;
TraceInput liveInput;
std::ofstream traceDump;
std::string Value(const std::string& line,const char* key,bool required=true){
 const std::string token=std::string("\"")+key+"\"";
 size_t p=0;
 // Match a field name followed by ':', not a string value such as type:"frame".
 while((p=line.find(token,p))!=std::string::npos){
  const size_t colon=line.find_first_not_of(" \t",p+token.size());
  if(colon!=std::string::npos&&line[colon]==':'){p=colon;break;}
  p+=token.size();
 }
 if(p==std::string::npos){if(required)throw std::runtime_error("Trace missing "+token);return {};}
 p=line.find_first_not_of(" \t",p+1);if(p==std::string::npos)throw std::runtime_error("Bad trace value");
 if(line[p]=='\"'){const auto end=line.find('\"',p+1);if(end==std::string::npos)throw std::runtime_error("Bad trace string");return line.substr(p+1,end-p-1);}
 return line.substr(p,line.find_first_of(",} \r\n",p)-p);
}
long long Number(const std::string& line,const char* key){const auto v=Value(line,key);size_t n=0;const auto x=std::stoll(v,&n);if(n!=v.size())throw std::runtime_error("Non-integer trace field");return x;}
std::vector<unsigned char> Hex(const std::string& s){
 if(s.size()%2)throw std::runtime_error("Odd trace hex length");std::vector<unsigned char> out;
 for(size_t i=0;i<s.size();i+=2){size_t n=0;const auto b=std::stoul(s.substr(i,2),&n,16);if(n!=2)throw std::runtime_error("Bad trace hex");out.push_back(static_cast<unsigned char>(b));}return out;
}
}
bool traceRngActive=false;
TraceStart& Trace(){return trace;}
bool TraceReplayActive(){return traceReplay;}
// Display timing only. Never change the simulation tick, replay inputs or RNG.
static void LoadDisplayClock(const char* path){
 std::ifstream in(std::filesystem::u8path(path));
 std::string magic;
 int segment=0;
 size_t count=0;
 uint32_t scan=0;
 if (!(in>>magic>>segment>>count>>scan) || magic!="T4CLK1" ||
     segment!=trace.segment || count!=trace.inputs.size() || !count)
  throw std::runtime_error("Display clock does not match trace");
 auto& scans=trace.displayScans;
 scans.assign(count,1u);
 scans[0]=scan;
 size_t previous=0;
 while (in>>std::ws && !in.eof()) {
  size_t frame=0;
  uint32_t delta=0;
  if (!(in>>frame>>delta) || frame<=previous || frame>=count || delta<2)
   throw std::runtime_error("Invalid display clock interval");
  scans[frame]=delta;
  previous=frame;
 }
 for (size_t i=1;i<count;++i) {
  scans[i]+=scans[i-1];
  if (scans[i]<=scans[i-1]) throw std::runtime_error("Display clock overflow");
 }
}
void LoadTrace(const char* path,int segment,int playperf,int turbo){
 traceReplay=false;traceRngActive=false;trace=TraceStart();trace.segment=segment;
 std::ifstream f(std::filesystem::u8path(path));if(!f)throw std::runtime_error("Cannot open golden trace");
 std::string line,init,config;std::vector<std::pair<int,TraceInput>> frames;
 while(std::getline(f,line)){
  const auto type=Value(line,"type");
  if(type=="session"){config=Value(line,"miko_cfg_hex",false);continue;}
  if(Value(line,"segment",false).empty()||Number(line,"segment")!=segment)continue;
  if(type=="stage_init"){if(!init.empty())throw std::runtime_error("Duplicate stage_init");init=line;}
  if(type=="frame"){
   const int frame=int(Number(line,"frame"));if(!frames.empty()&&frame<=frames.back().first)throw std::runtime_error("Non-monotonic trace frames");
   if(frame<0)throw std::runtime_error("Negative trace frame");
   const bool candidate=!Value(line,"input_key_det",false).empty();
   frames.push_back({frame,{static_cast<unsigned short>(Number(line,candidate?"input_key_det":"key_det")),static_cast<unsigned char>(Number(line,!Value(line,"input_shift",false).empty()?"input_shift":"shift")),false}});
   if(!Value(line,"boundary_gap",false).empty()&&Number(line,"boundary_gap")>1)
    std::cerr<<"[trace] WARNING: boundary_gap="<<Number(line,"boundary_gap")<<" at body "<<frame<<"; capture is incomplete.\n";
  }
 }
 if(init.empty()||frames.empty())throw std::runtime_error("Trace segment "+std::to_string(segment)+" not found or incomplete (need stage_init and frame rows)");
 LoadTraceStart(init,config,playperf,turbo);
 size_t i=0;int missing=0,firstMissing=-1;
 for(int n=0;n<=frames.back().first;++n){
  if(i<frames.size()&&frames[i].first==n)trace.inputs.push_back(frames[i++].second);
  else {TraceInput unknown;unknown.interpolated=true;trace.inputs.push_back(unknown);++missing;if(firstMissing<0)firstMissing=n;}
 }
 if(missing)std::cerr<<"[trace] WARNING: "<<missing<<" missing input bodies (first="<<firstMissing<<"); using unknown 0/0, NOT holding or shifting captured inputs.\n";
 if(const char* clockPath=std::getenv("TH04_TRAM_CLOCK")) LoadDisplayClock(clockPath);
 traceReplay=true;
}
void LoadTraceStart(const std::string& init,const std::string& config,int playperf,int turbo){
 liveMirror=false;traceReplay=false;traceRngActive=false;trace=TraceStart();
 if(!Value(init,"segment",false).empty())trace.segment=int(Number(init,"segment"));
 if(Number(init,"frame")!=0)throw std::runtime_error("Segment must contain frame-zero stage_init (transition fragments are not replayable)");
 const auto res=Hex(Value(init,"resident_hex"));if(res.size()<64||std::string(res.begin(),res.begin()+11)!=std::string("HUMAConfig\0",11))throw std::runtime_error("Invalid TH04 resident prefix");
 // Borland byte-packed GAME=4 resident_t; long=4, int=2, bool=1.
 trace.stage=int(Number(init,"stage"));trace.difficulty=res[15];trace.chara=res[18]-'0';trace.shot=res[25];
 trace.creditLives=res[12];trace.creditBombs=res[14];trace.lives=res[11];trace.bombs=res[13];trace.misses=res[49];trace.bombsUsed=res[50];trace.demo=res[62];
 if(trace.stage!=res[17]||trace.stage<0||trace.stage>6||trace.difficulty>4||trace.chara<0||trace.chara>1||trace.shot>1)throw std::runtime_error("Invalid trace resident selection");
 if(trace.demo)trace.difficulty=2;
 if(!Value(init,"rank",false).empty())trace.difficulty=int(Number(init,"rank"));
 if(trace.difficulty<0||trace.difficulty>4)throw std::runtime_error("Invalid live trace rank");
 trace.power=int(Number(init,"power"));trace.score=int(Number(init,"score"));trace.pendingScore=int(Number(init,"score_delta"));trace.continues=trace.score%10;
 for(const char* key:{"playperf_min","playperf_max","score_delta_frame","extends_gained","stage_point_items","stage_graze","dream","dream_score","item_playperf_raise","item_playperf_lower","bullet_template_angle","item_drop_cycle","miss_time","bombing","bomb_frame","player_input_prev","option_x","option_y","shot_hit_counter","power_overflow","audit_menu_shot"})
  if(!Value(init,key,false).empty())trace.carried[key]=int(Number(init,key));
 if(!Value(init,"continues",false).empty())trace.continues=int(Number(init,"continues"));
 if(!Value(init,"lives",false).empty())trace.lives=int(Number(init,"lives"));
 if(!Value(init,"bombs",false).empty())trace.bombs=int(Number(init,"bombs"));
 trace.px=int(Number(init,"px"));trace.py=int(Number(init,"py"));trace.hit=int(Number(init,"hit"));trace.invinc=int(Number(init,"invinc"));trace.respawn=int(Number(init,"respawn"));
 trace.seed=uint32_t(Number(init,"lcg_seed"));trace.ringP=static_cast<unsigned char>(Number(init,"ring_p"));const auto ring=Hex(Value(init,"randring_hex"));if(ring.size()!=256)throw std::runtime_error("Trace randring must be 256 bytes");std::copy(ring.begin(),ring.end(),trace.ring);
 const int initialPerf[]={16,16,20,22,16};trace.playperf=initialPerf[trace.difficulty];trace.playperfKnown=trace.stage==0||trace.demo!=0;
 if(!Value(init,"playperf",false).empty()){trace.playperf=int(Number(init,"playperf"));trace.playperfKnown=true;}
 if(playperf>=0){trace.playperf=playperf;trace.playperfKnown=true;}
 if(res.size()>73){trace.residentTurbo=res[73];trace.turbo=res[73];trace.turboKnown=true;}
 else if(!config.empty()){const auto cfg=Hex(config);if(cfg.size()>=6){trace.turbo=cfg[5]!=0;trace.turboKnown=true;}}
 if(trace.demo){trace.turbo=1;trace.turboKnown=true;}
 if(!Value(init,"turbo_mode",false).empty()){trace.turbo=int(Number(init,"turbo_mode"));trace.turboKnown=true;}
 if(turbo>=0){trace.turbo=turbo;trace.turboKnown=true;}
 if(!trace.playperfKnown)std::cerr<<"[trace] WARNING: playperf absent for carried stage; assuming "<<trace.playperf<<". Use --trace-playperf; exact initialization cannot be certified.\n";
 if(!trace.turboKnown)std::cerr<<"[trace] WARNING: turbo absent; assuming Turbo. Use --trace-turbo.\n";
 if(trace.stage>0&&!trace.demo&&trace.carried.empty())std::cerr<<"[trace] WARNING: v1 carried item-rank/score-animation state absent; best-effort initialization.\n";
 traceReplay=true;
}
void BeginLiveMirror(const std::string& init){
 EndLiveMirror();std::string row=init;
 auto add=[&](const char* key,const std::string& value){if(Value(row,key,false).empty()){const auto end=row.find_last_of('}');if(end==std::string::npos)throw std::runtime_error("Bad stage_init object");row.insert(end,std::string(",\"")+key+"\":"+value);}};
 auto number=[&](const char* key,int fallback){return Value(row,key,false).empty()?fallback:int(Number(row,key));};
 // Direct protocol clients may supply selection fields instead of resident_hex.
 if(Value(row,"resident_hex",false).empty()){
  std::vector<unsigned char> res(74,0);const char magic[]="HUMAConfig";std::copy(magic,magic+11,res.begin());
  res[11]=number("lives",3);res[12]=number("creditLives",3);res[13]=number("bombs",2);res[14]=number("creditBombs",2);
  res[15]=number("difficulty",1);res[17]=number("stage",0);res[18]='0'+number("chara",0);res[25]=number("shot",0);
  res[49]=number("misses",0);res[50]=number("bombs_used",0);res[62]=number("demo",0);res[73]=number("turbo",1);
  const char* hex="0123456789abcdef";std::string encoded;for(auto b:res){encoded+=hex[b>>4];encoded+=hex[b&15];}
  add("resident_hex","\""+encoded+"\"");
 }
 add("frame","0");add("power","1");add("score","0");
 add("score_delta",Value(row,"pendingScore",false).empty()?"0":Value(row,"pendingScore"));
 add("lcg_seed",Value(row,"seed",false).empty()?"0":Value(row,"seed"));
 add("px","3072");add("py","5120");add("hit","0");add("invinc","64");add("respawn","0");
 if(!Value(row,"difficulty",false).empty())add("rank",Value(row,"difficulty"));
 if(!Value(row,"turbo",false).empty())add("turbo_mode",Value(row,"turbo"));
 LoadTraceStart(row);liveMirror=true;liveBody=-1;
}
void EndLiveMirror(){liveMirror=false;traceReplay=false;traceRngActive=false;trace=TraceStart();}
bool LiveMirrorActive(){return liveMirror;}
void SetLiveMirrorInput(int frame,unsigned short key,unsigned char shift){liveBody=frame;liveInput={key,shift,false};}
void RestoreTraceRng(){demo.seed=trace.seed;std::copy(trace.ring,trace.ring+256,demo.ring);demo.ringIndex=trace.ringP;}
TraceInput TraceFrameInput(int frame){if(liveMirror){if(frame!=liveBody)throw std::runtime_error("Live mirror body mismatch");return liveInput;}if(frame<0||size_t(frame)>=trace.inputs.size())throw std::runtime_error("Trace input exhausted");return trace.inputs[frame];}
void OpenTraceDump(const char* path){CloseTraceDump();traceDump.open(std::filesystem::u8path(path),std::ios::binary);if(!traceDump)throw std::runtime_error("Cannot open trace output");}
void CloseTraceDump(){if(traceDump.is_open()){traceDump.flush();if(!traceDump)throw std::runtime_error("Trace write failed");traceDump.close();}}
bool TraceDumpActive(){return traceDump.is_open();}
void WriteTraceLine(const char* line){if(traceDump.is_open()){traceDump<<line<<'\n';if(!traceDump)throw std::runtime_error("Trace write failed");}}
uint32_t TraceRingCrc(){uint32_t crc=0xffffffffu;for(auto b:demo.ring){crc^=b;for(int i=0;i<8;++i)crc=(crc>>1)^((crc&1)?0xedb88320u:0);}return crc^0xffffffffu;}
} }
