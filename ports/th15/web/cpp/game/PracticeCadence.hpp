#pragma once
#include <algorithm>
#include <cmath>
namespace th15 {
// Title-owned catch-up policy: intentionally not shared.
struct PracticeCadence {
 double debt=0,period=1./60.;
 void reset(){debt=0;}
 unsigned advance(double seconds){
  // Slow replay rates need to accumulate a full period, even below 10 FPS.
  debt=std::min(std::max(.1,2*period),debt+std::clamp(seconds,0.,.1));
  const unsigned limit=std::abs(period-1./60.)<1e-12?4u:1024u;
  const auto ticks=std::min(limit,unsigned(std::floor((debt+1e-9)/period)));
  debt=std::max(0.,debt-ticks*period);
  return ticks;
 }
};
}
