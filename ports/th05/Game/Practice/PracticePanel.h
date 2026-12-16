#pragma once
#include "../../third_party/imgui/imgui.h"
#include "../../portable/Localization.hpp"
#include <algorithm>
#include <vector>

namespace th5w::practice::panel {
// TH05 character-select frame, title cursor and status colors.
constexpr ImU32 ink=IM_COL32(9,0,17,247), shadow=IM_COL32(59,17,66,255);
constexpr ImU32 active=IM_COL32(255,255,238,255), normal=IM_COL32(255,204,250,255);
constexpr ImU32 accent=IM_COL32(255,255,153,255), line=IM_COL32(238,68,221,255);
constexpr ImU32 gold=accent, cyan=IM_COL32(102,255,255,255);
constexpr ImU32 black=IM_COL32_BLACK, dim=IM_COL32(187,153,204,255);
enum class Surface { Selection, Score, Overlay };

struct Bounds {
 int x,y,w,h;
 bool contains(float px,float py)const{return px>=x&&px<x+w&&py>=y&&py<y+h;}
};
inline std::vector<Bounds> regions;
inline Bounds overlay{};
inline bool blocked=false;
inline bool Hit(float x,float y){
 for(auto b:regions)if(b.contains(x,y))return true;
 return false;
}
inline void Begin(){
 regions.clear();
 const auto mouse=ImGui::GetIO().MousePos;
 blocked=overlay.contains(mouse.x,mouse.y);
 overlay={};
}
inline bool Confirm(){return ImGui::IsKeyPressed('Z',false)||ImGui::IsKeyPressed(VK_RETURN,false);}
inline bool Cancel(){return ImGui::IsKeyPressed('X',false)||ImGui::IsKeyPressed(VK_ESCAPE,false);}
inline int Direction(){return int(ImGui::IsKeyPressed(VK_RIGHT))-int(ImGui::IsKeyPressed(VK_LEFT));}
inline int Navigate(int index,int count){
 const int step=int(ImGui::IsKeyPressed(VK_DOWN))-int(ImGui::IsKeyPressed(VK_UP));
 return (index+step+count)%count;
}

// Only the pixel and glyph batches use the host draw list. Menus own their
// geometry and input, including the non-modal in-game overlay.
struct Panel {
 ImDrawList* draw=ImGui::GetForegroundDrawList();
 ImVec2 origin;
 int width,height;
 bool enabled;
 Panel(Surface type,int x,int y,int w,int h,bool ready=true)
   :origin(float(x),float(y)),width(w),height(h),enabled(ready&&!blocked){
  regions.push_back({x,y,w,h});
  if(type==Surface::Overlay){
   overlay=regions.back();
   enabled=ready;
   Rect(0,0,w,h,IM_COL32(0,0,0,160));
  }else{
   Rect(3,4,w,h,IM_COL32(0,0,0,185));
   Rect(0,0,w,h,ink);
   Frame();
  }
 }
 ImVec2 At(int x,int y)const{return {origin.x+x,origin.y+y};}
 void Rect(int x,int y,int w,int h,ImU32 color)const{
  auto start=At(x,y),end=At(x+w,y+h);
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
  start.y=ScreenRow(start.y);
  end.y=std::max(ScreenRow(end.y),start.y+1.2f);
#endif
  draw->AddRectFilled(start,end,color);
 }
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
 static float ScreenRow(float y){return int(y*5/6+0.5f)*1.2f;}
#endif
 // Snap the whole icon once. Scaling nested rectangles separately can erase a border.
 void PixelRect(int x,int y,int w,int h,ImU32 color,int inset=0)const{
  auto p=At(x,y);
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
  p.y=ScreenRow(p.y);
  constexpr float row=1.2f;
#else
  constexpr float row=1.f;
#endif
  draw->AddRectFilled({p.x+inset,p.y+row*inset},{p.x+w-inset,p.y+row*(h-inset)},color);
 }
 void Frame()const{
  // Stepped, interlocking corners follow the border behind the portraits.
  for(int side=0;side<2;++side){
   Rect(12,side?height-3:2,width-24,1,line);
   Rect(side?width-3:2,12,1,height-24,line);
   for(int edge=0;edge<2;++edge){
    auto stroke=[&](int x,int y,int w,int h,ImU32 c){
     Rect(side?width-x-w:x,edge?height-y-h:y,w,h,c);
    };
    stroke(2,9,20,2,line);
    stroke(9,2,2,20,line);
    stroke(5,5,10,1,normal);
    stroke(5,5,1,10,normal);
    stroke(5,14,5,1,normal);
    stroke(14,5,1,5,normal);
    stroke(0,0,3,3,line);
    stroke(23,9,2,2,normal);
    stroke(9,23,2,2,normal);
   }
  }
 }
 void Rule(int y)const{
  Rect(18,y,width-36,1,IM_COL32(153,51,153,255));
  const int mid=width/2;
  Rect(mid-7,y-1,15,3,ink);
  for(int d=-3;d<=3;++d){
   const int r=3-std::abs(d);
   Rect(mid-r,y+d,2*r+1,1,r==3?normal:line);
  }
  Rect(mid-8,y-1,2,2,line);
  Rect(mid+7,y-1,2,2,line);
 }
 void Focus(int y,int w=0)const{
  if(!w)w=width;
  Rect(12,y-1,w-24,18,IM_COL32(85,0,68,235));
  for(int side=0;side<2;++side){
   const int x=side?w-13:12;
   Rect(x,y,1,16,line);
   Rect(side?x-11:x,y-1,12,1,line);
   Rect(side?x-11:x,y+16,12,1,line);
   Rect(side?x-2:x+1,y+6,2,4,accent);
  }
 }
 void Text(int x,int y,const char* text,ImU32 color,bool right=false)const{
  if(right)x-=int(ImGui::CalcTextSize(text).x);
  draw->AddText(At(x+1,y+1),black,text);
  draw->AddText(At(x,y),color,text);
 }
 bool Hover(int x,int y,int w,int h)const{
  const auto p=ImGui::GetIO().MousePos;
  return enabled&&Bounds{x,y,w,h}.contains(p.x-origin.x,p.y-origin.y);
 }
 bool Click(int x,int y,int w,int h)const{return Hover(x,y,w,h)&&ImGui::IsMouseClicked(0);}
 void Heading(const char* title)const{
  Text(22,13,title,accent);
  Rule(36);
 }
 void Lamp(int x,int y,bool on)const{
  PixelRect(x,y,9,9,on?cyan:dim);
  PixelRect(x,y,9,9,black,1);
  if(on)PixelRect(x,y,9,9,cyan,2);
 }
 void Gauge(int x,int y,int value,int lo,int hi,bool selected)const{
  const int level=hi==lo?78:(value-lo)*78LL/(hi-lo);
  Rect(x,y+6,78,5,shadow);
  if(level){
   Rect(x,y+6,level,5,selected?accent:line);
   Rect(x,y+6,level,1,selected?active:normal);
  }
  for(int i=1;i<8;++i)Rect(x+i*10-1,y+6,1,5,ink);
  if(selected)Rect(x+std::min(76,level),y+3,2,11,active);
 }
 bool Row(int y,const char* name,bool selected,int pitch=24)const{
  if(selected)Focus(y);
  Text(24,y,name,selected?accent:normal);
  return Click(6,y-3,width-12,pitch);
 }
 int MouseX()const{return int(ImGui::GetIO().MousePos.x-origin.x);}
};
inline bool PointerMoved(){
 auto d=ImGui::GetIO().MouseDelta;
 return d.x!=0||d.y!=0||ImGui::IsMouseClicked(0);
}
}
