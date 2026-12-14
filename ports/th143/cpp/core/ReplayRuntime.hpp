// Native Replay stream: 004548b0/004549a0 at update priority 16.
// This module owns bytes/input only; the Stage adapter supplies genuine native
// metadata/global snapshots and performs seed/position restoration at boundaries.
#pragma once
#include <array>
#include <vector>
#include <cstdint>
#include <cstring>
#include <algorithm>
namespace replay {
constexpr int metadataSize=0xa8,stageSize=0x10c,prefixSize=metadataSize+stageSize;
enum class Mode {None,Record,Playback};
static Mode mode=Mode::None;
static bool active=false,ended=false;
static int frame=0,cursor=0;static uint16_t previousHeld=0;static float measuredFps=60.f;
static std::array<uint8_t,metadataSize> metadata{};
static std::array<uint8_t,stageSize> scene{};
static std::vector<uint16_t> inputs;
static std::vector<uint8_t> performance,body;
static uint32_t read32(const uint8_t*p){return uint32_t(p[0])|(uint32_t(p[1])<<8)|(uint32_t(p[2])<<16)|(uint32_t(p[3])<<24);}
static void write32(uint8_t*p,uint32_t n){for(int k=0;k<4;k++)p[k]=uint8_t(n>>(8*k));}
// 00401fa0: native bit0x100 is Escape. Preserve it in the recorded input,
// using web held bit1024; pause still reads live pressed256, never this stream.
static uint16_t nativeHeld(uint32_t held){return ((held&4)?1:0)|((held&128)?2:0)|((held&64)?8:0)|((held&1)?16:0)|((held&2)?32:0)|((held&16)?64:0)|((held&32)?128:0)|((held&1024)?256:0);}
static uint32_t webHeld(uint16_t held){return ((held&1)?4:0)|((held&2)?128:0)|((held&8)?64:0)|((held&16)?1:0)|((held&32)?2:0)|((held&64)?16:0)|((held&128)?32:0)|((held&256)?1024:0);}
static bool playback(){return mode==Mode::Playback;}
static bool writable(){return mode==Mode::Record&&!inputs.empty();}
static void resetStream(){active=false;ended=false;frame=cursor=0;previousHeld=0;inputs.clear();performance.clear();body.clear();}
static void clear(){resetStream();mode=Mode::None;}
static void record(const uint8_t*meta,const uint8_t*stage){resetStream();std::memcpy(metadata.data(),meta,metadataSize);std::memcpy(scene.data(),stage,stageSize);mode=Mode::Record;}
static bool load(const uint8_t*data,int size){
 if(!data||size<prefixSize)return false;uint32_t count=read32(data+metadataSize+4),payload=read32(data+metadataSize+8);if(count<1||count>uint32_t((size-prefixSize)/6)||payload!=uint32_t(size-prefixSize))return false;
 int inputBytes=int(count)*6,fpsBytes=size-prefixSize-inputBytes;if(fpsBytes<int((count-1+29)/30))return false;
 const uint8_t*end=data+prefixSize+inputBytes-6;for(int k=0;k<6;k++)if(end[k]!=255)return false;
 for(uint32_t k=0;k+1<count;k++){bool marker=true;for(int j=0;j<6;j++)marker&=data[prefixSize+k*6+j]==255;if(marker)return false;}
 resetStream();std::memcpy(metadata.data(),data,metadataSize);std::memcpy(scene.data(),data+metadataSize,stageSize);inputs.resize(count*3);for(size_t k=0;k<inputs.size();k++)inputs[k]=uint16_t(data[prefixSize+k*2])|(uint16_t(data[prefixSize+k*2+1])<<8);performance.assign(data+prefixSize+inputBytes,data+size);mode=Mode::Playback;return true;
}
// 004554b0 clears gameplay held/edge counters when the stage becomes active.
static void begin(){active=mode!=Mode::None;ended=false;frame=cursor=0;previousHeld=0;if(mode==Mode::Record){inputs.clear();performance.clear();}}
static bool tick(uint32_t&held){
 if(!active||mode==Mode::None)return true;
 if(mode==Mode::Playback){
  if(cursor*3>=int(inputs.size())||(inputs[cursor*3]==65535&&inputs[cursor*3+1]==65535&&inputs[cursor*3+2]==65535)){held=0;active=false;ended=true;return false;}
  uint16_t value=inputs[cursor*3];held=webHeld(value);previousHeld=value;++cursor;++frame;return true;
 }
 uint16_t value=nativeHeld(held),changed=value^previousHeld;
 // 0041a750: word1 = rising bits; word2 = falling bits. The playback routine
 // recalculates them from held/previous as well, but the native file stores all3.
 if(frame%30==0)performance.push_back(uint8_t(std::clamp(int(measuredFps+.5f),0,255)));
 inputs.push_back(value);inputs.push_back(changed&value);inputs.push_back(changed&~value);previousHeld=value;++frame;return true;
}
static uint16_t seed(){return uint16_t(scene[2])|(uint16_t(scene[3])<<8);}
static int32_t playerX(){return int32_t(read32(scene.data()+0xc));}
static int32_t playerY(){return int32_t(read32(scene.data()+0x10));}
static void capturePosition(int32_t x,int32_t y,uint32_t playerState){write32(scene.data()+0xc,uint32_t(x));write32(scene.data()+0x10,uint32_t(y));write32(scene.data()+0xb4,playerState);}
static void finishMetadata(const char*name,uint64_t timestamp,uint32_t score,float slowRate){
 std::fill(metadata.begin(),metadata.begin()+16,0);size_t length=std::min<size_t>(std::strlen(name),12);std::memcpy(metadata.data(),name,length);for(size_t k=length;k<8;k++)metadata[k]=' ';
 for(int k=0;k<8;k++)metadata[0x14+k]=uint8_t(timestamp>>(8*k));write32(metadata.data()+0x1c,score);std::memcpy(metadata.data()+0x7c,&slowRate,4);write32(metadata.data()+0x80,1);
}
static const std::vector<uint8_t>& exportBody(){
 if(!writable()){body.clear();return body;}const int count=int(inputs.size()/3)+1;
 write32(scene.data()+4,count);write32(scene.data()+8,count*6+performance.size());body.resize(prefixSize+count*6+performance.size());std::memcpy(body.data(),metadata.data(),metadataSize);std::memcpy(body.data()+metadataSize,scene.data(),stageSize);
 for(size_t k=0;k<inputs.size();k++){body[prefixSize+k*2]=uint8_t(inputs[k]);body[prefixSize+k*2+1]=uint8_t(inputs[k]>>8);}std::fill(body.begin()+prefixSize+inputs.size()*2,body.begin()+prefixSize+count*6,255);std::copy(performance.begin(),performance.end(),body.begin()+prefixSize+count*6);return body;
}
}
