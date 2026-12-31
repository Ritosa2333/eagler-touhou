#include "../Game/Game.h"
#include "../Game/Stage/Stage.h"
#include "../Game/Stage/Chara/Chara.h"
#include "../Game/Practice/Practice.h"
#include "../Game/TitleScreen/TitleScreen.h"
#include "../Game/ED/Ending.h"
#include "../Game/HighScoreScreen/HighScoreScreen.h"
#include "../gameLib/Graphic/PC98Font.h"
#include "../gameLib/Graphic/Th5ExtFont.h"
#include "../gameLib/CommonFunction/CommonFunctionSystem.h"
#include "../third_party/imgui/imgui.h"
#include <chrono>
#include <memory>
#include <algorithm>
#include <ctime>
#include <cstdlib>
#include "Localization.hpp"
#include <functional>
#include <stdexcept>
#include <fstream>
#include <filesystem>
#include <iterator>
#ifndef __EMSCRIPTEN__
#include <iostream>
#endif
namespace th5w {
CGame* CGame::s_pCurGame=nullptr;
CGame::CGame(){m_windowWidth=640;m_windowHeight=480;m_playArea={32,56,416,424};m_pCurScheme=nullptr;m_curSchemeID=0;m_fpsLimit=56;m_fps=0;m_fpsTimeIdx=0;m_thisFrameDuration=1.f/56;m_thisFrameLostTime=0;memset(m_fpsTimeArray,0,sizeof(m_fpsTimeArray));}
CGame::~CGame(){}
void CGame::SetVSYNC(bool){}
// Browser presentation owns FPS; simulation catch-up must not inflate it.
void CGame::UpdateFPS(){}
Cth5DatFile* CGame::FindResource(const char* name){for(auto* pack:{&m_modDat,&m_th5Dat1,&m_th5Dat2})if(pack->GetChildFileIndex(name)>=0)return pack;return nullptr;}
void CGame::LoadModConfig(){int id=m_modDat.GetChildFileIndex("mod.ini");if(id<0)return;char line[1024];while(m_modDat.Childfgets(line,sizeof(line),id)){unsigned value;if(sscanf(line," TEXT_CODEPAGE = %u",&value)==1)GVar().m_textCodePage=value;if(sscanf(line," USE_SYSTEM_FONT = %u",&value)==1)GVar().m_bUseSystemFont=value!=0;}}
void ExtraOptions::ApplyAspect() const {
#ifdef __EMSCRIPTEN__
 EM_ASM({ Module.canvas.dataset.aspect = 'native classic wide fill'.split(' ')[$0]; }, aspect);
#endif
}
bool CGame::Initialize(bool){
 m_globalVar.Initialize();
#ifdef __EMSCRIPTEN__
 const int musicMode=EM_ASM_INT({return Module['eaglerAudio']?.musicMode ?? -1;});
 if(musicMode>=0 && musicMode<=3)m_globalVar.m_bgmMode=musicMode;
#endif
 if(m_globalVar.m_bgmMode==3 && !CPMDPlayer::AkyuAvailable())m_globalVar.m_bgmMode=2;
 if(locale::LaunchLanguage()>=0)m_globalVar.m_options.language=locale::LaunchLanguage();
 locale::Select(m_globalVar.m_options.language);
 m_globalVar.m_options.ApplyAspect();
 if(!m_gameWindow.Create(false,640,480)){web::ReportError("OpenGL initialization failed");return false;}
 m_input.Initialize();
 m_modDat.SetAllowLooseFallback(false);
 const char* dat1Name="\xe5\xb9\xbb\xe6\x83\xb3\xe9\x83\xb7" "ED.DAT";
 const char* dat2Name="\xe6\x9d\xb1\xe6\x96\xb9\xe5\xb9\xbb\xe6\x83\xb3.\xe9\x83\xb7";
 if(!m_th5Dat1.LoadFile(dat1Name)){
  std::string msg="Failed to load TH04 ED/OP DAT (幻想郷ED.DAT)";
#ifndef __EMSCRIPTEN__
  char tried[1024]{};
  if(th04_desktop::OpenAssetPath(dat1Name,tried,sizeof(tried))) msg+=std::string(" [tried: ")+tried+"]";
#endif
  web::ReportError(msg.c_str());return false;
 }
 // ReC98 th03/core/initop.cpp vs initmain.cpp: OP/title/music/hiscore only require ED/OP DAT;
 // load MAIN DAT opportunistically so title can still launch when only ED/OP DAT is present.
 if(!m_th5Dat2.LoadFile(dat2Name)){
#ifndef __EMSCRIPTEN__
  std::cerr<<"[th04-port] Warning: TH04 MAIN DAT is missing at startup; stage gameplay will require it\n";
#endif
 }
 {
  Cth5DatFile* fontPack=&m_th5Dat2;
  int ftIdx=fontPack->GetChildFileIndex("GAMEFT.BFT");
  if(ftIdx<0){fontPack=&m_th5Dat1;ftIdx=fontPack->GetChildFileIndex("GAMEFT.BFT");}
  if(ftIdx<0||!CTh5ExtFont::LoadGameFtBft(fontPack->GetChildFileContentPointer(ftIdx),fontPack->GetChildFileLength(ftIdx))){
   web::ReportError("Failed to load GAMEFT.BFT");return false;
  }
 }
 // TH04 snd/load.cpp selects MIKO.EFS for the PC-98 speaker.
 for(auto* pack:{&m_th5Dat2,&m_th5Dat1}){
  const int id=pack->GetChildFileIndex("MIKO.EFS");
  if(id<0)continue;
  const auto* bank=pack->GetChildFileContentPointer(id);
  const int length=pack->GetChildFileLength(id);
  if(!bank || length<=0 || length>65534)continue;
#ifdef __EMSCRIPTEN__
  EM_ASM({Module['eaglerAudio']?.bank(HEAPU8.slice($0,$0+$1),2);},bank,length);
#else
  if(!th04_desktop::LoadEfsBank(bank,length))continue;
#endif
  break;
 }
#ifdef __EMSCRIPTEN__
 // Archive members are decoded by the shared loader. Transfer only the bank.
 for(auto* pack:{&m_th5Dat2,&m_th5Dat1}){
  const int id=pack->GetChildFileIndex("MIKO.EFC");
  if(id<0)continue;
  const auto* bank=pack->GetChildFileContentPointer(id);
  const int length=pack->GetChildFileLength(id);
  if(!bank || length<=0 || length>65536)continue;
  EM_ASM({Module['eaglerAudio']?.bank(HEAPU8.slice($0,$0+$1));},bank,length);
  break;
 }
#else
 {
  bool efcLoaded=false;
  for(auto* efcPack:{&m_th5Dat2,&m_th5Dat1}){
   const char* archive=efcPack==&m_th5Dat2?"MAIN":"ED/OP";
   const int efcIdx=efcPack->GetChildFileIndex("MIKO.EFC");
   if(efcIdx<0){
    std::cerr<<"[th04-port] "<<archive<<" archive: MIKO.EFC is missing\n";
    continue;
   }
   const int length=efcPack->GetChildFileLength(efcIdx);
   if(th04_desktop::LoadEfcBank(efcPack->GetChildFileContentPointer(efcIdx),length)){
    efcLoaded=true;
    break;
   }
   std::cerr<<"[th04-port] "<<archive<<" archive: MIKO.EFC rejected ("<<length<<" bytes)\n";
  }
  if(!efcLoaded){
   std::cerr<<"[th04-port] No valid MIKO.EFC in MAIN or ED/OP; desktop FM sound effects are unavailable\n";
  }
 }
#endif
 CPMDPlayer::SetEffectVolume(GVar().EffectVolume());
 if(GVar().m_bUseMod){if(!m_modDat.LoadFile(GVar().m_modFileName))return false;LoadModConfig();}
 GVar().m_bUseSystemFont=true;
 QueryPerformanceFrequency(&m_performanceFreq);QueryPerformanceCounter(&m_lastFrameTime);srand(unsigned(time(nullptr)));return true;
}
void CGame::Run(){s_pCurGame=this;if(!Initialize())return;practice::Initialize(nullptr);CSchemeSwitcher::GetFirstScheme(&m_pCurScheme,&m_curSchemeID);}
void CGame::OnDeactivate(){m_gameWindow.m_bActive=false;web::ClearKeys();CPMDPlayer::OnDeactivate();}
void CGame::OnActivate(){m_gameWindow.m_bActive=true;CPMDPlayer::OnActivate();}
void CGame::OnGameEnd(){delete m_pCurScheme;m_pCurScheme=nullptr;practice::Shutdown();if(!m_globalVar.m_bDebugSession){if(!m_globalVar.SaveConfig())web::ReportError("Failed to save th04_game.cfg");if(!m_globalVar.SaveHighScore())web::ReportError("Failed to save th04_score.dat");}CPC98Font::FinalizeCache();CPMDPlayer::Finalize();m_gameWindow.Destroy();}
void CGame::OnPaintInactivate(){if(m_pCurScheme)m_pCurScheme->Draw();}
}
namespace {
std::unique_ptr<th5w::CGame> game;bool failed=false;uint64_t ticks=0,renderVersion=0,presentVersion=0;double fpsStart=0;int freshFrames=0;int lastStep=0;
int Guard(const std::function<void()>& operation){try{operation();return 1;}catch(const std::exception& e){failed=true;th5w::web::ReportError(e.what());return 0;}catch(...){failed=true;th5w::web::ReportError("TH04 runtime exception");return 0;}}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE void th04_local_players(int count) {
	th5w::CStage::localPlayers=count;
}
EMSCRIPTEN_KEEPALIVE void th04_coop_rules(int spares,int bombs,int challenge) {
	th5w::CStage::initialSpares=std::max(spares,0);
	th5w::CStage::initialBombs=std::max(bombs,0);
	th5w::CStage::challenge=challenge!=0;
	th5w::CStage::challengeKeepBullets=challenge==2;
}
EMSCRIPTEN_KEEPALIVE void th04_view(int seat,int split) {
	th5w::CStage::viewSeat=seat;
	th5w::CStage::splitViews=split;
}
EMSCRIPTEN_KEEPALIVE int th04_present_view(int seat) {
	using namespace th5w;
	if (!game || lastStep || game->m_curSchemeID!=4) return 0;
	CStage::viewSeat=seat;
	if (!web::graphics::ReplayView()) return 0;
	web::graphics::Present();
	return 1;
}
#ifdef __EMSCRIPTEN__
EMSCRIPTEN_KEEPALIVE int th04_can_predict(){
 return game->m_curSchemeID==4 && static_cast<th5w::CStage*>(game->m_pCurScheme)->CanPredict();
}
EMSCRIPTEN_KEEPALIVE void th04_coop_save(unsigned frame){
 static_cast<th5w::CStage*>(game->m_pCurScheme)->SaveCoop(frame);
}
EMSCRIPTEN_KEEPALIVE int th04_coop_restore(unsigned frame){
 return game->m_curSchemeID==4 && static_cast<th5w::CStage*>(game->m_pCurScheme)->RestoreCoop(frame);
}
EMSCRIPTEN_KEEPALIVE void th04_track_remote(int seat,float x,float y,int image) {
	static_cast<th5w::CStage*>(game->m_pCurScheme)->Player(seat)->TrackRemote(x,y,image);
}
#endif
EMSCRIPTEN_KEEPALIVE void th04_input_age(int first,int second,int third) {
	if (game->m_curSchemeID!=4) return;
	auto* stage=static_cast<th5w::CStage*>(game->m_pCurScheme);
	stage->SetInputAge(0,first);
	stage->SetInputAge(1,second);
	stage->SetInputAge(2,third);
}
EMSCRIPTEN_KEEPALIVE void th04_local_input(int second, int third) {
	th5w::CStage::localInput[1]=second;
	th5w::CStage::localInput[2]=third;
}
EMSCRIPTEN_KEEPALIVE void th04_touch(int seat,int x,int y,int active,int begin,int unlimited,int focus) {
	if (game->m_curSchemeID!=4) return;
	auto* stage=static_cast<th5w::CStage*>(game->m_pCurScheme);
	if (seat<stage->PlayerCount())
		stage->Player(seat)->TouchInput(x,y,active,begin,unlimited,focus);
}
EMSCRIPTEN_KEEPALIVE unsigned th04_coop_hash() {
	if(game->m_curSchemeID==4)
		return static_cast<th5w::CStage*>(game->m_pCurScheme)->CoopHash();
	return game->m_globalVar.m_titleRandSeed;
}
EMSCRIPTEN_KEEPALIVE int th04_local_state(int seat, int field) {
	if (!game || game->m_curSchemeID!=4) return -1;
	auto* stage=static_cast<th5w::CStage*>(game->m_pCurScheme);
	if (seat<0 || seat>=stage->PlayerCount()) return -1;
	auto* player=stage->Player(seat);
	switch (field) {
	case 0: return int(player->GetCurX())/16;
	case 1: return int(player->GetCurY())/16;
	case 2: return stage->PlayerDamage(seat);
	case 3: return stage->Bombs(seat);
	case 4: return player->GetPower();
	case 5: return player->GetNextLifeComeTimeLeft();
	case 6: return stage->Lives(seat);
	case 7: return stage->Continuing();
	case 8: return stage->BossVisible();
	case 9: return stage->TargetSeat(player->GetCurX(),player->GetCurY());
	case 10: return player->m_invulnerableTimeLeft;
	case 11: return stage->Targetable(seat);
	case 12: return stage->GetCurFrameCount();
	case 13: return stage->BrowserDialogue();
	case 18: return player->Style();
	case 19: return player->sprite.active ? int(player->sprite.x) : -1;
	case 20: return player->sprite.active ? int(player->sprite.y) : -1;
	case 21: return player->sprite.image;
	case 14: case 15: case 16: case 17: return stage->ActiveBulletAngle(field-14);
	default: return -1;
	}
}
EMSCRIPTEN_KEEPALIVE int th05_initialize(){if(game)return 0;failed=false;return Guard([]{game=std::make_unique<th5w::CGame>();game->Run();if(!game->m_pCurScheme)throw std::runtime_error("TH04 initialization failed");});}
static void DrawCurrentFrame(bool sameFrame=false) {
    using namespace th5w;
    const auto* stage=game->m_curSchemeID==4 ? static_cast<CStage*>(game->m_pCurScheme) : nullptr;
    web::graphics::BeginMotion(stage && !lastStep && (CStage::splitViews ||
        (CGame::GVar().m_options.smoothMotion && !practice::AdvancedOpen() && stage->MotionAllowed())),sameFrame);
    game->m_pCurScheme->Draw();
    practice::DrawStatus();
    practice::EndFrame();
    web::graphics::Flush();
    web::graphics::EndMotion();
    ++renderVersion;
}
static int TickGame(int render,int roomKeys) {
 if (!game || failed || !game->m_pCurScheme) return 0;
 return Guard([render,roomKeys] {
    using namespace th5w;
    using Clock = std::chrono::steady_clock;
    const auto begin = Clock::now();
    if (render) { web::graphics::BeginFrame(); practice::BeginFrame(); }
    original::BeginTimingFrame();
    if (roomKeys>=0 && game->m_curSchemeID==4)
        lastStep=static_cast<CStage*>(game->m_pCurScheme)->StepFrame(roomKeys);
    else lastStep = practice::AdvancedOpen() ? 0 : game->m_pCurScheme->Step();
    if (render) {
        DrawCurrentFrame();
    } else {
        // Headless trace playback has no swap callback.
        game->m_pCurScheme->PostPresent();
    }
    // Sample work before presentation / vsync waiting, using this tick's factor.
    const double budget = double(original::FrameDelay()) / std::max(1.f,game->m_fpsLimit);
    original::RenderTiming(render && std::chrono::duration<double>(Clock::now()-begin).count() >= budget);
    ++ticks;
    if (lastStep) {
        CScheme* next=nullptr;
        int id=0;
        if (CSchemeSwitcher::SwitchScheme(&next,&id,game->m_curSchemeID,lastStep)) {
            delete game->m_pCurScheme;
            game->m_pCurScheme=next;
            game->m_curSchemeID=id;
        }
    }
 });
}
EMSCRIPTEN_KEEPALIVE int th05_tick(int render){return TickGame(render,-1);}
#ifdef __EMSCRIPTEN__
EMSCRIPTEN_KEEPALIVE int th04_coop_step(int keys){
    return TickGame(0,keys);
}
EMSCRIPTEN_KEEPALIVE int th04_coop_draw(int sameFrame){
    return Guard([sameFrame]{
        th5w::web::graphics::BeginFrame();
        th5w::practice::BeginFrame();
        DrawCurrentFrame(sameFrame!=0);
    });
}
#endif
EMSCRIPTEN_KEEPALIVE void th05_post_present(){if(game&&!failed&&game->m_pCurScheme)game->m_pCurScheme->PostPresent();}
EMSCRIPTEN_KEEPALIVE int th05_motion(double fraction,int redraw){
 const bool rendered=th5w::web::graphics::MotionPhase(int(std::clamp(fraction,0.,1.)*256+.5),redraw!=0);
 if(!redraw)return game && game->m_curSchemeID==4 && game->m_globalVar.m_options.smoothMotion;
 if(!rendered)return 0;
 ++renderVersion;
 return 1;
}
EMSCRIPTEN_KEEPALIVE int th05_step(){return th05_tick(1);}
EMSCRIPTEN_KEEPALIVE double th05_frame_seconds(){
 if(!game)return 1./56;
 if(th5w::practice::AdvancedOpen())return 1./60;
 return double(th5w::original::FrameDelay())/std::max(1.f,game->m_fpsLimit);
}
EMSCRIPTEN_KEEPALIVE int th05_alive(){return game&&game->m_pCurScheme&&!failed;}
EMSCRIPTEN_KEEPALIVE int th04_stage_index(){return game->m_globalVar.m_playStage;}
EMSCRIPTEN_KEEPALIVE int th05_scene(){return game?game->m_curSchemeID:0;}
EMSCRIPTEN_KEEPALIVE void th04_about_letter(int letter){
    if(game->m_curSchemeID==2)
        static_cast<th5w::CTitleScreen*>(game->m_pCurScheme)->AboutLetter(char(letter));
}
EMSCRIPTEN_KEEPALIVE int th05_ticks(){return int(ticks);}
EMSCRIPTEN_KEEPALIVE void th05_key(int key,int down){th5w::web::SetKey(key,down!=0);}
EMSCRIPTEN_KEEPALIVE void th05_clear(){th5w::web::ClearKeys();}
EMSCRIPTEN_KEEPALIVE void th05_focus(int active){if(game){if(active)game->OnActivate();else game->OnDeactivate();}}
EMSCRIPTEN_KEEPALIVE void th05_options(int alwaysHitbox,int focusHitbox){th5w::practice::Options().alwaysHitbox=alwaysHitbox!=0;if(focusHitbox)th5w::CGame::GVar().m_options.playerPoint=true;}
EMSCRIPTEN_KEEPALIVE void th05_mouse(double x,double y,int down){if(ImGui::GetCurrentContext()){auto& io=ImGui::GetIO();io.MousePos=ImVec2(x,y);if(down>=0)io.MouseDown[0]=down!=0;}}
EMSCRIPTEN_KEEPALIVE void th05_shutdown(){if(game){Guard([]{th5w::original::CloseTraceDump();game->OnGameEnd();});game.reset();}}
EMSCRIPTEN_KEEPALIVE int th05_save(){if(!game)return 0;if(game->m_globalVar.m_bDebugSession)return 1;const bool a=game->m_globalVar.SaveConfig(),b=game->m_globalVar.SaveHighScore();return (a&&b)?1:0;}
}

