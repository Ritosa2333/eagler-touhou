#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
#include "Api.hpp"
#include "thprac_games.h"
#include "portable/sdl.hpp"
#include "imgui_internal.h"
#include <eagler/thprac/PracticeMobilePanels.hpp>
#include <eagler/thprac/PracticePointer.hpp>
#include <algorithm>
#include <deque>
#include <filesystem>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif
#ifndef TH12_SDL_HOST
#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_PNG
#define STBI_NO_STDIO
#define STBI_MAX_DIMENSIONS 8192
#include "third_party/stb_image.h"
#endif

namespace THPrac::TH12 {
bool THGuiCreate(int);
void THGuiRead(int32_t*);
void THGuiRestore(int32_t*, int);
void THGuiScene(int, int, int);
int THGuiUpdate(int, int, bool, int, int, bool);
int THGuiWindows();
}
namespace {
namespace Mobile = eagler::thprac::mobile;
using THPrac::Sdl::enabled;
const void* fontBytes;
size_t fontSize;
std::string savePath = "./";
bool initialized, practice_open, menu_ready, desktop_pointer;
int scene, difficulty, action, previous_pad, frames;
bool keys[256]{}, pressed[256]{};
float mouse_x=-FLT_MAX,mouse_y=-FLT_MAX;
bool mouse_down=false,sample_down=false;
int64_t pointer_owner=-1;
eagler::thprac::PracticePointer pointers;
struct Edge{bool down;float x,y;};std::deque<Edge> edges;
struct DrawCommand{uint32_t count,start,vertex;float clip[4];uint32_t texture;};
std::vector<ImDrawVert> vertices;
std::vector<ImDrawIdx> indices;
std::vector<DrawCommand> commands;
uint32_t draw_header[8]{},font_header[3]{};
int32_t parameter_words[25]{};
void cancel_pointer(){pointers.reset();pointer_owner=-1;edges.clear();mouse_down=sample_down=false;mouse_x=mouse_y=-FLT_MAX;if(initialized){ImGui::GetIO().MouseDown[0]=false;ImGui::ClearActiveID();}}
bool hit(float x,float y){
  if(!initialized||!enabled)return false;
  if(ImGui::IsPopupOpen(nullptr,ImGuiPopupFlags_AnyPopupId|ImGuiPopupFlags_AnyPopupLevel))return true;
  for(auto* window:ImGui::GetCurrentContext()->Windows)
    if(window->Active&&!window->Hidden&&!(window->Flags&ImGuiWindowFlags_NoMouseInputs)&&window->OuterRectClipped.Contains({x,y}))return true;
  return false;
}
bool passive(float x,float y){
  if(!Mobile::enabled||!Mobile::visible||practice_open||Mobile::captures_advanced(THPrac::TH12::THGuiWindows() & 2))return false;
  if(ImGui::IsPopupOpen(nullptr,ImGuiPopupFlags_AnyPopupId|ImGuiPopupFlags_AnyPopupLevel))return false;
  auto* window=ImGui::FindWindowByName("igi");
  return window&&window->Active&&!window->Hidden&&window->OuterRectClipped.Contains({x,y});
}
void pack_draw(){
  vertices.clear();indices.clear();commands.clear();const auto* draw=ImGui::GetDrawData();
  for(int list=0;list<draw->CmdListsCount;list++){
    const auto* data=draw->CmdLists[list];const uint32_t vertex_base=uint32_t(vertices.size()),index_base=uint32_t(indices.size());
    vertices.insert(vertices.end(),data->VtxBuffer.begin(),data->VtxBuffer.end());indices.insert(indices.end(),data->IdxBuffer.begin(),data->IdxBuffer.end());
    for(const auto& command:data->CmdBuffer){if(command.UserCallback)continue;commands.push_back({command.ElemCount,index_base+command.IdxOffset,vertex_base+command.VtxOffset,{command.ClipRect.x,command.ClipRect.y,command.ClipRect.z,command.ClipRect.w},uint32_t(uintptr_t(command.TextureId))});}
  }
  draw_header[0]=uint32_t(uintptr_t(vertices.data()));draw_header[1]=uint32_t(uintptr_t(indices.data()));draw_header[2]=uint32_t(uintptr_t(commands.data()));
  draw_header[3]=uint32_t(vertices.size());draw_header[4]=uint32_t(indices.size());draw_header[5]=uint32_t(commands.size());draw_header[6]=sizeof(ImDrawVert);draw_header[7]=sizeof(ImDrawIdx);
}

}

