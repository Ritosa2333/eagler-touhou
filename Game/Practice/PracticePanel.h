#pragma once
#include "../../third_party/imgui/imgui.h"
#include "../../portable/Localization.hpp"
#include <algorithm>
#include <vector>

namespace th5w::practice::panel {
constexpr ImU32 ink=IM_COL32(136,0,136,255), shadow=IM_COL32(68,0,68,255);
constexpr ImU32 active=IM_COL32_WHITE, normal=IM_COL32(255,170,238,255);
constexpr ImU32 accent=IM_COL32(255,255,119,255), line=IM_COL32(221,85,187,255);
constexpr ImU32 gold=IM_COL32(255,255,0,255), cyan=IM_COL32(0,255,255,255);
constexpr ImU32 black=IM_COL32_BLACK, dim=IM_COL32(153,153,170,255);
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
 Surface surface;
 Panel(Surface type,int x,int y,int w,int h,bool ready=true)
   :origin(float(x),float(y)),width(w),height(h),enabled(ready&&!blocked),surface(type){
  regions.push_back({x,y,w,h});
  if(type==Surface::Overlay){
   overlay=regions.back();
   enabled=ready;
   Rect(0,0,w,h,IM_COL32(0,0,0,128));
  }else if(type==Surface::Selection){
   Box(8,8,w,h,shadow);
   Box(0,0,w,h,ink);
  }else{
   Rect(0,0,w,h,IM_COL32(0,0,0,241));
   Rect(0,0,w,2,gold);
   Rect(0,h-2,w,2,gold);
  }
 }
 ImVec2 At(int x,int y)const{return {origin.x+x,origin.y+y};}
 void Rect(int x,int y,int w,int h,ImU32 color)const{
  auto start=At(x,y),end=At(x+w,y+h);
#ifdef __EMSCRIPTEN__
  start.y=ScreenRow(start.y);
  end.y=std::max(ScreenRow(end.y),start.y+1.2f);
#endif
  draw->AddRectFilled(start,end,color);
 }
#ifdef __EMSCRIPTEN__
 static float ScreenRow(float y){return int(y*5/6+0.5f)*1.2f;}
#endif
 // Snap the whole icon once. Scaling nested rectangles separately can erase a border.
 void PixelRect(int x,int y,int w,int h,ImU32 color,int inset=0)const{
  auto p=At(x,y);
#ifdef __EMSCRIPTEN__
  p.y=ScreenRow(p.y);
  constexpr float row=1.2f;
#else
  constexpr float row=1.f;
#endif
  draw->AddRectFilled({p.x+inset,p.y+row*inset},{p.x+w-inset,p.y+row*(h-inset)},color);
 }
 void Box(int x,int y,int w,int h,ImU32 color)const{
  constexpr int inset[]={6,4,3,2,1,1};
  Rect(x,y+6,w,h-12,color);
  for(int i=0;i<6;++i){
   const int d=inset[i];
   Rect(x+d,y+i,w-2*d,1,color);
   Rect(x+d,y+h-1-i,w-2*d,1,color);
  }
 }
 void Text(int x,int y,const char* text,ImU32 color,bool right=false)const{
  if(right)x-=int(ImGui::CalcTextSize(text).x);
  draw->AddText(At(x,y),color,text);
 }
 bool Hover(int x,int y,int w,int h)const{
  const auto p=ImGui::GetIO().MousePos;
  return enabled&&Bounds{x,y,w,h}.contains(p.x-origin.x,p.y-origin.y);
 }
 bool Click(int x,int y,int w,int h)const{return Hover(x,y,w,h)&&ImGui::IsMouseClicked(0);}
 void Mark(int x,int y)const{
  const auto color=surface==Surface::Selection?accent:cyan;
  for(int i=0;i<5;++i){
   Rect(x+i,y+3+i,2,2,color);
   Rect(x+i,y+12-i,2,2,color);
  }
 }
 void Heading(const char* title)const{
  const bool select=surface==Surface::Selection;
  Text(16,11,title,select?active:gold);
  Rect(12,35,width-24,1,select?line:dim);
 }
 void Lamp(int x,int y,bool on)const{
  PixelRect(x,y,9,9,on?cyan:dim);
  PixelRect(x,y,9,9,black,1);
  if(on)PixelRect(x,y,9,9,cyan,2);
 }
 void Gauge(int x,int y,int value,int lo,int hi,bool selected)const{
  const int level=(value-lo)*10/(hi-lo);
  for(int i=0;i<10;++i){
   const int h=4+i;
   Rect(x+i*8,y+14-h,6,h,i<level?(selected?accent:normal):shadow);
  }
  if(selected)Rect(x,y+16,78,1,active);
 }
 bool Row(int y,const char* name,bool selected,int pitch=24)const{
  if(selected)Mark(10,y);
  Text(24,y,name,selected?cyan:active);
  return Click(6,y-3,width-12,pitch);
 }
 int MouseX()const{return int(ImGui::GetIO().MousePos.x-origin.x);}
};
inline bool PointerMoved(){
 auto d=ImGui::GetIO().MouseDelta;
 return d.x!=0||d.y!=0||ImGui::IsMouseClicked(0);
}
}