extern "C" {
EMSCRIPTEN_KEEPALIVE double th05_player_x(){if(game&&game->m_curSchemeID==4){auto* p=static_cast<th5w::CStage*>(game->m_pCurScheme)->BrowserPlayer();if(p)return 32+p->GetCurX()/16;}return 224;}
EMSCRIPTEN_KEEPALIVE double th05_player_y(){if(game&&game->m_curSchemeID==4){auto* p=static_cast<th5w::CStage*>(game->m_pCurScheme)->BrowserPlayer();if(p)return 56+p->GetCurY()/16;}return 376;}
EMSCRIPTEN_KEEPALIVE int th05_replay_open(const char* path,int stage){if(!game||stage<0||stage>6)return 0;return Guard([&]{using namespace th5w;original::StopDemo();CReplay candidate;if(!candidate.LoadFile(path)||!candidate.m_stageFlag[stage]||candidate.m_keyState[stage].empty())throw std::runtime_error("Invalid TH04 Replay");delete game->m_pCurScheme;game->m_pCurScheme=nullptr;auto& g=CGame::GVar();g.m_replay.CloseStage();g.m_replay=std::move(candidate);g.m_bReplayMode=true;g.m_playStage=stage;g.OnBeginGame();auto* next=new CStage;game->m_pCurScheme=next;game->m_curSchemeID=4;next->Initialize();});}
EMSCRIPTEN_KEEPALIVE int th05_replay_frame(){return game?game->m_globalVar.m_replay.ReadFrame():0;}
EMSCRIPTEN_KEEPALIVE int th05_replay_stage(){return game?game->m_globalVar.m_replay.ReadStage():-1;}
EMSCRIPTEN_KEEPALIVE int th04_replay_shot(const char* path){
 th5w::CReplay replay;
 if(!replay.LoadFile(path,game!=nullptr))return -1;
 return replay.m_playShotType&1;
}
}

