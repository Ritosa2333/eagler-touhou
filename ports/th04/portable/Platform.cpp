#include "Platform.hpp"
#include "Window.hpp"
#include "Audio.hpp"
#include "../Game/Game.h"
#include "../Game/MusicRoom/MusicTracks.h"
#include "../Game/Practice/Practice.h"
#include "../gameLib/CommonFunction/CommonFunctionSystem.h"
#include "../gameLib/Misc/md5.h"
#ifdef __EMSCRIPTEN__
#include "eagler/input/BrowserGamepad.hpp"
#include <emscripten/html5.h>
#endif
#include "../third_party/imgui/imgui.h"
#include <fstream>
#include <filesystem>
#include <sstream>
#include <cmath>
#include <map>
#include <string>
namespace {
#ifdef __EMSCRIPTEN__
EMSCRIPTEN_WEBGL_CONTEXT_HANDLE context=0;
#endif
bool physical[256]{};bool replayViewer=false;double touchX=0,touchY=0;bool touchUnlimited=false;
}
namespace th5w {
bool gl::CGLContext::Init(HWND){
#ifdef __EMSCRIPTEN__
 EmscriptenWebGLContextAttributes attributes;emscripten_webgl_init_context_attributes(&attributes);attributes.alpha=false;attributes.depth=true;attributes.stencil=true;attributes.antialias=false;attributes.majorVersion=1;context=emscripten_webgl_create_context("#canvas",&attributes);if(context<=0)return false;MakeCurrent();return web::graphics::Initialize();
#else
 return web::graphics::Initialize();
#endif
}
bool gl::CGLContext::MakeCurrent(){
#ifdef __EMSCRIPTEN__
 return emscripten_webgl_make_context_current(context)==EMSCRIPTEN_RESULT_SUCCESS;
#else
 return true;
#endif
}
bool gl::CGLContext::SwapBuffers(){
#ifdef __EMSCRIPTEN__
 return true;
#else
 th04_desktop::SwapWindowBuffers();return true;
#endif
}
bool CGameWindow::Create(bool,int w,int h){
 m_width=w;m_height=h;
#ifndef __EMSCRIPTEN__
 if(!th04_desktop::CreateWindowAndGL("Touhou 04: Lotus Land Story (th04-port)",w,h))return false;
#endif
 m_pGLContext=new gl::CGLContext;return m_pGLContext->Init(nullptr);
}
void CGameWindow::Destroy(){
 delete m_pGLContext;m_pGLContext=nullptr;
#ifdef __EMSCRIPTEN__
 if(context)emscripten_webgl_destroy_context(context);context=0;
#else
 th04_desktop::DestroyWindowAndGL();
#endif
}
void CGameWindow::ToggleFullScreen(){
#ifdef __EMSCRIPTEN__
 EM_ASM({Module.canvas.requestFullscreen?.();});
#else
 th04_desktop::ToggleFullscreen();
#endif
}
bool CPMDPlayer::AkyuAvailable(){
#ifdef __EMSCRIPTEN__
 return EM_ASM_INT({return Module['eaglerAudio']?.akyuAvailable ? 1 : 0;});
#else
 return th04_desktop::AkyuAvailable();
#endif
}
bool CPMDPlayer::LoadPMDData(unsigned char* data,int size,const char* stem){
 if(!CGame::s_pCurGame||!data||size<=0)return false;
 int album=0;
 if(CGame::GVar().m_bgmMode==3){
  for(int i=0;i<MusicTrackCount;++i)
   if(!_stricmp(stem,MusicTracks[i].stem)){album=i+1;break;}
 }
 const float gain=CGame::GVar().m_options.musicVolume/100.f;
#ifdef __EMSCRIPTEN__
 if(size>65536)return false;
 return EM_ASM_INT({
  const audio=Module['eaglerAudio'];
  if(!audio)return 0;
  audio.song(HEAPU8.slice($0,$0+$1),$2,$3);
  return 1;
 },data,size,album,gain)!=0;
#else
 return th04_desktop::LoadPmdSong(data,size,album,gain);
#endif
}
void CCommonFunctionSystem::CreateConsoleWindow(){}
bool CCommonFunctionSystem::GetFileMD5(unsigned char* result,const char* path){
#ifdef __EMSCRIPTEN__
 FILE* file=fopen(path,"rb");
#else
 FILE* file=static_cast<FILE*>(th04_desktop::OpenAssetFile(path,"rb"));
#endif
 if(!file)return false;MD5_CTX state;MD5Init(&state);unsigned char bytes[8192];size_t n;while((n=fread(bytes,1,sizeof(bytes),file)))MD5Update(&state,bytes,n);fclose(file);MD5Final(result,&state);return true;
}
namespace web {
void SetKey(int key,bool down){if(key<0||key>=256)return;bool repeated=down&&physical[key];physical[key]=down;
 if(ImGui::GetCurrentContext())ImGui::GetIO().KeysDown[key]=down;
 practice::WindowMessage(nullptr,down?WM_KEYDOWN:WM_KEYUP,key,repeated?(1L<<30):0);
}
void TouchMotion(float& x,float& y,float speed){x=float(touchX);y=float(touchY);touchX=touchY=0;const float length=sqrtf(x*x+y*y);if(!touchUnlimited&&length>speed){x*=speed/length;y*=speed/length;}}
void ClearKeys(){touchX=touchY=0;memset(physical,0,sizeof(physical));practice::WindowMessage(nullptr,WM_KILLFOCUS,0,0);}
namespace {
void ReadKeys(BYTE* keys){memset(keys,0,256);if(replayViewer)return;for(int i=0;i<256;i++)keys[i]=physical[i]?128:0;
#ifdef __EMSCRIPTEN__
 eagler::input::ApplyGamepadVirtualKeys(keys,eagler::input::BrowserGamepadState());
#endif
}
}
// Legacy ImGui snapshots KeyMods in NewFrame(). Gameplay sampling may call
// back into the Launcher, so only publish UI keys before that frame begins.
void SampleUIKeys(){if(!ImGui::GetCurrentContext())return;BYTE keys[256];ReadKeys(keys);auto& io=ImGui::GetIO();
 for(int i=0;i<256;i++)io.KeysDown[i]=keys[i]!=0;
 io.KeyShift=keys[VK_SHIFT]||keys[VK_LSHIFT]||keys[VK_RSHIFT];io.KeyCtrl=keys[VK_CONTROL]||keys[VK_LCONTROL]||keys[VK_RCONTROL];
 io.KeyAlt=io.KeySuper=false;
}
void SampleKeys(BYTE* scans){BYTE keys[256];ReadKeys(keys);
 memset(scans,0,256);
 scans[DIK_TAB]=keys[VK_TAB];
 scans[DIK_F4]=keys[VK_F4];
 scans[DIK_F5]=keys[VK_F5];
 scans[DIK_NUMPAD7]=keys[103];scans[DIK_NUMPAD9]=keys[105];
 scans[DIK_NUMPAD1]=keys[97];scans[DIK_NUMPAD3]=keys[99];
 scans[DIK_UP]=keys[VK_UP];scans[DIK_DOWN]=keys[VK_DOWN];scans[DIK_LEFT]=keys[VK_LEFT];scans[DIK_RIGHT]=keys[VK_RIGHT];scans[DIK_Z]=keys['Z']|keys['J']|keys[VK_SPACE];scans[DIK_X]=keys['X']|keys['K'];scans[DIK_LSHIFT]=keys[VK_SHIFT]|keys[VK_LSHIFT]|keys[VK_RSHIFT];scans[DIK_LCONTROL]=keys[VK_CONTROL]|keys[VK_LCONTROL]|keys[VK_RCONTROL];scans[DIK_ESCAPE]=keys[VK_ESCAPE];scans[DIK_RETURN]=keys[VK_RETURN];scans[DIK_Q]=keys['Q'];scans[DIK_R]=keys['R'];scans[DIK_P]=keys['P'];
}
void MusicTrack(const char* name){
#ifdef __EMSCRIPTEN__
 EM_ASM({Module.eaglerAudio?.select(UTF8ToString($0));},name);
#else
 (void)name;
#endif
}
void MusicRoomTrack(const char* name,const char* label){
#ifdef __EMSCRIPTEN__
 EM_ASM({
  const title=new TextDecoder('shift_jis').decode(HEAPU8.subarray($1,$1+$2));
  Module.eaglerAudio?.select(UTF8ToString($0),title);
 },name,label,strlen(label));
#else
 (void)name;(void)label;
#endif
}
void MusicAction(int action,double value){
 if(action==5)value*=CGame::GVar().m_options.musicVolume/100.;
#ifdef __EMSCRIPTEN__
 EM_ASM({Module.eaglerAudio?.action($0,$1);},action,value);
#else
 switch(action){
  case 0: th04_desktop::AudioStop(); break;
  case 1: th04_desktop::AudioPlay(); break;
  case 2: th04_desktop::AudioPause(); break;
  case 3: th04_desktop::AudioResume(); break;
  case 5: th04_desktop::AudioSetVolume(float(value)); break;
  case 6: th04_desktop::AudioFadeOut(int(value)); break;
  case 8: th04_desktop::AudioSetEffectVolume(float(value)); break;
  default: break;
 }
#endif
}
void PlaySound(int index){
 const int mode=CGame::s_pCurGame?CGame::GVar().m_seMode:1;
 if(mode==0)return;
 const bool beep=mode==2;
#ifdef __EMSCRIPTEN__
 EM_ASM({Module.eaglerAudio?.sound($0,$1);},index,beep);
#else
 th04_desktop::AudioPlaySe(index,beep);
#endif
}
void ReportError(const char* text){
#ifdef __EMSCRIPTEN__
 EM_ASM({Module.eaglerError?.(UTF8ToString($0));},text);
#else
 th04_desktop::ReportError(text);
#endif
}
}}
namespace {
using Ini=std::map<std::string,std::map<std::string,std::string>>;
Ini ReadIni(const char* path){std::ifstream file(path);Ini data;std::string line,section;while(std::getline(file,line)){if(!line.empty()&&line.back()=='\r')line.pop_back();if(line.size()>1&&line[0]=='['&&line.back()==']')section=line.substr(1,line.size()-2);else{auto at=line.find('=');if(at!=std::string::npos)data[section][line.substr(0,at)]=line.substr(at+1);}}return data;}
}
int GetPrivateProfileIntA(const char* section,const char* key,int fallback,const char* path){auto data=ReadIni(path);auto s=data.find(section);if(s==data.end()||!s->second.count(key))return fallback;char* end;long n=strtol(s->second[key].c_str(),&end,10);return *end?fallback:int(n);}
BOOL WritePrivateProfileStringA(const char* section,const char* key,const char* value,const char* path){
 if(!path||!*path)return FALSE;
 auto data=ReadIni(path);data[section][key]=value;
 std::string tmp=std::string(path)+".tmp";
 {
  std::ofstream file(tmp,std::ios::binary|std::ios::trunc);
  if(!file)return FALSE;
  for(const auto& s:data){file<<'['<<s.first<<"]\n";for(const auto& pair:s.second)file<<pair.first<<'='<<pair.second<<'\n';}
  file.flush();
  if(!file.good())return FALSE;
 }
 std::error_code ec;
 if(std::filesystem::is_directory(path,ec)){remove(tmp.c_str());return FALSE;}
 std::filesystem::rename(tmp,path,ec);
 if(ec){remove(tmp.c_str());return FALSE;}
 return TRUE;
}

extern "C" EMSCRIPTEN_KEEPALIVE void th05_touch_motion(double x,double y,int unlimited){touchX=x*16;touchY=y*16;touchUnlimited=unlimited!=0;}

extern "C" EMSCRIPTEN_KEEPALIVE void th05_viewer(int enabled){replayViewer=enabled!=0;}
