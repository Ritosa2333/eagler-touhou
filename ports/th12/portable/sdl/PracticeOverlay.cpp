#include "PracticeOverlay.hpp"
#include <algorithm>
#include <SDL3/SDL.h>
#include "Renderer.hpp"
#include "RuntimeOptions.hpp"
#include "wasm/Api.hpp"
#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
#include "thprac_games.h"
extern "C" {
int th12_practice_ui_init(const unsigned char*,int,int);
void th12_practice_ui_save_path(const char*);
void th12_practice_ui_shutdown();void th12_practice_ui_key(int,int);
void th12_practice_ui_cancel();void th12_practice_ui_clear_keys();void th12_practice_ui_mobile(int,int);
int th12_practice_ui_pointer(int,int,float,float,int);int th12_practice_ui_wheel(float,float,float,float);
void th12_practice_ui_context(int,int,int,int,int);void th12_practice_ui_params(const int32_t*,int);
const int32_t* th12_practice_ui_parameters();void th12_practice_ui_tick(int);
int th12_practice_ui_capture();int th12_practice_ui_action();
}
#endif
namespace th12host {
void PracticeOverlay::initialize(Renderer& gpu){
#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
    if(initialized||!runtime_options.thprac)return;
    host::read_file(host::paths().font_file("unifont.otf"),font,32*1024*1024);
    if(font.empty())host::read_file(host::paths().font_file("msgothic.ttc"),font,32*1024*1024);
    th12_practice_ui_save_path(host::paths().save.c_str());
    initialized=th12_practice_ui_init(font.empty()?nullptr:font.data(),int(font.size()),runtime_options.language)==1;
    if(!initialized)return;
    unsigned char* pixels;int width,height;ImGui::GetIO().Fonts->GetTexDataAsRGBA32(&pixels,&width,&height);
    texture=gpu.create_texture(unsigned(width),unsigned(height),pixels,true);
    ImGui::GetIO().Fonts->SetTexID(reinterpret_cast<ImTextureID>(uintptr_t(texture)));
    th12_practice_enabled(1);
#else
    (void)gpu;
#endif
}
void PracticeOverlay::shutdown(Renderer& gpu){
#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
    practice_menu_open=false;
    if(initialized){gpu.delete_texture(texture);gpu.delete_texture(mask);mask=mask_serial=0;th12_practice_ui_shutdown();initialized=false;font.clear();}
#else
    (void)gpu;
#endif
}
void PracticeOverlay::key(int code,bool down){
#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
    if(initialized)th12_practice_ui_key(code,down);
#else
    (void)code;(void)down;
#endif
}
int PracticeOverlay::pointer(int type,int id,float x,float y,bool desktop){
#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
    return initialized?th12_practice_ui_pointer(type,id,x,y,int(desktop)):0;
#else
    (void)type;(void)id;(void)x;(void)y;(void)desktop;return 0;
#endif
}
void PracticeOverlay::clear(bool pointers){
#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
    if(initialized){if(pointers)th12_practice_ui_cancel();else th12_practice_ui_clear_keys();}
#else
    (void)pointers;
#endif
}
void PracticeOverlay::mobile(bool enabled,bool visible){
#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
    if(initialized)th12_practice_ui_mobile(enabled,visible);
#else
    (void)enabled;(void)visible;
#endif
}
void PracticeOverlay::wheel(float x,float y,float horizontal,float vertical){
#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
    if(initialized)th12_practice_ui_wheel(x,y,horizontal,vertical);
#else
    (void)x;(void)y;(void)horizontal;(void)vertical;
#endif
}
int PracticeOverlay::tick(int scene,bool ready,bool replay,int difficulty,unsigned held,std::array<int32_t,25>& params){
#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
    if(!initialized)return 0;
    const bool in_practice_menu=scene==1;
    th12_practice_ui_context(scene,ready,replay,difficulty,runtime_options.language);
    // The saved section identifies a destination, but does not encode the
    // active filter (Mid Boss, End Boss, Non Spell, or Spell Card).
    if(in_practice_menu&&!practice_menu_open)th12_practice_ui_params(params.data(),int(params.size()));
    practice_menu_open=in_practice_menu;
    th12_practice_ui_tick(int(held));
    const int action=th12_practice_ui_action();
    if(action==1)std::copy_n(th12_practice_ui_parameters(),params.size(),params.begin());
    return action;
#else
    (void)scene;(void)ready;(void)replay;(void)difficulty;(void)held;(void)params;return 0;
#endif
}
bool PracticeOverlay::captures()const{
#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
    return initialized&&th12_practice_ui_capture();
#else
    return false;
#endif
}
int PracticeOverlay::vertices()const{
#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
    const auto* data=initialized?ImGui::GetDrawData():nullptr;return data?data->TotalVtxCount:0;
#else
    return 0;
#endif
}
void PracticeOverlay::render(Renderer& gpu){
#if defined(TH12_ENABLE_THPRAC) && TH12_ENABLE_THPRAC
    if(!initialized)return;const ImDrawData* data=ImGui::GetDrawData();if(!data)return;
    gpu.flush();gpu.primitive(Renderer::Triangles);gpu.material(0);gpu.fog_color(0,0,0);
    for(int l=0;l<data->CmdListsCount;++l){const ImDrawList& list=*data->CmdLists[l];
        for(const ImDrawCmd& command:list.CmdBuffer){
            if(command.UserCallback){if(command.UserCallback!=ImDrawCallback_ResetRenderState)command.UserCallback(&list,&command);continue;}
            auto handle=texture;
            if(command.TextureId && command.TextureId!=ImGui::GetIO().Fonts->TexID){
                auto& image=*static_cast<THPrac::DrawImage*>(command.TextureId);
                if(mask_serial!=image.serial){
                    gpu.delete_texture(mask);
                    mask=gpu.create_texture(image.width,image.height,image.pixels,true);
                    mask_serial=image.serial;
                }
                handle=mask;
            }
            gpu.flush();gpu.clip(2);gpu.bind({handle,1,1,false,false,true},false);
            gpu.scissor(int(command.ClipRect.x*.5f),int(command.ClipRect.y*.5f),int((command.ClipRect.z-command.ClipRect.x)*.5f),int((command.ClipRect.w-command.ClipRect.y)*.5f));
            for(unsigned i=0;i<command.ElemCount;++i){const auto& v=list.VtxBuffer[int(command.VtxOffset+list.IdxBuffer[int(command.IdxOffset+i)])];const auto c=v.col;
                gpu.push({(v.pos.x-data->DisplayPos.x)*.5f,(v.pos.y-data->DisplayPos.y)*.5f,v.uv.x,v.uv.y,
                    float((c>>IM_COL32_R_SHIFT)&255)/255,float((c>>IM_COL32_G_SHIFT)&255)/255,
                    float((c>>IM_COL32_B_SHIFT)&255)/255,float((c>>IM_COL32_A_SHIFT)&255)/255,1,0});}
            gpu.flush();
        }
    }
    gpu.clip(0);
#else
    (void)gpu;
#endif
}
}