extern "C" EMSCRIPTEN_KEEPALIVE void th05_practice_configure(int enabled){th5w::practice::Configure(enabled!=0);if(game&&enabled)Guard([]{th5w::practice::Initialize(nullptr);});}
extern "C" EMSCRIPTEN_KEEPALIVE int th05_practice_enabled(){return th5w::practice::Available();}
extern "C" EMSCRIPTEN_KEEPALIVE int th05_practice_tool(int tool){return tool>=0&&tool<th5w::practice::ToolCount?th5w::practice::Enabled(th5w::practice::Tool(tool)):0;}

extern "C" EMSCRIPTEN_KEEPALIVE void th05_language_configure(const char* language,const char* practice){
 const int index=th5w::locale::LanguageIndex(language);
 th5w::locale::LaunchLanguage()=index;
 if(game)game->m_globalVar.m_options.language=index;
 th5w::locale::Configure(language,practice);
}
extern "C" EMSCRIPTEN_KEEPALIVE const char* th05_practice_label(){return th5w::locale::Text(u8"\u65e0\u654c");}

extern "C" EMSCRIPTEN_KEEPALIVE void th05_present(){th5w::web::graphics::Present();if(!game)return;const double now=emscripten_get_now();if(!fpsStart)fpsStart=now;if(renderVersion!=presentVersion){++freshFrames;presentVersion=renderVersion;}if(now-fpsStart>=500){game->m_fps=freshFrames*1000./(now-fpsStart);freshFrames=0;fpsStart=now;}}
extern "C" EMSCRIPTEN_KEEPALIVE int th05_replay_save(const char* path){
 if(!game||th5w::original::DemoActive()||th5w::original::TraceReplayActive())return 0;
 const auto& g=game->m_globalVar;
 if(!g.CanSaveReplay()){
  th5w::web::ReportError("Cannot save replay: this run is not eligible for recording");
  return 0;
 }
 if(game->m_curSchemeID==4)
  static_cast<th5w::CStage*>(game->m_pCurScheme)->UploadReplaySnapshot();
 auto snapshot=g.m_replay;
 snapshot.CloseStage(false);
 if(!snapshot.HasRecordedStage()){
  th5w::web::ReportError("Cannot save replay: no stage input frames recorded");
  return 0;
 }
 if(!snapshot.SaveFile(path)){
  th5w::web::ReportError("Failed to write replay file");
  return 0;
 }
 return 1;
}

