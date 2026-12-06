#include "TouchPanels.hpp"
#include <SDL3/SDL.h>
#include <algorithm>
#include <cmath>
#include <cstring>

namespace eagler::touch {
namespace {
struct Message {const char* key;const char* values[3];};
#include "TouchMessages.inc"
constexpr ImGuiWindowFlags flags=ImGuiWindowFlags_NoTitleBar|ImGuiWindowFlags_NoResize|
    ImGuiWindowFlags_NoMove|ImGuiWindowFlags_NoSavedSettings;
}
const char* TouchPanels::Text(const char* key) const {
    const auto item=std::lower_bound(std::begin(messages),std::end(messages),key,
        [](const Message& entry,const char* value){return std::strcmp(entry.key,value)<0;});
    return item!=std::end(messages)&&!std::strcmp(item->key,key)?item->values[locale]:key;
}
void TouchPanels::ToggleHelp(){help=!help;settings=false;section=touchEnabled?1:0;Cancel();}
void TouchPanels::ToggleSettings(){settings=!settings;help=false;Cancel();}
void TouchPanels::Close(){help=settings=false;Cancel();}
void TouchPanels::Cancel(){
    if(editingVolume){music=savedMusic;effects=savedEffects;if(preview)preview(music,effects);}
    editingVolume=false;events.clear();owner=0;down=dragging=false;scroll=0;
}
void TouchPanels::Label(const char* text,float size){
    ImGui::PushFont(labelFont);ImGui::SetWindowFontScale(size/14);ImGui::TextUnformatted(text);
    ImGui::SetWindowFontScale(1);ImGui::PopFont();
}
void TouchPanels::Pointer(int type,int id,float x,float y){
    if(type==0){
        if(owner)return;
        owner=id;origin=position={x,y};dragging=false;
    }
    if(owner!=id)return;
    if(type==1&&help&&std::hypot(x-origin.x,y-origin.y)>8){
        dragging=true;scroll+=position.y-y;
    }
    position={x,y};
    if(!dragging)events.push_back({position,type!=2});
    else if(type==2)events.push_back({position,false});
    if(type==2)owner=0;
}
void TouchPanels::Paragraph(const char* key){
    ImGui::PushStyleColor(ImGuiCol_Text,ImVec4{236/255.f,236/255.f,239/255.f,.9f});
    ImGui::PushTextWrapPos(0);ImGui::TextUnformatted(Text(key));ImGui::PopTextWrapPos();ImGui::PopStyleColor();ImGui::Dummy({0,20});
}
void TouchPanels::Heading(const char* key,bool first){
    const float start=ImGui::GetCursorPosY()+(first?0:12);
    ImGui::SetCursorPosY(start+6);Label(Text(key),20);ImGui::SetCursorPosY(start+44);
}
void TouchPanels::Bullet(const char* key,bool last){
    const auto pos=ImGui::GetCursorScreenPos();const float start=ImGui::GetCursorPosX();
    ImGui::GetWindowDrawList()->AddCircleFilled({pos.x+3,pos.y+14},2,IM_COL32(236,236,239,230));
    ImGui::SetCursorPosX(start+16);ImGui::PushStyleColor(ImGuiCol_Text,ImVec4{236/255.f,236/255.f,239/255.f,.9f});
    ImGui::PushTextWrapPos(0);ImGui::TextUnformatted(Text(key));ImGui::PopTextWrapPos();ImGui::PopStyleColor();
    ImGui::SetCursorPosX(start);ImGui::Dummy({0,last?20.f:8.f});
}
void TouchPanels::Keys(){
    constexpr const char* keys[]={"help_arrowKeys","Z","X","Shift","Esc","Ctrl"};
    constexpr const char* labels[]={"help_moveSelect","help_fireConfirm","help_bombCancel","help_focusMove","help_pauseBack","help_skipDialogue"};
    for(int i=0;i<6;++i){
        const auto pos=ImGui::GetCursorScreenPos();const float start=ImGui::GetCursorPosY(),left=ImGui::GetCursorPosX(),width=ImGui::GetContentRegionAvail().x;
        const char* key=i?keys[i]:Text(keys[0]);const auto textSize=labelFont->CalcTextSizeA(13,FLT_MAX,0,key);
        auto* draw=ImGui::GetWindowDrawList();draw->AddRectFilled({pos.x,pos.y+11},{pos.x+textSize.x+16,pos.y+39.1f},IM_COL32(40,41,46,255),4);
        draw->AddRect({pos.x,pos.y+11},{pos.x+textSize.x+16,pos.y+39.1f},IM_COL32(55,56,63,255),4);
        draw->AddText(labelFont,13,{pos.x+8,pos.y+18.5f},IM_COL32(236,236,239,255),key);
        ImGui::SetCursorPos({left+std::max(96.f,width*.28f)+12,start+9});
        ImGui::PushStyleColor(ImGuiCol_Text,ImVec4{236/255.f,236/255.f,239/255.f,.9f});
        ImGui::PushTextWrapPos(0);ImGui::TextUnformatted(Text(labels[i]));ImGui::PopTextWrapPos();ImGui::PopStyleColor();
        const float end=std::max(start+49.1f,ImGui::GetCursorPosY()+9);
        if(i<5)draw->AddLine({pos.x,pos.y+end-start-1},{pos.x+width,pos.y+end-start-1},IM_COL32(55,56,63,255));
        ImGui::SetCursorPos({left,end});
    }
}
void TouchPanels::Help(){
    ImGui::SetCursorPos({21,20});Label(Text("help_title"),16);ImGui::SetCursorPos({ImGui::GetWindowWidth()-65,10});
    const auto close=ImGui::GetCursorScreenPos();
    if(ImGui::Button("##close-help",{44,44}))Close();
    auto* draw=ImGui::GetWindowDrawList();const ImU32 color=IM_COL32(176,176,185,255);
    draw->AddLine({close.x+18,close.y+18},{close.x+26,close.y+26},color,1.5f);
    draw->AddLine({close.x+18,close.y+26},{close.x+26,close.y+18},color,1.5f);
    const auto window=ImGui::GetWindowPos();draw->AddLine({window.x+1,window.y+65},{window.x+ImGui::GetWindowWidth()-1,window.y+65},IM_COL32(55,56,63,255));
    ImGui::SetCursorPos({21,65});ImGui::PushStyleVar(ImGuiStyleVar_ItemSpacing,{8,0});
    ImGui::BeginChild("help-body",{ImGui::GetWindowWidth()-42,ImGui::GetWindowHeight()-66},false);
    if(scroll){ImGui::SetScrollY(std::max(0.f,ImGui::GetScrollY()+scroll));scroll=0;}
    constexpr const char* titles[]={"help_gameControls","help_touchControls","help_manualLandscape","thprac"};
    for(int i=0;i<4;++i){
        if((i==1||i==2)&&!touchEnabled)continue;
        ImGui::PushID(i);
        const auto start=ImGui::GetCursorScreenPos();
        if(ImGui::Button("##section",{ImGui::GetContentRegionAvail().x,44}))section=section==i?-1:i;
        auto* row=ImGui::GetWindowDrawList();row->AddText(labelFont,15,{start.x,start.y+11},IM_COL32(236,236,239,255),i==3?"thprac":Text(titles[i]));
        const float x=ImGui::GetWindowPos().x+ImGui::GetWindowWidth()-8,y=start.y+22;
        const float d=section==i?-2.f:2.f;
        row->AddLine({x-4,y-d},{x,y+d},IM_COL32(176,176,185,255),1.5f);
        row->AddLine({x,y+d},{x+4,y-d},IM_COL32(176,176,185,255),1.5f);
        if(section==i){
            if(i==0){ImGui::Dummy({0,20});Paragraph("help_gameControlsIntro");Keys();Paragraph("help_gameControlsNote");}
            if(i==1){
                Heading("help_inGame",true);Paragraph("help_touchMove");
                Paragraph(focus=="two-finger"?"help_focusTwoFingerSummary":focus=="toggle-button"?"help_focusToggleSummary":"help_focusHoldSummary");
                Heading("help_menu");Bullet("help_slideConfirm");Bullet("help_twoFingerBack",true);
                Heading("help_dialogue");Paragraph("help_dialogueControls");
            }
            if(i==2){Paragraph("help_turnPhone");Paragraph("help_systemRotate");Paragraph("help_rotateVaries");Heading("help_autoRotate");Paragraph("help_autoRotateStep");}
            if(i==3){
                Paragraph("help_thpracIntro");
                if(touchEnabled){Paragraph("touch_cheatsAndSettings");Paragraph("help_thpracMobilePanels");Paragraph("help_thpracReplayMobile");}
                else{
                    constexpr const char* keys[]={"Backspace","Tab","F12","F1","F2","F3","F4","F5","F6","F7"};
                    constexpr const char* names[]={"touch_cheatMenu","help_tracker","touch_advancedMenu","touch_invincible","touch_infiniteLives","touch_infiniteBombs","touch_infinitePower","touch_timeLock","touch_autoBomb","touch_enemyBgm"};
                    for(int k=0;k<10;++k){ImGui::TextUnformatted(keys[k]);ImGui::SameLine(112);Paragraph(names[k]);}
                    Paragraph("help_thpracReplayDesktop");
                }
            }
        }
        ImGui::Separator();ImGui::PopID();
    }
    ImGui::EndChild();ImGui::PopStyleVar();
}
void TouchPanels::Settings(){
    ImGui::PushFont(labelFont);ImGui::SetWindowFontScale(13.f/14);
    auto* list=ImGui::GetWindowDrawList();
    for(int i=0;i<2;++i){
        ImGui::PushID(i);ImGui::SetCursorPosY(6+i*44+7.5f);ImGui::AlignTextToFramePadding();
        ImGui::TextUnformatted(Text(i?"settings_sfxVolume":"settings_bgmVolume"));
        ImGui::SameLine(100);ImGui::SetNextItemWidth(std::max(64.f,ImGui::GetWindowWidth()-156));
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
    ImGui::SetCursorPosY(100);ImGui::Separator();ImGui::SetCursorPosY(108);
    if(ImGui::Button(Text(replay?"player_exitPlayback":"player_exitGame"),{-1,44})){
        SDL_Event quit{};quit.type=SDL_EVENT_QUIT;SDL_PushEvent(&quit);Close();
    }
    ImGui::SetWindowFontScale(1);ImGui::PopFont();
}

void TouchPanels::FrameInput(){
    auto& io=ImGui::GetIO();io.MouseDown[0]=down;
    while(!events.empty()){
        const auto event=events.front();events.pop_front();io.MousePos=event.point;
        if(event.down!=down){down=event.down;io.MouseDown[0]=down;break;}
    }
    if(!Open())io.MouseDown[0]=false;
    if(dragging)io.MousePos={-FLT_MAX,-FLT_MAX};
}
void TouchPanels::Draw(float width,float height){
    if(!Open())return;
    const bool narrow=width<=600;
    const ImVec2 size=help?ImVec2{std::min(650.f,width-(narrow?24:32)),std::min(720.f,height*(narrow?.92f:.88f))}:
        ImVec2{std::min(256.f,width-24),162};
    const ImVec2 pos=help?ImVec2{(width-size.x)/2,(height-size.y)/2}:ImVec2{std::clamp(anchorPosition.x+anchorSize.x-size.x,12.f,width-size.x-12),
            std::clamp(anchorPosition.y+anchorSize.y+6+size.y<=height-12?anchorPosition.y+anchorSize.y+6:anchorPosition.y-size.y-6,12.f,std::max(12.f,height-size.y-12))};
    if(help)ImGui::GetBackgroundDrawList()->AddRectFilled({0,0},{width,height},IM_COL32(0,0,0,105));
    ImGui::SetNextWindowPos(pos);ImGui::SetNextWindowSize(size);
    auto& style=ImGui::GetStyle();style.WindowRounding=10;style.WindowPadding={help?20.f:12.f,help?16.f:6.f};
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
    if(!dragging&&ImGui::IsMouseClicked(0)&&!ImGui::IsWindowHovered(ImGuiHoveredFlags_ChildWindows))Close();
    if(help)Help();else if(settings)Settings();
    ImGui::End();
}
}
