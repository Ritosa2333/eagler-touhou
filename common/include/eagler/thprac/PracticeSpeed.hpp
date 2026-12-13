#pragma once
#include <algorithm>
#include <cmath>
namespace eagler::thprac {
// Purple logical simulation period; not presentation refresh.
struct PracticeSpeed {
 int fps_status=1,fps=60,fps_replay_slow=15,fps_replay_fast=60,fps_debug_acc=0;
 double interval(bool replay,bool fast,bool slow,bool debug)const noexcept{
  const int rate=fps_debug_acc&&debug?(replay?9999:fps_replay_fast>1200?9999:fps_replay_fast):replay?(fast?(fps_replay_fast>1200?9999:fps_replay_fast):slow?fps_replay_slow:fps):fps;
  return 1./std::max(1,rate);
 }
};

// Accumulate wall time for practice steps. The room scheduler owns pending
// inputs and rollback separately, and the renderer owns the display clock.
struct PracticeCadence {
 double debt=0,period=1./60.;
 void reset() noexcept { debt=0; }
 unsigned advance(double seconds) noexcept {
  // At rates below 10 Hz a fixed 100 ms debt cap would prevent every tick.
  debt=std::min(std::max(.1,2*period),debt+std::clamp(seconds,0.,.1));
  const unsigned limit=std::abs(period-1./60.)<1e-12?4u:1024u;
  const auto ticks=std::min(limit,unsigned(std::floor((debt+1e-9)/period)));
  debt=std::max(0.,debt-ticks*period);
  return ticks;
 }
};
}
