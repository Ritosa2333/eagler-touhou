#include "FrameClock.hpp"
#include <cassert>
#include <cstdio>
using th12host::FrameClock;
double credited=0;
double pace(double elapsed){credited+=elapsed;return elapsed*.98;}
int main(){
    FrameClock c;unsigned ticks=0;c.advance(0);
    for(unsigned i=1;i<=144;++i)ticks+=c.advance(i/144.);
    assert(ticks==60);
    c.reset();assert(c.advance(10)==0);assert(c.advance(10+1./60)==1);
    c.reset();c.advance(0);
    assert(c.advance(2)==1);
    assert(c.advance(2)==0);
    assert(c.advance(2+1./240)==0);
    assert(c.advance(2+1./60)==1);
    // Late callbacks retire old deadlines. Keep only the sub-frame phase.
    c.reset();c.advance(0);
    assert(c.advance(3.5/60)==1);
    assert(c.alpha()>.49f&&c.alpha()<.51f);
    assert(c.advance(4./60)==1);
    for(unsigned hz:{15u,20u,30u,60u,75u,90u,120u,144u,165u,240u}){
        c.reset();c.advance(0);ticks=0;
        for(unsigned i=1;i<=hz*10;++i){
            const auto n=c.advance(i/double(hz));
            assert(n<=1);ticks+=n;
        }
        assert(ticks==std::min(hz,60u)*10);
    }
    c.reset();c.advance(0);
    assert(c.advance(1./60,1./120)==2); // explicit practice speed
    c.reset();credited=0;c.advance(0);ticks=0;
    for(unsigned i=1;i<=600;++i)ticks+=c.advance(i/60.,1./60.,pace);
    assert(ticks==588);assert(credited>9.999&&credited<10.001);
    c.reset();assert(c.present(0,true));assert(!c.present(1./144,true));
    assert(c.present(2./144,false));
    c.reset();c.advance(0);c.present(0,true);ticks=0;unsigned presented=0;
    for(unsigned i=1;i<=144;++i){
      ticks+=c.advance(i/144.,1./120.);
      presented+=c.present(i/144.,true);
    }
    assert(ticks==120&&presented==60); // accelerated logic obeys the display limit
#ifdef TH12_MULTIPLAYER
#ifdef __EMSCRIPTEN__
    // Fused arithmetic can put an exact rollback deadline just below
    // the borrowing threshold. A genuinely early tick still has to wait.
    c.reset();c.advance(0);
    assert(c.advance(FrameClock::interval,FrameClock::interval,
                     [](double elapsed){return elapsed*.7-1.e-14;},true)==1);
    assert(c.advance(FrameClock::interval,FrameClock::interval,nullptr,true)==0);
    c.reset();c.advance(0);
    assert(c.advance(FrameClock::interval,FrameClock::interval,
                     [](double elapsed){return elapsed*.7-1.e-8;},true)==0);
    // Browser timestamps can be quantized to milliseconds or tenths of a
    // millisecond. Room preparation and exact play both use the ordinary gate.
    for(double units:{1000.,10000.}){
      c.reset();c.advance(0);c.present(0,true);
      for(unsigned i=1;i<=600;++i){
        const double now=std::round(i*units/60.)/units;
        assert(c.present(now,true));
        assert(c.advance(now)==1);
        assert(!c.present(now,true));
        assert(c.advance(now)==0);
      }
      // A rollback player samples only on presented callbacks. Preserve
      // peer pacing even when the callbacks straddle a frame deadline.
      for(unsigned hz:{60u,120u,144u,240u}){
        c.reset();c.advance(0);c.present(0,true);
        credited=0;ticks=presented=0;
        for(unsigned i=1;i<=hz*60;++i){
          const double now=std::round(i*units/hz)/units;
          if(!c.present(now,true))continue;
          ++presented;
          ticks+=c.advance(now,FrameClock::interval,pace,true);
        }
        assert(presented==3600);
        assert(std::abs(credited-60.)<.001);
        assert(ticks>=3527&&ticks<=3529);
      }
    }
#endif
    c.reset();c.advance(0);
    for(unsigned i=1;i<=120;++i){
      const auto now=i/60.+(i%2?-.0004:0.);
      assert(c.advance(now,FrameClock::interval,nullptr,true)==1);
    }
    assert(c.advance(122/60.,FrameClock::interval,nullptr,true)==1);
    assert(c.advance(122/60.,FrameClock::interval,nullptr,true)==0);
    c.reset();c.advance(0);ticks=0;
    for(unsigned i=1;i<=120;++i)ticks+=c.advance(i/120.,FrameClock::interval,nullptr,true);
    assert(ticks==60);
    c.reset();c.advance(0);ticks=0;
    for(unsigned i=1;i<=600;++i)ticks+=c.advance(i/60.,FrameClock::interval,pace,true);
    assert(ticks>=587&&ticks<=589);
    c.reset();c.present(0,true);c.advance(0);ticks=0;unsigned highRefreshPresents=0;
    for(unsigned i=1;i<=480;++i){
      const auto now=i/240.+(i%8==4?-.0004:0.);
      if(!c.present(now,true))continue;
      assert(c.advance(now,FrameClock::interval,nullptr,true)==1);
      ++highRefreshPresents;
    }
    assert(highRefreshPresents==120);
    // Ordinary viewing uses the simulation tick to decide when to draw. A
    // browser callback just before a tick boundary must not cause a repeat
    // followed by a two-tick jump, or accumulate time across callbacks.
    for(unsigned rate:{30u,60u,120u,144u}){
      c.reset();c.advance(0);ticks=presented=0;
      for(unsigned i=1;i<=rate*10;++i){
        const double now=double(i)/rate-(i%2?.0006:0.);
        const unsigned batch=c.advance(now,FrameClock::interval,nullptr,false,.002);
        ticks+=batch;presented+=batch!=0;
        assert(batch<=1);
      }
      assert(ticks==presented&&presented==std::min(rate,60u)*10);
    }
#else
    c.reset();c.advance(0);
    for(unsigned i=1;i<=7200;++i){
      const double now=i/60.38;
      assert(c.advance(now,FrameClock::interval,nullptr,true)==1);
      assert(c.present_after_tick(now,1));
    }
    const double last=7200/60.38;
    assert(c.advance(last+1./120)==0);
    assert(c.advance(last+1./60)==1);
    c.reset();c.advance(0);
    assert(c.advance(1./60,1./120,nullptr,true)==2);
    credited=0;c.advance(2./60,FrameClock::interval,pace,true);
    assert(credited>0);
    for(unsigned hz:{60u,90u,120u,144u}){
      c.reset();assert(c.advance(0)==0);assert(!c.present_after_tick(0,0));
      unsigned fresh=0;
      for(unsigned i=1;i<=hz;++i){
        const double now=i/double(hz);
        fresh+=c.present_after_tick(now,c.advance(now));
      }
      assert(fresh==60);
      assert(!c.present(1.005,true)); // returning to a menu respects the last draw
      assert(c.present(1.+1./60,true));
    }
    c.reset();c.advance(0);assert(c.present(1./120,true));
    assert(c.present_after_tick(1./60,c.advance(1./60))); // old deadline would skip this tick
    assert(!c.present_after_tick(1./40,c.advance(1./40)));
    assert(c.present_after_tick(.1,c.advance(.1))); // a long frame draws once
    c.reset();assert(c.advance(0)==0);assert(c.present(0,true));
    for(unsigned i=1;i<=180;++i){
      const double deadline=i*FrameClock::interval;
      const double early=deadline-.002,callback=deadline+(i%2?-.0008:.0003);
      assert(c.advance(early)==0);assert(!c.present(early,true));
      assert(c.advance(callback)==1);assert(c.present(callback,true));
    }
#endif
    th12host::PresentationCounter pictures;pictures.frame(0,1,0,true);
    for(unsigned i=1;i<=120;++i)pictures.frame(i*1000./120,1,i/2.,true);
    assert(pictures.value()>119&&pictures.value()<121);
    for(unsigned i=121;i<=240;++i)pictures.frame(i*1000./120,1,60,true);
    assert(pictures.value()<1); // stalled world's redraws are not pictures
    for(unsigned i=241;i<=360;++i)pictures.frame(i*1000./120,1,55,true);
    assert(pictures.value()==0); // a rollback cannot inflate FPS
    std::puts("SDL clock: logical rate, viewport reset, bounded debt and actual-elapsed pacing passed");
}
