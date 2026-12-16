#include "sdl/FrameCadence.hpp"
#include <cassert>
int main(){
 for(int rate:{15,60,75,120,240,6000}){
  touhou::sdl::VariableCadence c;c.period=1./rate;unsigned count=0;
  for(int i=0;i<600;++i)count+=c.advance(1./60.);
  assert(count==unsigned(rate*10));
  c.advance(c.period*.5);c.reset();assert(c.debt==0);
  assert(c.advance(-1)==0);assert(c.advance(100)<=1024);
 }
}
