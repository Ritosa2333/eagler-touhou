#include "../overlay/ImGuiHost.hpp"
#include <eagler/input/NativeTouch.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include "TouchPanels.hpp"
#include "TouchLayer.hpp"
#include <eagler/presentation/SdlGameViewport.hpp>
#include <imgui.h>
#include <imgui_freetype.h>
#include <imgui_impl_opengl3.h>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <limits>
#include <map>
#include <string>
#include <tuple>
#include <vector>

namespace eagler::touch {
namespace {
using Json=nlohmann::json;
enum Control {Focus,Fire,Bomb,Joystick,Escape,Restart,Function,Tracker,Practice,Zoom,Settings,Rotate,Exit,Count,Panel,Ignored};
constexpr const char* names[]={"focus","fire","bomb","joystick","escape","restart","function","thpracTab","thpracMenu"};
struct Box {float x=0,y=0,w=0,h=0,scale=1,priority=0;bool visible=false;
    bool Contains(float px,float py,float radius=12)const{
        if(!visible||px<x||py<y||px>=x+w||py>=y+h)return false;
        radius=std::min({radius,w/2,h/2});
        // Clamp locally. Adding the origin before subtracting a fractional
        // radius can round the upper bound below the lower one on circles.
        const float dx=px-x-std::clamp(px-x,radius,w-radius);
        const float dy=py-y-std::clamp(py-y,radius,h-radius);
        return dx*dx+dy*dy<=radius*radius;
    }};
struct Contact {int id;Control control;float x,y;};
using ContactKey=std::tuple<bool,Uint64,Uint64>;
struct Pinch {bool active=false;ContactKey a{},b{};float distance=1,scale=1,x=0,y=0;};
struct State {
    Controls controls;
    // A display-only frame can drain SDL events before the next game tick.
    // Publish serials only at Sample so blur can retire unconsumed taps
    // without rewinding counters already seen by the game.
    std::uint32_t pendingBomb=0,pendingEscape=0;
    GameControls game;
    bool joystickDefaults=false,resultMenu=false;
    std::uint8_t functionKey=0;
    bool functionHeld=false;
    std::string functionLabel;
    bool autoFire=true,firePressed=false;
    Json profiles;
    std::array<Box,Count> boxes{};
    std::map<ContactKey,Contact> contacts;
    TouchPanels panels;
    void (*preferences)(int,int,bool)=nullptr;
    void (*rotate)()=nullptr;
    std::array<Uint64,256> pulses{};
    std::array<bool,SDL_SCANCODE_COUNT> suppressedKeys{};
    std::array<bool,SDL_SCANCODE_COUNT> uiKeys{},uiPressed{};
    ImGuiContext* context=nullptr;
    overlay::detail::WindowBinding binding;
    SDL_WindowID inputWindow=0;
    ImFont* buttonFont=nullptr;
    ImFont* largeFont=nullptr;
    std::string fontPrefix,focusMode="hold-button";
    bool failed=false,configured=false,layoutDirty=true,magnifier=false,replay=false,gameReplay=false,practice=false,practiceOpen=false,menu=false,restart=false,thprac=false;
    int locale=0,nextId=1,width=0,height=0;
    SDL_Rect safe{};
    float density=1,opacity=1,viewportX=0,zoom=1,panX=0,panY=0;
    Uint64 lastFrame=0;
    struct {bool supported=false,ready=false;double interval=0,peak=0;unsigned longs=0;const char* profile=nullptr;} displayTiming;
    Pinch pinch;
} state;
std::uint64_t panelOpenings=0;
const char* Tr(const char* key){return state.panels.Text(key);}
float Number(const Json& j,const char* key,float fallback,float minimum,float maximum){
    const auto i=j.find(key);if(i==j.end()||!i->is_number())return fallback;
    const float value=i->get<float>();return std::isfinite(value)?std::clamp(value,minimum,maximum):fallback;
}
void Transform(){presentation::nativeViewport={state.viewportX,state.zoom,state.panX*state.density,state.panY*state.density};}
void Geometry(SDL_Window* window){
    int pixelsW=0,pixelsH=0;if(!window||!SDL_GetWindowSizeInPixels(window,&pixelsW,&pixelsH))return;
#ifdef __EMSCRIPTEN__
    // Moving a browser window between displays can change DPR without a new GL context.
    const float density=SDL_GetWindowPixelDensity(window);
    if(density>0&&std::abs(density-state.density)>.01f){
        state.density=density;
        state.layoutDirty=true;
        state.binding.Destroy(state.context);
        state.panels.labelFont=state.buttonFont=state.largeFont=nullptr;
    }
#endif
    const auto id=SDL_GetWindowID(window);
    if(state.inputWindow && state.inputWindow!=id){
        Cancel();
        state.suppressedKeys.fill(false);
    }
    state.layoutDirty|=state.inputWindow!=id;
    state.inputWindow=id;
    const float width=pixelsW/state.density,height=pixelsH/state.density;
    if(state.width&&((pixelsW!=state.width)||(pixelsH!=state.height))){Cancel();state.zoom=1;state.panX=state.panY=0;}
    const bool resized=state.width!=pixelsW||state.height!=pixelsH;
    state.layoutDirty|=resized;
    state.width=pixelsW;state.height=pixelsH;
    if(!state.profiles.is_object())return;
    int windowW=0,windowH=0;if(!SDL_GetWindowSize(window,&windowW,&windowH)||windowW<=0||windowH<=0)return;
    SDL_Rect safeWindow{};if(!SDL_GetWindowSafeArea(window,&safeWindow))safeWindow={0,0,windowW,windowH};
    // SDL reports the safe area in window coordinates, not drawable pixels.
    const float pixelX=float(pixelsW)/windowW,pixelY=float(pixelsH)/windowH;
    const int safeLeft=std::lround(safeWindow.x*pixelX),safeTop=std::lround(safeWindow.y*pixelY);
    const SDL_Rect safePixels{safeLeft,safeTop,int(std::lround((safeWindow.x+safeWindow.w)*pixelX))-safeLeft,int(std::lround((safeWindow.y+safeWindow.h)*pixelY))-safeTop};
    const bool safeChanged=std::tie(state.safe.x,state.safe.y,state.safe.w,state.safe.h)!=std::tie(safePixels.x,safePixels.y,safePixels.w,safePixels.h);
    if(!safeChanged&&!state.layoutDirty)return;
    state.layoutDirty=false;
    const auto& profile=state.profiles.at(width>=height?"landscape":"portrait");
    if(resized||safeChanged){
        state.safe=safePixels;SDL_Log("Native touch viewport=%dx%d density=%.3f safe=%d,%d,%d,%d display=%.3f pixel=%.3f",pixelsW,pixelsH,state.density,safePixels.x,safePixels.y,safePixels.w,safePixels.h,SDL_GetWindowDisplayScale(window),SDL_GetWindowPixelDensity(window));
    }
    const float sx=std::max(8.f,safePixels.x/state.density),sy=std::max(8.f,safePixels.y/state.density);
    const float sw=std::max(1.f,width-sx-std::max(8.f,(pixelsW-safePixels.x-safePixels.w)/state.density));
    const float sh=std::max(1.f,height-sy-std::max(8.f,(pixelsH-safePixels.y-safePixels.h)/state.density));
    const auto offset = [](float center, float extent, float span) {
        const float margin = std::min(span / 2, extent / 2 + 6);
        return std::clamp(center,margin,span-margin)-extent/2;
    };
    const auto& controls=profile.at("controls");
    for(int i=0;i<9;++i){
        const auto& item=controls.at(names[i]);auto& b=state.boxes[i];
        const float responsive=i==Joystick?(width<=760?112.f:128.f):i==Restart?(width<=760?40.f:42.f):0;
        const float bw=responsive?responsive:Number(item,"width",44,1,500),bh=responsive?responsive:Number(item,"height",44,1,500);
        b.scale=std::min({Number(item,"scale",1,.6f,3),std::max(1.f,sw-12)/bw,std::max(1.f,sh-12)/bh});
        b.w=bw*b.scale;b.h=bh*b.scale;
        b.x=sx+offset(Number(item,"x",.5f,0,1)*sw,b.w,sw);
        b.y=sy+offset(Number(item,"y",.5f,0,1)*sh,b.h,sh);
        b.priority=Number(item,"priority",float(i),0,100);
        b.visible=state.controls.enabled;
    }
    const bool joystick=state.controls.mode>=2;
    const bool custom=profile.value("custom",false);
    state.joystickDefaults=joystick&&!custom;
    if((state.game.responsiveDefaults||joystick)&&!custom){
        const bool portrait=height>width;
        const float stick=width<=760?112:128,edge=width<=760?10:18;
        const auto place=[&](Control c,float x,float y,float w,float h){
            auto& b=state.boxes[c];
            b.w=w;
            b.h=h;
            b.x=sx+offset(x-sx+w/2,w,sw);
            b.y=sy+offset(y-sy+h/2,h,sh);
        };
        // Clamp all three rows together. Moving Bomb up independently for
        // the navigation bar would cover the lower half of Focus.
        // In joystick modes reserve the utility strip on the right in
        // landscape and at the top in portrait. Keep both thumbs apart.
        const float rightStrip=joystick&&!portrait?52:0,topStrip=joystick&&portrait?52:0;
        // Below the minimum editable scale, use the space above the stick.
        const bool stacked=joystick&&portrait&&sw-12<(stick+8+168)*.6f;
        const float across=std::min(1.f,std::max(1.f,sw-12-rightStrip)/(joystick&&!stacked?stick+8+168:168));
        const float stickScale=joystick?std::min(across,std::max(1.f,sh-64)/stick):1;
        const float diameter=stick*stickScale;
        const float availableH=std::max(1.f,sh-topStrip-(stacked?diameter+8:0));
        const float scale=std::min(across,std::max(1.f,availableH-12)/228);
        const float groupW=168*scale,groupH=228*scale;
        const float left=joystick?sx+sw-6-rightStrip-groupW:portrait?8.f:56.f;
        const float top=portrait?height-244:height/2-96;
        const float originX=sx+offset(left-sx+groupW/2,groupW,sw);
        const float originY=sy+topStrip+offset(top-sy-topStrip+groupH/2,groupH,availableH);
        const auto action=[&](Control c,float x,float y,float w,float h){
            auto& b=state.boxes[c];
            b.x=originX+x*scale;b.y=originY+y*scale;
            b.w=w*scale;b.h=h*scale;
            b.scale=scale*Number(controls.at(names[c]),"scale",1,.6f,3);
        };
        action(Fire,0,0,64,60);
        action(Focus,0,68,136,56);
        action(Bomb,0,132,96,96);
        action(Function,104,132,64,64);
        if(joystick)state.boxes[Joystick].scale=stickScale;
        place(Joystick,edge,height-edge-diameter,diameter,diameter);
        if(joystick){
            // The top row can contain four 52dp tools on Web. On short
            // displays keep Restart beside Escape, clear of the stick.
            const float pauseY=sy+6+(portrait&&sw<264?52:0);
            const bool beside=!portrait&&sh<diameter+114&&originX>=sx+106;
            const float restart=width<=760?40:42;
            place(Escape,sx+6,pauseY,44,44);
            place(Restart,sx+(beside?58:6),pauseY+(beside?0:52),restart,restart);
            // Fit the practice button beside Fire, clear of Focus and Bomb.
            action(Practice,72,14,portrait?88:96,32);
        }else{
            place(Escape,12,12,44,44);place(Restart,width<=760?8:10,width<=760?58:60,width<=760?40:42,width<=760?40:42);
            place(Practice,width-(portrait?96:106),height/2-50,portrait?88:96,32);
        }
    }
    state.boxes[Focus].visible&=state.focusMode!="two-finger";
    state.boxes[Joystick].visible&=state.controls.mode>=2;
    state.boxes[Restart].visible&=state.restart;
    state.boxes[Function].visible&=state.functionKey!=0&&!state.replay&&!state.practiceOpen;
    state.boxes[Tracker].visible&=state.game.tracker&&PracticePanelsEnabled()&&!state.practiceOpen;
    state.boxes[Practice].visible&=state.thprac&&state.practice&&!state.gameReplay&&!state.replay&&!state.practiceOpen;
    for(auto c:{Focus,Fire,Bomb,Joystick,Restart})state.boxes[c].visible&=!state.replay&&!state.practiceOpen;
    // Leave movement, taps, Escape and the tools available over local results.
    if(state.resultMenu)for(auto c:{Focus,Fire,Bomb,Restart,Function})state.boxes[c].visible=false;
    state.boxes[Escape].visible&=!state.replay;
    float utilityOffset=0;
    for(auto c:{Rotate,Zoom,Settings}){
        auto& b=state.boxes[c];b={std::max(sx+4,sx+sw-48-(height>width?utilityOffset:0)),sy+4+(height>width?0:utilityOffset),44,44,1,float(101+c),state.configured&&(c!=Zoom||state.magnifier)&&(c!=Rotate||state.rotate)};
        if(b.visible)utilityOffset+=52;
    }
    state.panels.anchorPosition={state.boxes[Settings].x,state.boxes[Settings].y};state.panels.anchorSize={44,44};
    state.boxes[Exit]={12,12,44,44,1,120,state.configured&&state.replay};
    state.viewportX=Number(profile.value("viewport",Json::object()),"x",0,-.5f,.5f);Transform();
}
void Pulse(int key){state.pulses[key]=SDL_GetTicks()+70;}
void CancelPulses(){
    state.pendingBomb=state.pendingEscape=0;
    state.pulses.fill(0);
}
void Activate(Control control){
    if(control==Fire){
        if(state.game.fire==FireMode::Held)state.controls.fire=state.firePressed=true;
        else{
            state.controls.fire=state.autoFire=!state.autoFire;
            if(state.preferences)state.preferences(state.panels.music,state.panels.effects,state.autoFire);
        }
    }
    if(control==Focus)state.controls.focus=state.focusMode=="toggle-button"?!state.controls.focus:true;
    if(control==Bomb)++state.pendingBomb;
    if(control==Escape){if(state.practiceOpen)Pulse(27);else ++state.pendingEscape;}
    if(control==Restart)Pulse('R');
    if(control==Function&&state.functionKey)Pulse(state.functionKey);
    if(control==Tracker)Pulse(9);
    if(control==Practice)state.menu=!state.menu;
    if(control==Zoom){state.zoom=1;state.panX=state.panY=0;state.pinch={};Transform();}
    if(control==Settings)state.panels.ToggleSettings();
    if(control==Rotate&&state.rotate)state.rotate();
    if(control==Exit){SDL_Event event{};event.type=SDL_EVENT_QUIT;SDL_PushEvent(&event);}
    if(state.panels.Open()){
        ++panelOpenings;
        state.uiKeys.fill(false);state.uiPressed.fill(false);
        const auto* keys=SDL_GetKeyboardState(nullptr);for(int i=0;i<SDL_SCANCODE_COUNT;++i)state.suppressedKeys[i]=state.suppressedKeys[i]||keys[i];
        state.controls.focus=false;state.controls.joystickX=state.controls.joystickY=0;state.pinch={};CancelPulses();
        if(state.game.fire==FireMode::Held)state.controls.fire=state.firePressed=false;
        for(auto& entry:state.contacts)
            if(entry.second.control==Count||entry.second.control==Function||entry.second.control==Joystick||
               entry.second.control==Focus||(entry.second.control==Fire&&state.game.fire==FireMode::Held))
                entry.second.control=Ignored;
    }
}
void Stick(const Contact& contact){
    const auto b=state.boxes[Joystick];const float travel=std::min(b.w,b.h)*.34f;
    float x=(contact.x-b.x-b.w/2)/travel,y=(contact.y-b.y-b.h/2)/travel;
    const float distance=std::hypot(x,y),magnitude=std::clamp((distance-.16f)/.84f,0.f,1.f);
    state.controls.joystickX=distance>0?std::floor(x/distance*magnitude*32767+.5f):0;
    state.controls.joystickY=distance>0?std::floor(y/distance*magnitude*32767+.5f):0;
}
void BeginPinch(){
    if(!state.magnifier){state.pinch={};return;}
    std::vector<std::pair<ContactKey,Contact>> direct;
    for(const auto& item:state.contacts)if(item.second.control==Count&&!std::get<0>(item.first))direct.push_back(item);
    std::stable_sort(direct.begin(),direct.end(),[](const auto& a,const auto& b){return a.second.id<b.second.id;});
    if(direct.size()<2){state.pinch={};return;}
    const auto a=direct[0],b=direct[1];const float x=(a.second.x+b.second.x)/2,y=(a.second.y+b.second.y)/2;
    state.pinch={true,a.first,b.first,std::max(1.f,std::hypot(a.second.x-b.second.x,a.second.y-b.second.y)),state.zoom,
        (x-state.panX-state.viewportX*state.width/state.density)/state.zoom,(y-state.panY)/state.zoom};
}
void ReleaseContact(decltype(state.contacts)::iterator found){
    const auto owner=found->second.control;
    state.contacts.erase(found);
    if(owner==Joystick)state.controls.joystickX=state.controls.joystickY=0;
    if(owner==Focus&&state.focusMode=="hold-button"){
        state.controls.focus=false;for(const auto& item:state.contacts)state.controls.focus|=item.second.control==Focus;
    }
    if(owner==Fire&&state.game.fire==FireMode::Held){
        state.controls.fire=false;for(const auto& item:state.contacts)state.controls.fire|=item.second.control==Fire;
    }
    BeginPinch();
}
void ZoomMove(){
    const auto& pinch=state.pinch;if(!pinch.active)return;
    const auto a=state.contacts.find(pinch.a),b=state.contacts.find(pinch.b);if(a==state.contacts.end()||b==state.contacts.end())return;
    const auto x=a->second,y=b->second;
    state.zoom=std::clamp(pinch.scale*std::hypot(x.x-y.x,x.y-y.y)/pinch.distance,1.f,3.f);
    const float width=state.width/state.density,height=state.height/state.density;
    state.panX=std::clamp((x.x+y.x)/2-state.viewportX*width-pinch.x*state.zoom,width-width*state.zoom,0.f);
    state.panY=std::clamp((x.y+y.y)/2-pinch.y*state.zoom,height-height*state.zoom,0.f);Transform();
}

void Text(ImDrawList* list,const Box& box,const char* text,float size,ImU32 color,float dy=0,float asciiTracking=0,ImFont* font=nullptr){
    if(!font)font=state.buttonFont;auto measured=font->CalcTextSizeA(size,FLT_MAX,0,text);
    if(asciiTracking)measured.x+=std::strlen(text)*asciiTracking;
    else if(state.joystickDefaults&&measured.x>box.w-8*box.scale){
        size*=(box.w-8*box.scale)/measured.x;
        measured=font->CalcTextSizeA(size,FLT_MAX,0,text);
    }
    ImVec2 pos{box.x+(box.w-measured.x)/2,box.y+(box.h-measured.y)/2+dy};
    if(!asciiTracking)list->AddText(font,size,pos,color,text);
    else for(const char* c=text;*c;++c){list->AddText(font,size,pos,color,c,c+1);pos.x+=font->CalcTextSizeA(size,FLT_MAX,0,c,c+1).x+asciiTracking;}
}
struct IconStroke {const ImVec2* points;std::size_t count;bool closed;};
#include "TouchUtilityIcons.inc"

template<std::size_t N>
void DrawUtilityIcon(ImDrawList* list,const Box& box,ImU32 color,const IconStroke (&strokes)[N]){
    const ImVec2 origin{box.x+(box.w-24)/2,box.y+(box.h-24)/2};
    const auto translate=[origin](ImVec2 p){return ImVec2{p.x+origin.x,p.y+origin.y};};
    for(const auto& stroke:strokes){
        for(std::size_t i=0;i<stroke.count;++i)list->PathLineTo(translate(stroke.points[i]));
        list->PathStroke(color,stroke.closed?ImDrawFlags_Closed:ImDrawFlags_None,2);
        if(!stroke.closed){
            list->AddCircleFilled(translate(stroke.points[0]),1,color,8);
            list->AddCircleFilled(translate(stroke.points[stroke.count-1]),1,color,8);
        }
    }
}
void DrawButton(ImDrawList* list,Control control){
    const auto b=state.boxes[control];if(!b.visible)return;
    const float opacity=state.controls.enabled&&!state.replay?state.opacity:1;
    const auto Color=[opacity](int r,int g,int b,int a=255){return IM_COL32(r,g,b,int(a*opacity));};
    const bool on=(control==Fire&&state.controls.fire)||(control==Focus&&state.controls.focus)||(control==Practice&&state.menu);
    const auto fg=on?Color(50,36,61):Color(232,230,232);
    const auto bg=control==Joystick?Color(42,34,50,179):on?Color(231,214,239):Color(24,24,27,209);
    const ImVec2 start{b.x,b.y},end{b.x+b.w,b.y+b.h};const float rounding=control==Bomb||control==Joystick?std::min(b.w,b.h)/2:12*b.scale;
    list->AddRectFilled(start,end,bg,rounding);list->AddRect(start,end,control==Joystick?Color(218,193,232,36):Color(255,255,255,18),rounding,0,b.scale);
    const float scale=b.scale;
    if(control==Bomb){Text(list,b,"B",24*scale,fg,-4.333f*scale,0,state.largeFont);Text(list,b,"BOMB",8*scale,fg,14.5f*scale,.96f*scale);}
    else if(control==Focus){
        const char* title=Tr("touch_focus");const char* mode=Tr(state.focusMode=="toggle-button"?"touch_actionToggle":"touch_actionHold");
        auto* font=state.buttonFont;const auto titleSize=font->CalcTextSizeA(18*scale,FLT_MAX,0,title),modeSize=font->CalcTextSizeA(10*scale,FLT_MAX,0,mode);
        const float x=b.x+(b.w-titleSize.x-modeSize.x-scale)/2,y=b.y+(b.h-titleSize.y)/2;
        list->AddText(font,18*scale,{x,y},fg,title);list->AddText(font,10*scale,{x+titleSize.x+scale,y+8*scale},fg,mode);
    }else if(control==Fire){
        Text(list,b,Tr("touch_fire"),17*scale,fg,-7.5f*scale);
        Text(list,b,Tr(state.game.fire==FireMode::Held?"touch_actionHold":"touch_actionToggle"),10*scale,fg,12.3f*scale);
    }
    else if(control==Joystick){
        const ImVec2 center{b.x+b.w/2,b.y+b.h/2};list->AddCircle(center,std::min(b.w,b.h)*.36f,Color(231,214,239,51),48,scale);
        ImVec2 knob=center;bool active=false;
        for(const auto& item:state.contacts)if(item.second.control==Joystick){
            const float dx=item.second.x-center.x,dy=item.second.y-center.y,distance=std::hypot(dx,dy),travel=std::min(b.w,b.h)*.34f;
            const float ratio=distance>travel?travel/distance:1;knob={center.x+dx*ratio,center.y+dy*ratio};active=true;break;
        }
        const float radius=(state.width/state.density<=760?22:24)*scale;
        if(active)list->AddCircleFilled(knob,radius+5*scale,Color(231,214,239,32),32);
        list->AddCircleFilled(knob,radius,active?Color(231,214,239):Color(101,81,111),32);list->AddCircle(knob,radius,Color(255,255,255,23),32,scale);
    }else if(control==Practice){
        const char* text=Tr("touch_cheatsAndSettings");
        float size=11*scale;
        const float wrap=b.w-(state.joystickDefaults?8:12)*scale;
        auto measured=state.buttonFont->CalcTextSizeA(size,FLT_MAX,wrap,text);
        if(state.joystickDefaults){
            // Keep CJK labels on one line and leave room for two English
            // lines without changing the practice button's hit box.
            const float lines=std::strchr(text,' ')?2:1;
            while(measured.y>size*lines+.1f&&size>8*scale){
                size-=.5f*scale;
                measured=state.buttonFont->CalcTextSizeA(size,FLT_MAX,wrap,text);
            }
        }
        list->AddText(state.buttonFont,size,{b.x+(b.w-measured.x)/2,b.y+(b.h-measured.y)/2},fg,text,nullptr,wrap);
    }else if(control==Function)Text(list,b,state.functionLabel.c_str(),17*scale,fg);
    else if(control==Tracker)Text(list,b,"Tab",14*scale,fg);
    else if(control==Zoom)Text(list,b,Tr("action_reset"),12,fg);
    else if(control==Settings)DrawUtilityIcon(list,b,fg,touchSettings);
    else if(control==Rotate)DrawUtilityIcon(list,b,fg,touchRotate);
    else if(control==Exit){
        list->AddRect({b.x+12,b.y+14},{b.x+22,b.y+30},fg,2,0,1.8f);list->AddLine({b.x+20,b.y+22},{b.x+32,b.y+22},fg,1.8f);
        list->AddLine({b.x+27,b.y+17},{b.x+32,b.y+22},fg,1.8f);list->AddLine({b.x+27,b.y+27},{b.x+32,b.y+22},fg,1.8f);
    }
    else Text(list,b,control==Escape?"ESC":"R",12,fg);
}
void DrawButtons(){
    auto* list=ImGui::GetBackgroundDrawList();
    std::array<int,Count> order{};for(int i=0;i<Count;++i)order[i]=i;
    std::stable_sort(order.begin(),order.end(),[](int a,int b){return state.boxes[a].priority<state.boxes[b].priority;});
    for(int i:order)DrawButton(list,Control(i));
}
bool Initialize(SDL_Window* window){
    if(!state.binding.Bind(window))return false;
    overlay::detail::ContextScope scope;
    state.context=ImGui::CreateContext();ImGui::SetCurrentContext(state.context);
    auto& io=ImGui::GetIO();io.IniFilename=nullptr;io.LogFilename=nullptr;
    io.ConfigFlags|=ImGuiConfigFlags_NavEnableKeyboard;
    constexpr SDL_Scancode keys[]={SDL_SCANCODE_TAB,SDL_SCANCODE_LEFT,SDL_SCANCODE_RIGHT,SDL_SCANCODE_UP,SDL_SCANCODE_DOWN,
        SDL_SCANCODE_PAGEUP,SDL_SCANCODE_PAGEDOWN,SDL_SCANCODE_HOME,SDL_SCANCODE_END,SDL_SCANCODE_INSERT,SDL_SCANCODE_DELETE,
        SDL_SCANCODE_BACKSPACE,SDL_SCANCODE_SPACE,SDL_SCANCODE_RETURN,SDL_SCANCODE_ESCAPE,SDL_SCANCODE_KP_ENTER,
        SDL_SCANCODE_A,SDL_SCANCODE_C,SDL_SCANCODE_V,SDL_SCANCODE_X,SDL_SCANCODE_Y,SDL_SCANCODE_Z};
    static_assert(std::size(keys)==ImGuiKey_COUNT);
    for(int i=0;i<ImGuiKey_COUNT;++i)io.KeyMap[i]=keys[i];
    const bool fontsReady=detail::AddControlFonts(*io.Fonts);
    io.FontDefault=state.buttonFont;
    io.FontGlobalScale=1/state.density;
    bool ok=fontsReady&&ImGuiFreeType::BuildFontAtlas(io.Fonts,0);
    const char* shader="#version 300 es";
#ifdef IMGUI_IMPL_OPENGL_LOADER_CUSTOM
    int profile=0;
    if(ok)ok=SDL_GL_GetAttribute(SDL_GL_CONTEXT_PROFILE_MASK,&profile);
    if(ok && !(profile&SDL_GL_CONTEXT_PROFILE_ES))shader="#version 330 core";
#endif
    if(ok)ok=ImGui_ImplOpenGL3_Init(shader);
    if(!ok){state.failed=true;SDL_Event quit{};quit.type=SDL_EVENT_QUIT;SDL_PushEvent(&quit);ImGui::DestroyContext(state.context);state.context=nullptr;SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot initialize touch font or renderer");}
    return ok;
}
}
bool detail::AddControlFonts(ImFontAtlas& atlas){
    if(!state.configured || state.failed || atlas.Locked)return false;
    const auto& stem=state.fontPrefix;
    ImFontConfig buttonConfig,largeConfig;
    // 1.82 FreeType selects NOMINAL sizing with Bitmap. The bundled Noto
    // outlines have no bitmap strikes. REAL_DIM otherwise shrinks CSS sizes.
    buttonConfig.FontBuilderFlags=largeConfig.FontBuilderFlags=ImGuiFreeTypeBuilderFlags_Bitmap;
    buttonConfig.GlyphOffset.y=-.28f*14*state.density;
    largeConfig.GlyphOffset.y=-.28f*36*state.density;
    // The desktop ImGui build uses narrow fopen. Launcher paths are UTF-8.
    auto load=[&](const char* suffix,float size,ImFontConfig& config,const ImWchar* ranges)->ImFont*{
        std::ifstream file(std::filesystem::u8path(stem+suffix),std::ios::binary|std::ios::ate);
        const auto length=file.tellg();
        if(length<=0||length>std::numeric_limits<int>::max())return nullptr;
        auto* data=static_cast<char*>(ImGui::MemAlloc(static_cast<int>(length)));
        if(!data)return nullptr;
        if(!file.seekg(0).read(data,length)){ImGui::MemFree(data);return nullptr;}
        return atlas.AddFontFromMemoryTTF(data,static_cast<int>(length),size*state.density,&config,ranges);
    };
    // The installed fonts are subset to the launcher labels. Let FreeType see
    // the full BMP subset, including function symbols like TH03's U+21E7.
    static constexpr ImWchar buttonRanges[]{0x20,0xfffd,0};
    state.buttonFont=load("-600.ttf",14,buttonConfig,buttonRanges);
    state.largeFont=load("-700.ttf",36,largeConfig,atlas.GetGlyphRangesDefault());
    state.panels.labelFont=state.buttonFont;
    return state.buttonFont && state.largeFont;
}

namespace {
void PrepareInput(ImGuiIO& io){
    if(!state.panels.Open()){state.uiKeys.fill(false);state.uiPressed.fill(false);}
    static_assert(sizeof(io.KeysDown)/sizeof(io.KeysDown[0])==SDL_SCANCODE_COUNT);
    for(int i=0;i<SDL_SCANCODE_COUNT;++i)io.KeysDown[i]=state.uiKeys[i]||state.uiPressed[i];
    state.uiPressed.fill(false);
    io.KeyCtrl=io.KeysDown[SDL_SCANCODE_LCTRL]||io.KeysDown[SDL_SCANCODE_RCTRL];io.KeyShift=io.KeysDown[SDL_SCANCODE_LSHIFT]||io.KeysDown[SDL_SCANCODE_RSHIFT];
    io.KeyAlt=io.KeysDown[SDL_SCANCODE_LALT]||io.KeysDown[SDL_SCANCODE_RALT];io.KeySuper=io.KeysDown[SDL_SCANCODE_LGUI]||io.KeysDown[SDL_SCANCODE_RGUI];
    state.panels.FrameInput();
}

void DrawLayer(ImGuiIO& io){
    DrawButtons();
    state.panels.Draw(io.DisplaySize.x,io.DisplaySize.y);
#ifdef __EMSCRIPTEN__
    static bool panelOpen=false;
    if(panelOpen!=state.panels.Open()){
        panelOpen=state.panels.Open();
        EM_ASM({Module.onTouchPanel?.(!!$0);},int(panelOpen));
    }
#endif
    if(state.panels.timingAvailable&&state.panels.timingVisible){
        const auto& timing=state.displayTiming;
        char lines[4][96]{};int count=0;
        if(timing.ready){
            SDL_snprintf(lines[count++],sizeof(lines[0]),"%s %.1f ms",Tr("timing_interval"),timing.interval);
            SDL_snprintf(lines[count++],sizeof(lines[0]),"%s %.1f ms",Tr("timing_peak"),timing.peak);
            SDL_snprintf(lines[count++],sizeof(lines[0]),"%s %u",Tr("timing_long"),timing.longs);
        }else SDL_snprintf(lines[count++],sizeof(lines[0]),"%s",Tr(timing.supported?"timing_wait":"timing_unavailable"));
        int swapInterval=0;
        if(timing.profile)SDL_snprintf(lines[count++],sizeof(lines[0]),"%s",timing.profile);
        else if(SDL_GL_GetSwapInterval(&swapInterval))
            SDL_snprintf(lines[count++],sizeof(lines[0]),"VSync %s (%d)",swapInterval?"on":"off",swapInterval);
        constexpr float size=12,padding=8,lineHeight=18;
        float width=0;
        for(int i=0;i<count;++i)width=std::max(width,state.buttonFont->CalcTextSizeA(size,FLT_MAX,0,lines[i]).x);
        const ImVec2 pos{std::max(8.f,io.DisplaySize.x-width-padding*2-8),std::max(8.f,io.DisplaySize.y-lineHeight*count-padding*2-8)};
        auto* overlay=ImGui::GetForegroundDrawList();
        overlay->AddRectFilled(pos,{pos.x+width+padding*2,pos.y+lineHeight*count+padding*2},IM_COL32(24,24,27,232),8);
        for(int i=0;i<count;++i)overlay->AddText(state.buttonFont,size,{pos.x+padding,pos.y+padding+i*lineHeight},i&&timing.longs?IM_COL32(248,113,113,255):IM_COL32(228,228,231,255),lines[i]);
    }
}
}

void detail::PreparePanelInput(){
    if(!state.context && state.panels.Open())PrepareInput(ImGui::GetIO());
}

bool detail::DrawControls(SDL_Window* window){
    if(!window || !state.configured || state.failed || state.context)return false;
    auto& io=ImGui::GetIO();
    if(!io.Fonts->Fonts.contains(state.buttonFont) || !io.Fonts->Fonts.contains(state.largeFont))return false;
    Geometry(window);
    if(io.DisplaySize.x!=state.width/state.density || io.DisplaySize.y!=state.height/state.density)return false;
    const auto previous=ImGui::GetStyle();
    DrawLayer(io);
    ImGui::GetStyle()=previous;
    return true;
}
bool Configure(const char* path, GameControls game){
    if(state.configured||state.failed)Shutdown();
    if(!path||!*path)return true;
    try{
        std::ifstream input(std::filesystem::u8path(path));
        if(!input)throw std::runtime_error("Cannot open touch configuration");
        const auto config=Json::parse(input);
        if(config.at("schema")!="eagler-touhou/native-touch/1")throw std::runtime_error("Unsupported touch configuration");
        const auto profiles=config.at("profiles");
        for(const char* direction:{"portrait","landscape"})for(const char* name:names){
            if(!profiles.at(direction).at("controls").at(name).is_object())
                throw std::runtime_error("Missing touch placement");
        }
        const auto action=config.value("functionKey",Json::object());
        const auto key=action.value("keyCode",0);
        const auto label=action.value("label",std::string{});
        if(key<0||key>255||(key&&label.empty())||label.size()>32)
            throw std::runtime_error("Invalid touch function key");
        Cancel();
        state.profiles=profiles;
        state.fontPrefix=config.at("fontPrefix").get<std::string>();
        state.functionKey=static_cast<std::uint8_t>(key);
        state.functionLabel=label;
        state.functionHeld=action.value("hold",false);
        state.panels.music=int(Number(config,"bgmVolume",100,0,100));state.panels.effects=int(Number(config,"sfxVolume",100,0,100));
        state.locale=int(Number(config,"locale",0,0,2));state.density=Number(config,"density",1,1,8);
        const auto& options=config.at("options");const auto movement=options.value("touchMovementMode",std::string("touch-unlimited"));
        state.controls.enabled=config.value("enabled",true);state.magnifier=config.value("magnifierEnabled",false);
        state.game=game;state.autoFire=config.value("fireEnabled",true);
        state.controls.fire=state.game.fire==FireMode::Toggle&&state.autoFire;
        state.controls.mode=movement=="joystick-free"?3:movement=="joystick"?2:movement=="touch-unlimited"?1:0;
        state.focusMode=options.value("touchFocusMode",std::string("hold-button"));
        state.controls.twoFinger=state.controls.mode<2&&state.focusMode=="two-finger";
        state.controls.sensitivity=Number(options,"touchSensitivity",150,100,300)/100;
        state.controls.doubleTap=options.value("doubleTapBombEnabled",false);
        state.opacity=Number(options,"touchControlOpacity",100,20,100)/100;
        state.restart=options.value("restartButtonEnabled",false);state.thprac=options.value("thpracTouchControlsEnabled",false);
        state.panels.locale=state.locale;
        state.panels.changed=[](int music,int effects){
            if(state.preferences)state.preferences(music,effects,state.autoFire);
        };
        state.panels.changed(state.panels.music,state.panels.effects);
        state.configured=true;state.layoutDirty=true;
        return true;
    }catch(const std::exception& error){Shutdown();SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Touch configuration: %s",error.what());return false;}
}
bool GetVolumes(int& music,int& effects){
    if(!state.configured)return false;
    music=state.panels.music;
    effects=state.panels.effects;
    return true;
}
void SetVolumes(int music,int effects,bool notify){
    if(!state.configured||(state.panels.music==music&&state.panels.effects==effects))return;
    state.panels.Cancel();
    state.panels.music=music;
    state.panels.effects=effects;
    if(notify&&state.preferences)state.preferences(music,effects,state.autoFire);
}
void SetReplayMode(bool replay){Cancel();state.replay=replay;state.panels.replay=replay;state.layoutDirty=true;}
bool SetGameState(bool replay,bool practice,bool practiceOpen){
    return SetGameState(replay,practice,practiceOpen,false);
}
bool SetGameState(bool replay,bool practice,bool practiceOpen,bool resultMenu){
    const bool changed=state.gameReplay!=replay||state.practiceOpen!=practiceOpen||state.resultMenu!=resultMenu;
    state.layoutDirty|=changed||state.practice!=practice;
    if(changed){
        if(state.panels.Open()){
            state.controls.focus=false;state.controls.joystickX=state.controls.joystickY=0;state.pinch={};CancelPulses();
        }else Cancel();
    }
    state.gameReplay=replay;state.panels.replay=state.replay;state.practice=practice;state.practiceOpen=practiceOpen;state.resultMenu=resultMenu;
    return changed;
}
void SetCallbacks(void (*preferences)(int,int,bool),void (*preview)(int,int),void (*rotate)()){
    state.layoutDirty|=(state.rotate!=nullptr)!=(rotate!=nullptr);
    state.preferences=preferences;state.panels.preview=preview;state.rotate=rotate;
}
bool CapturesInput(){return state.panels.Open();}
bool PanelOpenedSince(std::uint64_t& cursor){
    if(cursor==panelOpenings)return false;
    cursor=panelOpenings;
    return true;
}
int CancelFinger(const SDL_TouchFingerEvent& finger){
    if(!state.configured||finger.touchID==SDL_MOUSE_TOUCHID||
       (finger.windowID&&state.inputWindow&&finger.windowID!=state.inputWindow))return 0;
    const auto found=state.contacts.find({false,finger.touchID,finger.fingerID});
    if(found==state.contacts.end())return 0;
    const auto contact=found->second;
    if(contact.control==Panel)state.panels.CancelFinger(contact.id);
    ReleaseContact(found);
    return contact.control==Count?contact.id:0;
}
bool ProcessEvent(const SDL_Event& event,Pointer pointer){
    if(!state.configured)return false;
    const auto eventWindow=input::InputWindowID(event);
    if(eventWindow && state.inputWindow && eventWindow!=state.inputWindow)return false;
    if(event.type==SDL_EVENT_KEY_DOWN||event.type==SDL_EVENT_KEY_UP){
        const auto key=event.key.scancode;
        if(key>=0&&key<SDL_SCANCODE_COUNT&&state.suppressedKeys[key]){
            if(event.type==SDL_EVENT_KEY_UP)state.suppressedKeys[key]=state.uiKeys[key]=false;
            return true;
        }
        if(state.panels.Open()){
            if(event.type==SDL_EVENT_KEY_DOWN){
                if(key>=0&&key<SDL_SCANCODE_COUNT)state.suppressedKeys[key]=state.uiKeys[key]=state.uiPressed[key]=true;
                if(event.key.key==SDLK_ESCAPE||event.key.key==SDLK_AC_BACK){state.panels.Close();state.uiKeys.fill(false);state.uiPressed.fill(false);}
            }
            return true;
        }
    }
    if(state.replay&&!state.panels.Open()&&event.type==SDL_EVENT_KEY_DOWN&&(event.key.key==SDLK_ESCAPE||event.key.key==SDLK_AC_BACK)){
        SDL_Event quit{};quit.type=SDL_EVENT_QUIT;SDL_PushEvent(&quit);return true;
    }
    if((event.type==SDL_EVENT_MOUSE_MOTION&&(event.motion.which==SDL_TOUCH_MOUSEID||event.motion.which==SDL_PEN_MOUSEID))||
       ((event.type==SDL_EVENT_MOUSE_BUTTON_DOWN||event.type==SDL_EVENT_MOUSE_BUTTON_UP)&&(event.button.which==SDL_TOUCH_MOUSEID||event.button.which==SDL_PEN_MOUSEID)))return true;
    if(eagler::input::CancelsPointerInput(event)){
        if(event.type!=SDL_EVENT_FINGER_CANCELED)state.suppressedKeys.fill(false);
        Cancel();return false;
    }
    if(event.type==SDL_EVENT_MOUSE_WHEEL&&state.panels.Open()){
        return true;
    }
    const bool motion=event.type==SDL_EVENT_MOUSE_MOTION;
    const bool mouse=motion||event.type==SDL_EVENT_MOUSE_BUTTON_DOWN||event.type==SDL_EVENT_MOUSE_BUTTON_UP;
    if(!mouse&&event.type!=SDL_EVENT_FINGER_DOWN&&event.type!=SDL_EVENT_FINGER_MOTION&&event.type!=SDL_EVENT_FINGER_UP)return false;
    if(mouse&&!motion&&event.button.button!=SDL_BUTTON_LEFT)return state.panels.Open();
    if(!mouse&&event.tfinger.touchID==SDL_MOUSE_TOUCHID)return true;
    auto* window=!mouse&&!eventWindow?SDL_GL_GetCurrentWindow():SDL_GetWindowFromEvent(&event);
    if(window&&state.inputWindow&&SDL_GetWindowID(window)!=state.inputWindow)return false;
    if(!window)return false;
    Geometry(window);
    int windowW=1,windowH=1;if(mouse)SDL_GetWindowSize(window,&windowW,&windowH);
    const float nx=mouse?(motion?event.motion.x:event.button.x)/std::max(1,windowW):event.tfinger.x;
    const float ny=mouse?(motion?event.motion.y:event.button.y)/std::max(1,windowH):event.tfinger.y;
    const ContactKey key{mouse,mouse?(motion?event.motion.which:event.button.which):event.tfinger.touchID,mouse?0:event.tfinger.fingerID};
    const float x=nx*state.width/state.density,y=ny*state.height/state.density;
    const int type=event.type==SDL_EVENT_FINGER_DOWN||event.type==SDL_EVENT_MOUSE_BUTTON_DOWN?0:event.type==SDL_EVENT_FINGER_UP||event.type==SDL_EVENT_MOUSE_BUTTON_UP?2:1;
    auto found=state.contacts.find(key);
    if(type==0){
        if(found!=state.contacts.end())return true;
        if(state.panels.Open()){
            const int id=state.nextId++;state.contacts.emplace(key,Contact{id,Panel,x,y});state.panels.Pointer(type,id,x,y);return true;
        }
        Control owner=Count;float priority=-1;
        for(int i=0;i<Count;++i)if(state.boxes[i].Contains(x,y,i==Bomb||i==Joystick?std::min(state.boxes[i].w,state.boxes[i].h)/2:12*state.boxes[i].scale)&&state.boxes[i].priority>=priority){owner=Control(i);priority=state.boxes[i].priority;}
        if(mouse&&owner==Count)return false;
        if(owner==Joystick)for(const auto& item:state.contacts)if(item.second.control==Joystick)owner=Ignored;
        found=state.contacts.emplace(key,Contact{state.nextId++,owner,x,y}).first;
        if(owner!=Count)Activate(owner);else BeginPinch();
    }
    if(found==state.contacts.end())return !mouse;
    auto& contact=found->second;contact.x=x;contact.y=y;
    if(contact.control==Joystick&&type!=2)Stick(contact);
    if(contact.control==Panel&&state.panels.Open())state.panels.Pointer(type,contact.id,x,y);
    if(contact.control==Count&&!state.panels.Open()){
        if(type==1)ZoomMove();
        const auto viewport=presentation::SdlGameViewport(window);
        if(state.controls.enabled&&!state.replay&&pointer)pointer(type,contact.id,viewport.TouchX(nx),viewport.TouchY(ny));
    }
    if(type==2)ReleaseContact(found);
    return true;
}
bool Configured(){return state.configured;}
int Locale(){return state.configured?state.locale:-1;}
bool Healthy(){return !state.failed;}
Controls Sample(){
    state.controls.bomb+=state.pendingBomb;
    state.controls.escape+=state.pendingEscape;
    state.pendingBomb=state.pendingEscape=0;
    auto controls=state.controls;
    controls.fire|=state.firePressed;
    state.firePressed=false;
    if(state.resultMenu)controls.fire=controls.focus=false;
    if(state.replay||CapturesInput()){controls.enabled=false;controls.fire=controls.focus=false;controls.joystickX=controls.joystickY=0;}
    return controls;
}
bool KeyDown(int key){
    if(key<=0||key>=256||state.replay||CapturesInput())return false;
    if(state.pulses[key]>SDL_GetTicks())return true;
    return state.functionHeld&&key==state.functionKey&&std::any_of(state.contacts.begin(),state.contacts.end(),
        [](const auto& entry){return entry.second.control==Function;});
}
bool KeyAllowed(SDL_Scancode key){return key<0||key>=SDL_SCANCODE_COUNT||!state.suppressedKeys[key];}
bool PracticePanelsVisible(){return PracticePanelsEnabled()&&state.menu;}
bool PracticePanelsEnabled(){return state.controls.enabled&&state.thprac&&state.practice&&!state.gameReplay&&!state.replay;}
bool DisplayTimingVisible(){return state.configured&&!state.failed&&state.panels.timingVisible;}
void SetDisplayTiming(bool active,bool supported,bool ready,double intervalMs,double peakMs,unsigned longIntervals,const char* profile){
    state.panels.timingAvailable=active;state.displayTiming={supported,ready,intervalMs,peakMs,longIntervals,profile};
}
void Cancel(){state.contacts.clear();state.pinch={};state.controls.focus=false;state.controls.joystickX=state.controls.joystickY=0;CancelPulses();state.uiKeys.fill(false);state.uiPressed.fill(false);state.firePressed=false;if(state.game.fire==FireMode::Held)state.controls.fire=false;state.panels.Cancel();}
void Render(SDL_Window* window){
    if(!state.configured||state.failed||!window||window!=SDL_GL_GetCurrentWindow())return;
    Geometry(window);
    if(state.context&&!state.binding.Current()){
        Cancel();
        state.binding.Destroy(state.context);
        state.panels.labelFont=state.buttonFont=state.largeFont=nullptr;
        state.lastFrame=0;
    }
    if(!state.context&&!Initialize(window))return;
    overlay::detail::ContextScope scope(state.context);
    auto& io=ImGui::GetIO();io.DisplaySize={state.width/state.density,state.height/state.density};io.DisplayFramebufferScale={state.density,state.density};
    PrepareInput(io);
    const auto now=SDL_GetTicksNS();io.DeltaTime=state.lastFrame?std::clamp(float(now-state.lastFrame)/1e9f,.000001f,.1f):1.f/60;state.lastFrame=now;
    ImGui_ImplOpenGL3_NewFrame();ImGui::NewFrame();
    DrawLayer(io);
    ImGui::Render();ImGui_ImplOpenGL3_RenderDrawData(ImGui::GetDrawData());
}
void Shutdown(){
    state.binding.Destroy(state.context);
    Cancel();
    state=State{};
    presentation::nativeViewport={};
}
}