extern "C" EMSCRIPTEN_KEEPALIVE int th05_codepage(){return game?game->m_globalVar.m_textCodePage:0;}

extern "C" EMSCRIPTEN_KEEPALIVE int th05_replay_validate(const char* path){th5w::CReplay parsed;return parsed.LoadFile(path,game!=nullptr);}
extern "C" EMSCRIPTEN_KEEPALIVE int th05_draw(){if(!game||!game->m_pCurScheme)return 0;return Guard([]{th5w::web::graphics::BeginFrame();game->m_pCurScheme->Draw();++renderVersion;});}

extern "C" EMSCRIPTEN_KEEPALIVE int th05_input_scene(){if(th5w::original::DemoActive())return 14;if(game&&game->m_curSchemeID==4){auto* stage=static_cast<th5w::CStage*>(game->m_pCurScheme);if(stage->BrowserMenu())return 0;if(stage->BrowserDialogue())return 13;}return game?game->m_curSchemeID:0;}

extern "C" EMSCRIPTEN_KEEPALIVE double th05_display_fps(){return game?game->m_fps:0.;}
extern "C" int th04_dump_trace(const char* path){return Guard([&]{th5w::original::OpenTraceDump(path);});}
extern "C" int th04_launch_demo(int number,const char* rec){
 if(!game||number<1||number>4)return 0;
 return Guard([&]{using namespace th5w;delete game->m_pCurScheme;game->m_pCurScheme=nullptr;original::StopDemo();original::Demo().number=number-1;
 if(!original::StartDemo())throw std::runtime_error("Retail DEMO.REC missing or not exactly 8000 bytes");
 if(rec&&*rec){std::ifstream f(std::filesystem::u8path(rec),std::ios::binary);if(!f)throw std::runtime_error("Cannot open DEMO REC verification file");std::vector<unsigned char> bytes((std::istreambuf_iterator<char>(f)),{});if(bytes!=original::Demo().data)throw std::runtime_error("DEMO REC does not exactly match retail archive");}
 auto* stage=new CStage;game->m_pCurScheme=stage;game->m_curSchemeID=4;stage->Initialize();});
}
namespace {
bool launchSeedKnown=false;uint32_t launchSeed=0;
void ApplyLaunchSeed(){if(launchSeedKnown){auto& g=th5w::CGame::GVar();g.m_randomSeed[g.m_playStage]=launchSeed;g.m_replay.m_randSeed[g.m_playStage]=launchSeed;}}
void StartTraceStage(){using namespace th5w;const auto& t=original::Trace();
 delete game->m_pCurScheme;game->m_pCurScheme=nullptr;original::StopDemo();
 auto& g=CGame::GVar();g.m_bReplayMode=g.m_bPracticeMode=false;g.m_playStage=t.stage;g.m_playDifficulty=t.difficulty;g.m_playChara=t.chara;g.m_playShotType=t.shot;
 g.m_nInitLife=t.creditLives;g.m_nInitBomb=t.creditBombs;g.m_turboMode=t.turbo!=0;g.OnBeginGame();
 g.m_nCurLife=t.lives;g.m_nCurBomb=t.bombs;g.m_nLifeOnContinue=t.creditLives;g.m_nBombOnMiss=t.creditBombs;g.m_playerPerformance=t.playperf;g.m_runTurboMode=t.turbo!=0;
 g.m_curPower=t.power;g.m_curScore=t.score/10+t.pendingScore;g.m_nContinueUsed=t.continues;g.DisableReplaySave();
 original::Stats().misses=static_cast<unsigned char>(t.misses);original::Stats().bombs=static_cast<unsigned char>(t.bombsUsed);
 // The snapshot is AFTER session initialization. No randring refill here.
 original::traceRngActive=true;original::RestoreTraceRng();
 if(t.demo){original::Demo().active=true;original::Demo().number=t.demo;}
 auto* stage=new CStage;game->m_pCurScheme=stage;game->m_curSchemeID=4;stage->Initialize();stage->ApplyTraceStart();
}
}
extern "C" void th04_set_seed(uint32_t seed){launchSeedKnown=true;launchSeed=seed;}
extern "C" int th04_replay_trace(const char* path,int segment,int playperf,int turbo){
 if(!game)return 0;
 return Guard([&]{th5w::original::LoadTrace(path,segment,playperf,turbo);StartTraceStage();});
}
extern "C" int th04_live_init(const char* json){
 if(!game||!json)return 0;
 return Guard([&]{th5w::original::BeginLiveMirror(json);StartTraceStage();});
}
extern "C" void th04_live_idle(){
 if(!game)return;
 Guard([]{using namespace th5w;delete game->m_pCurScheme;game->m_pCurScheme=nullptr;original::StopDemo();original::EndLiveMirror();
 auto* title=new CTitleScreen;game->m_pCurScheme=title;game->m_curSchemeID=1;title->Initialize(false);});
}
extern "C" int th04_live_frame(int frame,int key,int shift,int render){
 if(!game||game->m_curSchemeID!=4||!th5w::original::LiveMirrorActive())return 0;
 auto* stage=static_cast<th5w::CStage*>(game->m_pCurScheme);
 if(frame!=stage->GetCurFrameCount()+1)return 0;
 th5w::original::SetLiveMirrorInput(frame,static_cast<unsigned short>(key),static_cast<unsigned char>(shift));
 if(!th05_tick(render))return 0;
 return game->m_pCurScheme==stage&&stage->GetCurFrameCount()==frame;
}
// A dialogue may suspend a body after its counter advances; expose it only
// after the body resumes and completes, not during the intermediate draw.
extern "C" int th04_current_stage_frame(){
 if(!game||game->m_curSchemeID!=4||!game->m_pCurScheme)return -1;
 auto* stage=static_cast<th5w::CStage*>(game->m_pCurScheme);
 return stage->BrowserDialogue()?-1:stage->GetCurFrameCount();
}
extern "C" int th04_trace_frame_count(){return int(th5w::original::Trace().inputs.size());}
extern "C" int th04_trace_complete(){return game&&game->m_curSchemeID==4&&static_cast<th5w::CStage*>(game->m_pCurScheme)->GetCurFrameCount()+1>=th04_trace_frame_count();}
extern "C" EMSCRIPTEN_KEEPALIVE int th04_launch_room(int difficulty,unsigned seed,int one,int two,int three,int legacyCombat){
 return Guard([&]{
  using namespace th5w;
  delete game->m_pCurScheme;game->m_pCurScheme=nullptr;
  auto& g=CGame::GVar();
  g.m_bPracticeMode=g.m_bReplayMode=false;
  g.m_playDifficulty=g.m_initDifficulty=difficulty;
  g.m_playStage=difficulty==4?6:0;
  g.m_playChara=one/2;g.m_playShotType=one%2;
  g.coopStyle[1]=two;g.coopStyle[2]=three;
  g.m_titleRandSeed=seed;
  original::TramVSync()=original::TramFirstVisibleScan;
  g.OnBeginGame();
  if(legacyCombat)g.m_replay.m_combatRevision=original::OriginalBombAndRage;
  g.m_randomSeed[g.m_playStage]=seed;
  game->m_fpsLimit=56;
  auto* next=new CStage;
  game->m_pCurScheme=next;
  game->m_curSchemeID=4;
  next->Initialize();
 });
}
extern "C" int th04_launch_stage(int stage,int chara,int shot,int warpMode){
 if(!game||stage<0||stage>7)return 0;
 return Guard([&]{
  using namespace th5w;
  delete game->m_pCurScheme;game->m_pCurScheme=nullptr;
  auto& g=CGame::GVar();
  g.m_bDebugSession=true;
  g.m_bDebugWarped=(warpMode>0);
  g.m_bReplayMode=false;
  g.m_bPracticeMode=false;
  g.m_playChara=(chara&1);
  g.m_playShotType=(shot&1);
  if(stage==7){
   g.m_playStage=(warpMode==2)?6:5;
   g.m_playDifficulty=(warpMode==2)?4:1;
   g.m_nContinueUsed=(warpMode==1)?1:0;
   g.m_curScore=(warpMode==2)?9000000:(warpMode==0?8500000:500000);
   g.DisableReplaySave();
   g.m_runTurboMode=true;
   original::BeginRun();
   original::Stats().frames=36000;
   original::Stats().stdFrames=36000;
   original::EndStage(g.m_playStage,g.m_curScore,true);
   if(warpMode==2){
    // Preview session must never persist clear progress or high-score entries (WIN-02).
    auto* next=new CHighScoreScreen;
    game->m_pCurScheme=next;
    game->m_curSchemeID=7;
    next->Initialize(false,true);
    return;
   }
   auto* next=new CEnding;
   game->m_pCurScheme=next;
   game->m_curSchemeID=5;
   next->Initialize(warpMode==0?1:0);
   return;
  }
  g.m_playStage=stage;
  g.m_playDifficulty=(stage==6)?4:1;
  g.OnBeginGame();
  if(warpMode>0) g.DisableReplaySave();
  g.m_curPower=64;
  ApplyLaunchSeed();
  auto* next=new CStage;
  game->m_pCurScheme=next;
  game->m_curSchemeID=4;
  next->Initialize();
  // Optional fast warp: 1=midboss, 2=boss, 3=boss+invuln, 4=boss+invuln+cont, 5=stage+invuln
  if(warpMode>0) next->DebugWarp(warpMode);
 });
}
extern "C" EMSCRIPTEN_KEEPALIVE int th04_launch_practice(int stage,int chara,int shot,int warp,int section){
 if(!game||stage<0||stage>6)return 0;
 if(!th5w::practice::SectionAvailable(stage,warp,section,chara&1))return 0;
 return Guard([&]{
  using namespace th5w;
  CGame::GVar().m_replay.CloseStage();
  delete game->m_pCurScheme;game->m_pCurScheme=nullptr;
  auto& g=CGame::GVar();
  g.m_playChara=(chara&1);
  g.m_playShotType=(shot&1);
  g.m_initDifficulty=(stage==6)?4:1;
  auto& p=practice::MenuConfig();
  p=practice::Config();
  p.mode=1;
  p.stage=stage;
  p.warp=warp;
  p.section=section;
  if(!practice::StartSetup())throw std::runtime_error("Practice StartSetup failed");
  ApplyLaunchSeed();
  auto* next=new CStage;
  game->m_pCurScheme=next;
  game->m_curSchemeID=4;
  next->Initialize();
 });
}
extern "C" void th04_debug_status(char* out,int cap){
 if(!out||cap<=0)return;
 if(!game||!game->m_pCurScheme){snprintf(out,cap,"scheme=-1");return;}
 const auto& g=th5w::CGame::GVar();
 if(game->m_curSchemeID==4){
  char st[160]{};
  static_cast<th5w::CStage*>(game->m_pCurScheme)->DebugStatus(st,sizeof(st));
  if(th5w::original::DemoActive()){
   snprintf(out,cap,"scheme=4 demo=%d ch=%d sh=%d %s",th5w::original::Demo().number,g.m_playChara,g.m_playShotType,st);
  }else if(g.m_bReplayMode){
   snprintf(out,cap,"scheme=4 rep=1 ch=%d sh=%d %s",g.m_playChara,g.m_playShotType,st);
  }else{
   snprintf(out,cap,"scheme=4 %s",st);
  }
 }else{
  snprintf(out,cap,"scheme=%d stg=%d ch=%d sh=%d ex=%d",game->m_curSchemeID,g.m_playStage,g.m_playChara,g.m_playShotType,g.ExtraUnlocked(g.m_playChara,g.m_playShotType)?1:0);
 }
}

#ifdef __EMSCRIPTEN__
// Inspect with the native parser before replacing the active scene.
extern "C" EMSCRIPTEN_KEEPALIVE int th04_replay_mask(const char* path) {
 th5w::CReplay replay;
 if (!replay.LoadFile(path, game!=nullptr)) return 0;
 int mask=0;
 for (int i=0;i<7;++i)
  if (replay.m_stageFlag[i] && !replay.m_keyState[i].empty()) mask |= 1<<i;
 return mask;
}
#endif
