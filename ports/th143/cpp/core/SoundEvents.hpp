#pragma once
#include <array>
#include <vector>
#include <cmath>
#include <cstdint>
// 00472be0 / 00472c80 / 00472d60 enqueue; Supervisor priority1 (00443d60,
// callback00443740) drains through00472df0 before gameplay/menu callbacks.
struct SoundEvent {int kind,id,pan,volume;};
static_assert(sizeof(SoundEvent)==16);
static std::vector<SoundEvent> soundEvents;
static std::array<int,12> soundIds=[](){std::array<int,12> a{};a.fill(-1);return a;}();
static std::array<int,12> soundCounts{},soundPanSums{};
static void soundClearPending(){soundIds.fill(-1);soundCounts.fill(0);soundPanSums.fill(0);}
static void soundReset(){soundClearPending();soundEvents.clear();}
static int soundSlot(int id){for(int i=0;i<12;i++)if(soundIds[i]==id||soundIds[i]<0)return i;return -1;}
static void soundRequest(int id,int pan=0){
 if(id<0||id>=88)return;int i=soundSlot(id);if(i<0)return;
 if(soundIds[i]<0){soundIds[i]=id;soundCounts[i]=1;soundPanSums[i]=pan;return;}
 if(soundCounts[i]<0||soundCounts[i]>=60)return;
 ++soundCounts[i];soundPanSums[i]=int(uint32_t(soundPanSums[i])+uint32_t(pan));
}
static void soundRequestAt(int id,float x){
 // Native MULSS/DIVSS followed by CVTTSS2SI, including its invalid sentinel.
 float pan=(x*1000.f)/192.f;int value=std::isfinite(pan)&&pan>=-2147483648.f&&pan<2147483648.f?int(pan):int32_t(0x80000000u);soundRequest(id,value);
}
static void soundStop(int id){if(id<0||id>=88)return;int i=soundSlot(id);if(i<0)return;soundIds[i]=id;soundCounts[i]=-1;}
static void soundFlush(){
 for(int i=0;i<12&&soundIds[i]>=0;i++){int n=soundCounts[i];soundEvents.push_back({n<0?2:1,soundIds[i],n>0?soundPanSums[i]/n:0,state.se});}
 soundClearPending();
}
// 00433f70 clears pending requests before stopping/snapshotting active buffers.
// Pause/failure/clear entry subsequently enqueues14 and immediately flushes.
static void soundPause(){soundClearPending();soundEvents.push_back({3,-1,0,state.se});}
// 00448640 restarts only buffers that were playing, without resetting cursor.
static void soundResume(){soundEvents.push_back({4,-1,0,state.se});}