namespace THPrac {
#ifdef _WIN32
std::wstring LauncherGetDataDir() { return std::filesystem::u8path(savePath).wstring(); }
#else
std::string LauncherGetDataDir() { return savePath; }
#endif
namespace Gui {
const void* LocaleFontBytes(size_t* size) { *size=fontSize; return fontBytes; }
void ImplWin32UpdateMousePos(bool)
{
    auto& io = ImGui::GetIO();
    io.MousePos={mouse_x,mouse_y};
    if(!edges.empty()) {
        auto edge=edges.front();
        edges.pop_front();
        sample_down=edge.down;
        io.MousePos={edge.x,edge.y};
    }
    io.MouseDown[0]=sample_down;
    for(int i=0;i<256;i++) io.KeysDown[i]=keys[i]||pressed[i];
    io.KeyCtrl=io.KeysDown[17]||io.KeysDown[162]||io.KeysDown[163];
    io.KeyShift=io.KeysDown[16]||io.KeysDown[160]||io.KeysDown[161];
    io.KeyAlt=io.KeysDown[18];
    io.ConfigDragClickToInputText=desktop_pointer;
    for(int code=48;code<=57;code++)if(pressed[code])io.AddInputCharacter(ImWchar(code));
    for(int code=96;code<=105;code++)if(pressed[code])io.AddInputCharacter(ImWchar('0'+code-96));
    if(pressed[189]||pressed[109])io.AddInputCharacter('-');
    if(pressed[190]||pressed[110])io.AddInputCharacter('.');
}
}
}

