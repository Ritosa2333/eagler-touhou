// Browser/native boundary for purple TH143, using its bundled Dear ImGui.
// Game-specific patch list and GameFPSOpt are extracted by generate_thprac.mjs.
#include <algorithm>
#include <cfloat>
#include <cstdint>
#include <cstdio>
#include <string>
#include <iterator>
#include <vector>
#include <emscripten/emscripten.h>
#include "Thprac.hpp"
#include "ThpracSource.hpp"
#include "../third_party/imgui/imgui.h"
#include "../third_party/imgui/imgui_internal.h"
#include "../third_party/imgui/imgui_freetype.h"
namespace thprac {
struct Speed {int fps_status=2,fps=60;double fps_dbl=1./60.;int fps_replay_slow=15,fps_replay_fast=480,fps_debug_acc=0;};
static Speed speed;
static bool initialized=false;
static int locale=0;
static const char* S(th_glossary_t value){return glossary[value][locale];}
static const char* GetVersionStr(){return sourceVersion;}
static float GetRelHeight(float value){return ImGui::GetIO().DisplaySize.y*value;}
static void HelpMarker(const char*);
bool GameFPSOpt(Speed&,bool replay=true);
#include "ThpracSpeed.inc"
using DWORD=uint32_t;
enum {VK_UP=38,VK_DOWN=40,VK_LEFT=37,VK_RIGHT=39,VK_F1=112,VK_F2=113,VK_F3=114,VK_F7=118};
struct Hook {unsigned bit;void Setup(){}void Enable(){flags|=bit;}void Disable(){flags&=~bit;}};
struct HookSlice {Hook*ptr=nullptr;size_t len=0;};
static Hook hostHooks[]{{1},{2},{4}};
static bool keyEdges[256]{};
namespace Gui {
 enum locale_t {LOCALE_ZH_CN,LOCALE_EN_US,LOCALE_JA_JP};
 static locale_t LocaleGet(){return locale_t(locale);}
 static const char* LocaleGetStr(th_glossary_t value){return S(value);}
 static int KeyboardInputUpdate(int key){bool value=keyEdges[key];keyEdges[key]=false;return value?1:0;}
 static bool GetChordPressed(int key){return KeyboardInputUpdate(key)==1;}
 static int GetBackspaceMenuChord(){return 8;}
 static int GetAdvancedMenuChord(){return 123;}
 static bool InGameInputGet(int key){return ImGui::GetIO().KeysDown[key];}
}
#include "ThpracOriginalUi.inc"
static std::vector<unsigned char> hostFont;
struct Batch {uint32_t vertices,vertexCount,indices,indexCount,indexOffset,vertexOffset,count;float x,y,z,w;};
static std::vector<Batch> batches;
static unsigned char* pixels=nullptr;static int fontW=0,fontH=0;
static bool down[256]{};
struct Pointer {float x,y;bool down;};
static std::vector<Pointer> pointerEdges;
static float pointerX=-FLT_MAX,pointerY=-FLT_MAX;static bool pointerDown=false;
static void initialize(){if(initialized)return;initialized=true;IMGUI_CHECKVERSION();ImGui::CreateContext();
 auto&io=ImGui::GetIO();io.IniFilename=nullptr;io.LogFilename=nullptr;io.DisplaySize={1280,960};io.DeltaTime=1.f/60.f;
 io.KeyMap[ImGuiKey_Tab]=9;io.KeyMap[ImGuiKey_LeftArrow]=37;io.KeyMap[ImGuiKey_RightArrow]=39;io.KeyMap[ImGuiKey_UpArrow]=38;io.KeyMap[ImGuiKey_DownArrow]=40;
 io.KeyMap[ImGuiKey_PageUp]=33;io.KeyMap[ImGuiKey_PageDown]=34;io.KeyMap[ImGuiKey_Home]=36;io.KeyMap[ImGuiKey_End]=35;io.KeyMap[ImGuiKey_Insert]=45;io.KeyMap[ImGuiKey_Delete]=46;
 io.KeyMap[ImGuiKey_Backspace]=8;io.KeyMap[ImGuiKey_Space]=32;io.KeyMap[ImGuiKey_Enter]=13;io.KeyMap[ImGuiKey_Escape]=27;io.KeyMap[ImGuiKey_KeyPadEnter]=13;
 io.KeyMap[ImGuiKey_A]=65;io.KeyMap[ImGuiKey_C]=67;io.KeyMap[ImGuiKey_V]=86;io.KeyMap[ImGuiKey_X]=88;io.KeyMap[ImGuiKey_Y]=89;io.KeyMap[ImGuiKey_Z]=90;
 // GameGuiInit and LocaleCreateFont: original 2.5%-width font, dark style,
 // FreeType rasterizer. Font bytes come from the launcher's shared resources.
 ImGui::StyleColorsDark();ImFontConfig config;config.FontDataOwnedByAtlas=false;
 config.RasterizerMultiply=1.25f;config.OversampleH=5;config.OversampleV=5;
 static std::vector<ImWchar> ranges{32,255};for(auto code:cjkGlyphs){ranges.push_back(code);ranges.push_back(code);}ranges.push_back(0);
 if(!hostFont.empty())io.Fonts->AddFontFromMemoryTTF(hostFont.data(),int(hostFont.size()),io.DisplaySize.x*.025f,&config,ranges.data());
 else io.Fonts->AddFontDefault();
 ImGuiFreeType::BuildFontAtlas(io.Fonts,0);
 io.Fonts->GetTexDataAsRGBA32(&pixels,&fontW,&fontH);io.Fonts->TexID=(ImTextureID)1;
}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE int thprac_set_font(const unsigned char* data,int size){using namespace thprac;if(initialized||!data||size<4||size>32*1024*1024)return 0;hostFont.assign(data,data+size);return 1;}
EMSCRIPTEN_KEEPALIVE void thprac_enable(int on){using namespace thprac;initialize();enabled=on!=0;if(!on){THOverlay::singleton().ResetHost();if(advOptWnd)advOptWnd->Close();flags=0;}}
EMSCRIPTEN_KEEPALIVE int thprac_enabled(){return thprac::enabled;}
EMSCRIPTEN_KEEPALIVE void thprac_locale(int value){thprac::locale=std::clamp(value,0,2);}
EMSCRIPTEN_KEEPALIVE int thprac_flags(){return thprac::flags;}
EMSCRIPTEN_KEEPALIVE void thprac_set_flags(int value){thprac::initialize();thprac::THOverlay::singleton().SetHostFlags(unsigned(value)&7);}
EMSCRIPTEN_KEEPALIVE int thprac_capture(){return thprac::enabled&&thprac::initialized&&ImGui::GetIO().WantCaptureKeyboard;}
EMSCRIPTEN_KEEPALIVE int thprac_windows(){using namespace thprac;return enabled?(int(THOverlay::singleton().IsOpen())|int(advOptWnd&&advOptWnd->IsOpen())*2):0;}
EMSCRIPTEN_KEEPALIVE void thprac_key(int key,int pressed){using namespace thprac;if(key<0||key>=256)return;bool edge=pressed&&!down[key];down[key]=pressed!=0;if(!enabled)return;
 initialize();auto&io=ImGui::GetIO();io.KeysDown[key]=pressed!=0;io.KeyCtrl=down[17];io.KeyShift=down[16];io.KeyAlt=down[18];
 if(edge)keyEdges[key]=true;
}
EMSCRIPTEN_KEEPALIVE void thprac_char(unsigned c){if(thprac::enabled)ImGui::GetIO().AddInputCharacter(c);}
EMSCRIPTEN_KEEPALIVE void thprac_pointer(float x,float y,int button){using namespace thprac;pointerX=x;pointerY=y;if(button>=0)pointerEdges.push_back({x,y,button!=0});}
EMSCRIPTEN_KEEPALIVE void thprac_wheel(float amount){if(thprac::enabled)ImGui::GetIO().MouseWheel+=amount;}
EMSCRIPTEN_KEEPALIVE void thprac_blur(){using namespace thprac;std::fill(std::begin(down),std::end(down),false);std::fill(std::begin(keyEdges),std::end(keyEdges),false);pointerEdges.clear();pointerDown=false;if(initialized){auto&io=ImGui::GetIO();std::fill(std::begin(io.KeysDown),std::end(io.KeysDown),false);io.KeyCtrl=io.KeyShift=io.KeyAlt=false;}}
EMSCRIPTEN_KEEPALIVE const int* thprac_font(){thprac::initialize();static int out[3];out[0]=int(uintptr_t(thprac::pixels));out[1]=thprac::fontW;out[2]=thprac::fontH;return out;}
EMSCRIPTEN_KEEPALIVE int thprac_glyph_count(){thprac::initialize();return ImGui::GetIO().Fonts->Fonts[0]->Glyphs.Size;}
EMSCRIPTEN_KEEPALIVE const void* thprac_glyphs(){return nullptr;}
EMSCRIPTEN_KEEPALIVE const int* thprac_speed(){using namespace thprac;static int out[4];out[0]=speed.fps;out[1]=speed.fps_replay_slow;out[2]=speed.fps_replay_fast;out[3]=speed.fps_debug_acc;return out;}
EMSCRIPTEN_KEEPALIVE void thprac_set_speed(int normal,int slow,int fast,int debug){using namespace thprac;speed.fps=std::clamp(normal,60,6000);speed.fps_replay_slow=std::clamp(slow,1,60);speed.fps_replay_fast=std::clamp(fast,60,1260);speed.fps_debug_acc=debug!=0;}
EMSCRIPTEN_KEEPALIVE void thprac_frame(float seconds,int width,int height){using namespace thprac;batches.clear();if(!enabled)return;initialize();auto&io=ImGui::GetIO();io.DeltaTime=std::clamp(seconds,.001f,.1f);io.DisplaySize={float(width),float(height)};
 if(!pointerEdges.empty()){auto e=pointerEdges.front();pointerEdges.erase(pointerEdges.begin());io.MousePos={e.x,e.y};pointerDown=e.down;}else io.MousePos={pointerX,pointerY};io.MouseDown[0]=pointerDown;
 ImGui::NewFrame();
 THOverlay::singleton().Update();UpdateAdvOptWindow();
 std::fill(std::begin(keyEdges),std::end(keyEdges),false);
 ImGui::Render();auto*d=ImGui::GetDrawData();for(int n=0;n<d->CmdListsCount;n++){auto*l=d->CmdLists[n];for(const auto&c:l->CmdBuffer)if(!c.UserCallback&&c.ElemCount)batches.push_back({uint32_t(uintptr_t(l->VtxBuffer.Data)),uint32_t(l->VtxBuffer.Size),uint32_t(uintptr_t(l->IdxBuffer.Data)),uint32_t(l->IdxBuffer.Size),c.IdxOffset,c.VtxOffset,c.ElemCount,c.ClipRect.x,c.ClipRect.y,c.ClipRect.z,c.ClipRect.w});}
}
EMSCRIPTEN_KEEPALIVE int thprac_draw_count(){return int(thprac::batches.size());}
EMSCRIPTEN_KEEPALIVE const void* thprac_draw_data(){return thprac::batches.data();}
}
