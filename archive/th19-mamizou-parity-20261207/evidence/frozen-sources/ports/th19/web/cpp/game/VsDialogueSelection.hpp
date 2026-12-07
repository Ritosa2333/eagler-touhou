#pragma once
#include <cstdint>
#include <vector>
namespace th19 {
// Retail 50f320: weighted opponent entries, then generic opponent19. A type1
// selection falls back; type2 requires the native special-entry condition.
struct VsDialogueSelection {
 template<class Random> static int select(const std::vector<uint8_t>& data,int opponent,
                                          bool special,Random&& random){
  if(data.size()<0x54)return -1;
  const uint32_t count=uint32_t(data[0])|(uint32_t(data[1])<<8)|
      (uint32_t(data[2])<<16)|(uint32_t(data[3])<<24);
  if(count>(data.size()-0x54)/8)return -1;
  const auto pick=[&](int target){
   uint32_t total=0;
   const auto eligible=[&](uint32_t i){const auto p=0x54+8*i;return data[p+5]==target&&(data[p+7]!=2||special);};
   for(uint32_t i=0;i<count;++i)if(eligible(i))total+=data[0x58+8*i];
   if(!total)return -1;
   uint32_t value=random()%total;
   for(uint32_t i=0;i<count;++i)if(eligible(i)){
    const uint32_t weight=data[0x58+8*i];if(value<weight)return int(i);value-=weight;
   }
   return -1;
  };
  const int selected=pick(opponent);
  if(selected>=0&&data[0x5b+8*selected]!=1)return selected;
  return pick(19);
 }
};
}