using namespace THPrac::TH12;
extern "C" {
void th12_practice_ui_save_path(const char* path) { savePath=std::string(path)+"/"; }
int th12_practice_ui_init(const unsigned char* font,int length,int language){
    if(initialized)return 1;
    fontBytes=font;
    fontSize=length>0 ? size_t(length) : 0;
    initialized=THGuiCreate(std::clamp(language,0,2));
    fontBytes=nullptr;
    fontSize=0;
    if(!initialized)return 0;
    auto& io=ImGui::GetIO();
  unsigned char* pixels;int width,height;io.Fonts->GetTexDataAsRGBA32(&pixels,&width,&height);io.Fonts->TexID=reinterpret_cast<ImTextureID>(1);
  font_header[0]=uint32_t(uintptr_t(pixels));font_header[1]=width;font_header[2]=height;initialized=true;return 1;
}
const uint32_t* th12_practice_ui_font(){return font_header;}
void th12_practice_ui_key(int code,int down){if(code<0||code>=256)return;if(down&&!keys[code])pressed[code]=true;keys[code]=down!=0;}
void th12_practice_ui_mobile(int mode,int visible){
#ifdef __EMSCRIPTEN__
  EM_ASM({Module.eaglerControls??={};Module.eaglerControls.thpracMobilePanelsEnabled=!!$0;Module.eaglerControls.thpracMobilePanelsVisible=!!$1;},mode,visible);
#endif
  Mobile::update(mode!=0,visible!=0);
}

void th12_practice_ui_context(int mode,int ready,int replay,int diff,int language){
    if(!initialized||!enabled)return;
    scene=mode;
    menu_ready=ready;
    difficulty=std::clamp(diff,0,4);
    if(scene==1&&!practice_open){action=0;cancel_pointer();}
    practice_open=scene==1;
    THGuiScene(scene,difficulty,std::clamp(language,0,2));
}
void th12_practice_ui_params(const int32_t* words,int count){
    if(!initialized||!enabled||!words||(count!=20&&count!=25))return;
    std::fill_n(parameter_words,25,0);
    std::copy_n(words,count,parameter_words);
    THGuiRestore(parameter_words,count);
}
const int32_t* th12_practice_ui_parameters(){return parameter_words;}
int th12_practice_ui_capture(){
    return initialized&&enabled&&(practice_open||Mobile::captures_advanced(THGuiWindows() & 2));
}
int th12_practice_ui_pointer(int type,int id,float x,float y,int desktop){
  if(!initialized||!enabled)return 0;desktop_pointer|=desktop!=0;x*=2;y*=2;
  if(type==3){const bool owned=pointers.route(2,id,false);if(pointer_owner==id){pointer_owner=-1;edges.clear();mouse_down=sample_down=false;ImGui::GetIO().MouseDown[0]=false;ImGui::ClearActiveID();}return owned;}
  using Route=eagler::thprac::PracticePointer::TouchRoute;
  const auto decision=desktop?eagler::thprac::PracticePointer::TouchDecision{pointers.route(unsigned(type),id,type==0&&hit(x,y))?Route::Ui:Route::Game,x,y}:
    pointers.route_touch(unsigned(type),id,type==0&&hit(x,y),type==0&&passive(x,y),x,y);
  // Match TH15: a read-only panel keeps taps but gives swipes to the game,
  // with the original down replayed by the platform adapter (return 3).
  if(decision.route==Route::Pending)return 2;
  if(decision.route==Route::BeginGame)return 3;
  if(decision.route==Route::Tap){
    if(edges.size()+2>64){cancel_pointer();return 1;}
    edges.push_back({true,decision.x,decision.y});edges.push_back({false,x,y});
    mouse_x=x;mouse_y=y;return 1;
  }
  const bool owned=decision.route==Route::Ui;
  if(desktop&&type==1&&pointer_owner<0){mouse_x=x;mouse_y=y;}
  if(!owned)return 0;
  if(type==0&&pointer_owner<0)pointer_owner=id;
  if(pointer_owner==id){mouse_x=x;mouse_y=y;if(type!=1){const bool down=type==0;if(down!=mouse_down){if(edges.size()>=64){cancel_pointer();return 1;}edges.push_back({down,x,y});mouse_down=down;}if(type==2)pointer_owner=-1;}}
  return 1;
}
void th12_practice_ui_cancel(){if(initialized)cancel_pointer();std::fill(std::begin(keys),std::end(keys),false);std::fill(std::begin(pressed),std::end(pressed),false);previous_pad=frames=0;}
void th12_practice_ui_clear_keys(){std::fill(std::begin(keys),std::end(keys),false);std::fill(std::begin(pressed),std::end(pressed),false);previous_pad=0;previous_pad=frames=0;}
int th12_practice_ui_wheel(float x,float y,float horizontal,float vertical){x*=2;y*=2;if(!hit(x,y))return 0;auto& io=ImGui::GetIO();io.MousePos={x,y};mouse_x=x;mouse_y=y;io.MouseWheelH+=horizontal;io.MouseWheel+=vertical;return 1;}

void th12_practice_ui_tick(int pad){
    if(!initialized||!enabled){draw_header[5]=0;return;}
    constexpr int bits[]{1,2,8,16,32,64,128,256,1};
    constexpr int codes[]{90,88,160,38,40,37,39,27,13};
    for(int i=0;i<9;++i)if(keys[codes[i]]||pressed[codes[i]])pad|=bits[i];
    const int edge=pad&~previous_pad;
    frames=previous_pad==pad?frames+1:0;
    const int repeat=frames>=24&&frames%4==0?pad:edge;
    previous_pad=pad;
    const int result=THGuiUpdate(scene,difficulty,menu_ready,edge,repeat,pressed[82]);
    if(result==1)THGuiRead(parameter_words);
    if(result)action=result;
    pack_draw();
    std::fill(std::begin(pressed),std::end(pressed),false);
}
const uint32_t* th12_practice_ui_draw(){return draw_header;}
int th12_practice_ui_action(){const int value=action;action=0;return value;}
int th12_practice_ui_flags(){return initialized&&enabled?THGuiWindows()|(int(Mobile::expanded[Mobile::Advanced])<<3):0;}
void th12_practice_ui_shutdown(){
    if(!initialized)return;
    th12_practice_ui_cancel();
    th12_practice_enabled(0);
    THPrac::SSS::ReleaseTexture();
    ImGui::DestroyContext(THPrac::g_gameGuiContext);
    THPrac::g_gameGuiContext=nullptr;
    initialized=practice_open=false;
    Mobile::reset();
}
}
#endif
