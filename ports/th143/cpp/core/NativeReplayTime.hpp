// TH143 SpellMgr elapsed-time encoding: 00418b80, checksum: 00418460,
// decoded display fields: 0042c290. These are real seconds, not game frames.
#pragma once
#include <cmath>
#include <cstdint>
namespace native_replay_time {
constexpr uint32_t invalidTime=0x06ad1584u; // Native fallback, 999.99 seconds.
constexpr int slotCount=20;
static uint32_t unusedSlot(uint32_t index){return index*0xdeaddeadu;}
struct Decoded {int seconds=0,centiseconds=0;bool valid=false;};
static Decoded decode(uint32_t raw){
 // The original uses signed idiv. Preserve that behavior for arbitrary saved
 // words, including the negative unused-slot sentinels.
 const int32_t value=int32_t(raw);
 Decoded out;out.seconds=((value/100)%1000+934)%1000;
 out.centiseconds=(value%100+67)%100;
 out.valid=out.seconds+out.centiseconds==value/100000-22;return out;
}
static uint32_t encodeParts(int seconds,int centiseconds){
 // Caller supplies native display ranges: seconds 0..999, centiseconds 0..99.
 return uint32_t(((seconds+centiseconds+22)*1000+(seconds+66)%1000)*100+(centiseconds+33)%100);
}
static bool encodeElapsed(double elapsedSeconds,uint32_t&encoded){
 if(!std::isfinite(elapsedSeconds)||elapsedSeconds<0)return false;
 // PE doubles 004c9dc0/004c9da0 are exactly the literals 0.0167/0.00835.
 // 00418bdc calls fmod (004b413a), subtracts it, and rounds half upward.
 const double remainder=std::fmod(elapsedSeconds,0.0167);
 double quantized=elapsedSeconds-remainder;if(remainder>=0.00835)quantized+=0.0167;
 const double whole=std::floor(quantized);
 // Native clamps whole seconds after calculating the fractional remainder.
 const int seconds=whole>=1000?999:int(whole);
 const int centiseconds=int((quantized-whole)*100.0);
 encoded=encodeParts(seconds,centiseconds);return true;
}
static Decoded decodeForDisplay(uint32_t raw){auto out=decode(raw);return out.valid?out:decode(invalidTime);}
}
