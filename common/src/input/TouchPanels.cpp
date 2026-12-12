#include "TouchPanels.hpp"
#include <SDL3/SDL.h>
#include <algorithm>
#include <cstring>

namespace eagler::touch {
namespace {
struct Message {const char* key;const char* values[3];};
#include "TouchMessages.inc"
constexpr Message timingMessages[]={
    {"timing_show",{"显示帧时间","Frame timing","フレーム時間"}},
    {"timing_interval",{"显示间隔","Display","表示間隔"}},
    {"timing_peak",{"3秒峰值","Peak (3s)","3秒間の最大"}},
    {"timing_long",{"长间隔","Long intervals","長い間隔"}},
    {"timing_wait",{"正在采样","Sampling","計測中"}},
    {"timing_unavailable",{"无显示时间","No display timing","表示時刻なし"}},
};
// Touch renders before the room HUD. Focusing its settings must preserve
// that order when the two layers are drawn in one ImGui context.
constexpr ImGuiWindowFlags flags=ImGuiWindowFlags_NoTitleBar|ImGuiWindowFlags_NoResize|
    ImGuiWindowFlags_NoMove|ImGuiWindowFlags_NoSavedSettings|ImGuiWindowFlags_NoBringToFrontOnFocus;
}
const char* TouchPanels::Text(const char* key) const {
    for(const auto& item:timingMessages)if(!std::strcmp(item.key,key))return item.values[locale];
    const auto item=std::lower_bound(std::begin(messages),std::end(messages),key,
        [](const Message& entry,const char* value){return std::strcmp(entry.key,value)<0;});
    return item!=std::end(messages)&&!std::strcmp(item->key,key)?item->values[locale]:key;
}
void TouchPanels::ToggleSettings(){settings=!settings;Cancel();}
void TouchPanels::Close(){settings=false;Cancel();}
void TouchPanels::Cancel(){
    if(editingVolume){music=savedMusic;effects=savedEffects;if(preview)preview(music,effects);}
    editingVolume=false;events.clear();owner=0;down=false;
}
void TouchPanels::Pointer(int type,int id,float x,float y){
    if(type==0){if(owner)return;owner=id;}
    if(owner!=id)return;
    events.push_back({{x,y},type!=2});
    if(type==2)owner=0;
}
void TouchPanels::Settings(){
    ImGui::PushFont(labelFont);ImGui::SetWindowFontScale(13.f/14);
    auto* list=ImGui::GetWindowDrawList();
    for(int i=0;i<2;++i){
        ImGui::PushID(i);ImGui::SetCursorPosY(6+i*44+7.5f);ImGui::AlignTextToFramePadding();
        ImGui::TextUnformatted(Text(i?"settings_sfxVolume":"settings_bgmVolume"));
        const float sliderStart=std::max(100.f,ImGui::GetWindowWidth()-156);
        ImGui::SameLine(sliderStart);ImGui::SetNextItemWidth(std::max(64.f,ImGui::GetWindowWidth()-sliderStart-56));
        int& value=i?effects:music;const int oldMusic=music,oldEffects=effects;
        const bool moved=ImGui::SliderInt("##volume",&value,0,100,"",ImGuiSliderFlags_NoInput);
        if(ImGui::IsItemActivated()){savedMusic=oldMusic;savedEffects=oldEffects;editingVolume=true;}
        if(moved&&preview)preview(music,effects);
        if(editingVolume&&ImGui::IsItemDeactivatedAfterEdit()){
            editingVolume=false;if(changed)changed(music,effects);
        }
        const auto min=ImGui::GetItemRectMin(),max=ImGui::GetItemRectMax();
        const float left=min.x+6,right=max.x-6,y=(min.y+max.y)/2,x=left+(right-left)*value/100;
        list->AddLine({left,y},{right,y},IM_COL32(88,88,98,255),2);
        list->AddLine({left,y},{x,y},IM_COL32(228,228,231,255),2);
        list->AddCircleFilled({x,y},5,IM_COL32(31,32,36,255),24);
        list->AddCircle({x,y},5,IM_COL32(228,228,231,255),24,1.5f);
        char output[8];SDL_snprintf(output,sizeof(output),"%d%%",value);
        ImGui::SameLine(ImGui::GetWindowWidth()-12-ImGui::CalcTextSize(output).x);ImGui::TextUnformatted(output);
        ImGui::PopID();
    }
    float exitY=108;
    if(timingAvailable){ImGui::SetCursorPosY(100);ImGui::Checkbox(Text("timing_show"),&timingVisible);exitY+=32;}
    ImGui::SetCursorPosY(exitY-8);ImGui::Separator();ImGui::SetCursorPosY(exitY);
    if(ImGui::Button(Text(replay?"player_exitPlayback":"player_exitGame"),{-1,44})){
        SDL_Event quit{};quit.type=SDL_EVENT_QUIT;SDL_PushEvent(&quit);Close();
    }
    ImGui::SetWindowFontScale(1);ImGui::PopFont();
}

void TouchPanels::FrameInput(){
    auto& io=ImGui::GetIO();
    // ImGui samples the slider only while held. Coalesce consecutive moves,
    // leaving the press and release on separate frames from the last move.
    while(down && events.size()>1 && events[0].down && events[1].down)
        events.pop_front();
    if(!events.empty()){
        io.MousePos=events.front().point;
        down=events.front().down;
        events.pop_front();
    }
    io.MouseDown[0]=Open() && down;
}
void TouchPanels::Draw(float width,float height){
    if(!Open())return;
    // Let translated labels grow to the left, preserving the slider hit area.
    const float labelWidth=std::max(labelFont->CalcTextSizeA(13,FLT_MAX,0,Text("settings_bgmVolume")).x,
        labelFont->CalcTextSizeA(13,FLT_MAX,0,Text("settings_sfxVolume")).x);
    const ImVec2 size{std::min(std::max(256.f,labelWidth+178),width-24),timingAvailable?194.f:162.f};
    const ImVec2 pos{std::clamp(anchorPosition.x+anchorSize.x-size.x,12.f,width-size.x-12),
        std::clamp(anchorPosition.y+anchorSize.y+6+size.y<=height-12?anchorPosition.y+anchorSize.y+6:anchorPosition.y-size.y-6,12.f,std::max(12.f,height-size.y-12))};
    ImGui::SetNextWindowPos(pos);ImGui::SetNextWindowSize(size);
    auto& style=ImGui::GetStyle();style.WindowRounding=10;style.WindowPadding={12,6};
    style.FramePadding={8,8};style.ItemSpacing={8,10};style.ScrollbarSize=6;
    style.Colors[ImGuiCol_WindowBg]={31/255.f,32/255.f,36/255.f,1};
    style.Colors[ImGuiCol_ChildBg]={0,0,0,0};style.Colors[ImGuiCol_Text]={.925f,.925f,.937f,1};
    style.Colors[ImGuiCol_Border]={.216f,.22f,.247f,1};
    style.Colors[ImGuiCol_Header]={.18f,.18f,.20f,1};style.Colors[ImGuiCol_HeaderHovered]={.25f,.25f,.28f,1};
    style.Colors[ImGuiCol_FrameBg]={.24f,.24f,.27f,1};style.Colors[ImGuiCol_SliderGrab]={.89f,.89f,.91f,1};
    style.Colors[ImGuiCol_Button]={0,0,0,0};style.Colors[ImGuiCol_ButtonHovered]={.24f,.24f,.27f,1};
    style.Colors[ImGuiCol_ButtonActive]={.30f,.30f,.33f,1};
    style.Colors[ImGuiCol_NavHighlight]={.925f,.925f,.937f,.8f};
    if(settings){
        style.Colors[ImGuiCol_FrameBg]=style.Colors[ImGuiCol_FrameBgHovered]=style.Colors[ImGuiCol_FrameBgActive]={0,0,0,0};
        style.Colors[ImGuiCol_SliderGrab]=style.Colors[ImGuiCol_SliderGrabActive]={0,0,0,0};style.GrabMinSize=12;
    }
    ImGui::Begin("touch-panel",nullptr,flags|ImGuiWindowFlags_NoScrollWithMouse);
    if(ImGui::IsMouseClicked(0)&&!ImGui::IsWindowHovered(ImGuiHoveredFlags_ChildWindows))Close();
    if(settings)Settings();
    ImGui::End();
}
}
