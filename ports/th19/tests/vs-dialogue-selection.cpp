#include "VsDialogueSelection.hpp"
#include "NativeRandom.hpp"
#include <cassert>
#include <iostream>
static std::vector<uint8_t> table(int n){std::vector<uint8_t> b(0x54+8*n);b[0]=n;return b;}
static void entry(std::vector<uint8_t>&b,int i,int weight,int opponent,int type=0){b[0x58+i*8]=weight;b[0x59+i*8]=opponent;b[0x5b+i*8]=type;}
int main(){
 // pl09vs.msg mirror entry12: even one candidate calls retail402540 once.
 {auto b=table(13);entry(b,0,16,19);entry(b,12,100,9);th19::NativeRandom rng{1509174160};int calls=0;
  assert(th19::VsDialogueSelection::select(b,9,false,[&]{++calls;return rng.next();})==12);
  assert(calls==1&&rng.state==258120179);rng.next();assert(rng.state==19040615);}
 // pl09vs.msg has three equally weighted opponent4 entries5..7.
 {auto b=table(8);entry(b,0,16,19);for(int i=5;i<8;++i)entry(b,i,30,4);
  for(unsigned value:{0u,29u,30u,59u,60u,89u}){int calls=0;assert(th19::VsDialogueSelection::select(b,4,false,[&]{++calls;return value;})==5+int(value/30));assert(calls==1);}}
 // Native type1 redirects a selected opponent line to the generic table.
 {auto b=table(2);entry(b,0,16,19);entry(b,1,100,9,1);int calls=0;
  assert(th19::VsDialogueSelection::select(b,9,false,[&]{++calls;return 0u;})==0&&calls==2);}
 // Type2 is excluded without the original special-entry condition.
 {auto b=table(2);entry(b,0,16,19);entry(b,1,100,9,2);int calls=0;
  assert(th19::VsDialogueSelection::select(b,9,false,[&]{++calls;return 0u;})==0&&calls==1);
  calls=0;assert(th19::VsDialogueSelection::select(b,9,true,[&]{++calls;return 0u;})==1&&calls==1);}
 {auto b=table(1);b[3]=127;int calls=0;assert(th19::VsDialogueSelection::select(b,9,false,[&]{++calls;return 0u;})==-1&&calls==0);}
 std::cout<<"native VS dialogue weighting passed\n";
}
