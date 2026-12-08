// ECL517 -> 00471a70(type1) -> 00471b40 -> tick00471650, priority20.
// Include after the cosmetic ::random32() and GameTime definitions.
#pragma once
#include <vector>
#include "GameTime.hpp"

namespace native_screen_shake {
struct Owner {
 int duration=0,startAmplitude=0,endAmplitude=0;
 GameClock clock;
};
struct Offset {
 float x=0,y=0,projectionX=0,projectionY=0;
};
static std::vector<Owner> owners;
static Offset offset;
static Offset cachedOffset;
static int cachedFrame=0;
static bool cached=false;

// Native 00446290 (draw priority82) clears these globals after rendering.
// Expiration and the individual owner destructor do not clear them.
static void finishDraw(){offset=Offset{};}
static void clear(){owners.clear();finishDraw();cachedOffset=Offset{};cached=false;}
// The web can redraw a logic frame more than once (high-refresh RAF or a
// command-buffer query). Native draw82 ran once for that frame. Preserve its
// submitted offset while clearing the pending globals exactly once.
static const Offset& capture(int frame){
 if(!cached||cachedFrame!=frame){cachedOffset=offset;cachedFrame=frame;cached=true;finishDraw();}
 return cachedOffset;
}
static void start(int duration,int startAmplitude,int endAmplitude){
 Owner owner;owner.duration=duration;owner.startAmplitude=startAmplitude;
 owner.endAmplitude=endAmplitude;owner.clock.set();owners.push_back(owner);
}
static void tick(float renderScale=1.f,bool stageDestroyed=false){
 // 004013e0 inserts before equal priority: newest callback runs first, so
 // an older surviving owner overwrites its offsets later in the same tick.
 for(size_t i=owners.size();i-->0;){
  auto&owner=owners[i];
  if(stageDestroyed){owners.erase(owners.begin()+i);continue;}
  owner.clock.step();
  if(owner.clock.current>=owner.duration){owners.erase(owners.begin()+i);continue;}
  float amplitude=float(owner.endAmplitude-owner.startAmplitude)*owner.clock.value;
  amplitude/=float(owner.duration);amplitude+=float(owner.startAmplitude);
  const unsigned rx=::random32()%3;
  offset.x=rx==0?0.f:rx==1?amplitude:-amplitude;
  // 00471713..00471734: negative logical X still writes positive scaled X.
  // Preserve the executable's asymmetry instead of silently correcting it.
  offset.projectionX=rx==0?0.f:renderScale*amplitude;
  const unsigned ry=::random32()%3;
  offset.y=ry==0?0.f:ry==1?amplitude:-amplitude;
  offset.projectionY=ry==0?0.f:ry==1?renderScale*amplitude:-(renderScale*amplitude);
 }
}
}
