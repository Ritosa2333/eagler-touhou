// Read-only native snapshot adapter. This header deliberately does not invent
// recording metadata for GameThread/config/global fields that are not modeled.
// Evidence: 00454080, 004554b0, 004555f0 and 00453f40.
#pragma once
#include <array>
#include <cstdint>
#include <cstring>
namespace stage_replay {
constexpr int metadataSize=0xa8,sceneSize=0x10c;
static uint16_t read16(const uint8_t*p){return uint16_t(p[0])|(uint16_t(p[1])<<8);}
static uint32_t read32(const uint8_t*p){return uint32_t(p[0])|(uint32_t(p[1])<<8)|(uint32_t(p[2])<<16)|(uint32_t(p[3])<<24);}
struct Snapshot {
 std::array<uint8_t,metadataSize> metadata{};
 std::array<uint8_t,sceneSize> scene{};
 int32_t meta(int offset)const{return int32_t(read32(metadata.data()+offset));}
 int32_t global(uint32_t address)const{return int32_t(read32(scene.data()+0x14+(address-0x004e46f0)));}
 int day()const{return meta(0x88);}int sceneInDay()const{return meta(0x8c);}int ordinal()const{return meta(0x90);}
 uint16_t seed()const{return read16(scene.data()+2);}
 int32_t playerX128()const{return int32_t(read32(scene.data()+0xc));}
 int32_t playerY128()const{return int32_t(read32(scene.data()+0x10));}
 int32_t playerFocus()const{return int32_t(read32(scene.data()+0xb4));}
 uint32_t sceneFlags()const{return read32(scene.data()+0x108);}
 // 00454471..004544cb first copies metadata item values, then copies all 0xa0
 // scene globals over them. The scene snapshot therefore has final authority.
 int32_t scoreRaw()const{return global(0x004e46f8);}
 int32_t graze()const{return global(0x004e4708);}
 int32_t primaryId()const{return global(0x004e4710);}
 int32_t secondaryId()const{return global(0x004e4714);}
 int32_t primaryCount()const{return global(0x004e4720);}
 int32_t primaryParameter()const{return global(0x004e4724);}
 int32_t secondaryEnabled()const{return global(0x004e4728);}
 int32_t selectedPrimaryId()const{return global(0x004e472c);}
 int32_t selectedSecondaryId()const{return global(0x004e4730);}
 // The +b4 value is Player+18464 (focused movement), NOT Player+684 (death state).
 // Position restore uses signed fixed-point /128, then resets the 33-position
 // history and eight option interpolation flags in native 004554b0/00453f40.
};
static bool decode(Snapshot&out,const uint8_t*metadata,int metadataLength,const uint8_t*scene,int sceneLength){
 if(!metadata||!scene||metadataLength!=metadataSize||sceneLength!=sceneSize)return false;
 Snapshot next;std::memcpy(next.metadata.data(),metadata,metadataSize);std::memcpy(next.scene.data(),scene,sceneSize);
 constexpr int counts[]{6,6,7,7,8,8,8,7,8,10};const int day=next.day();
 if(day<0||day>=10||next.sceneInDay()<0||next.sceneInDay()>=counts[day])return false;
 if(next.primaryId()<0||next.primaryId()>8||next.secondaryId()<0||next.secondaryId()>8)return false;
 // Do not reject unknown native config/global bits: keep the original snapshot
 // intact. A semantic consumer must explicitly report unsupported behavior.
 out=next;return true;
}
// Native boundary order for the Stage owner to integrate:
// 1. Before manager/ECL construction: load scene globals, stage seed, item
//    count/parameter and sub-item enable state (00454080/004555f0).
// 2. Reset Player (0044c440), then restore x128/y128 and focus (004554b0).
// 3. Clear held/edge/repeat counters (004556f0), begin input stream, create the
//    first ECL (0041e270); priority 16 feeds input before Player priority 23.
// 4. Playback marker ffff/ffff/ffff clears held/edges and opens native Replay
//    end UI via 00448490. It does not classify the run as death or clear.
// Record captures the seed in step 1 and position/focus in step 2. It must not
// reset either RNG as a side effect of copying a recording snapshot.
}
