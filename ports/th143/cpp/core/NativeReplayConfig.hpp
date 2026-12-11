// Native configuration constructor, TH143 1.00a (00434330).
// The missing/invalid-config fallback at 00444340 uses the same byte values.
// Replay metadata +0x20 stores this 0x5c-byte structure verbatim (00454080).
#pragma once
#include <array>
#include <cstdint>
namespace native_replay_config {
using Bytes=std::array<uint8_t,0x5c>;
static Bytes defaults(){
 Bytes out{};
 auto u16=[&](int offset,uint16_t value){out[offset]=uint8_t(value);out[offset+1]=uint8_t(value>>8);};
 auto u32=[&](int offset,uint32_t value){for(int i=0;i<4;++i)out[offset+i]=uint8_t(value>>(i*8));};
 u32(0,0x01430101);
 // Original initialized key/button map at PE address 004e1c04, 20 bytes.
 // Native copies the currently configured map; these are the clean defaults.
 constexpr uint8_t buttons[]{0,0,1,0,2,0,5,0,255,255,255,255,255,255,255,255,255,255,3,0};
 for(int i=0;i<20;++i)out[4+i]=buttons[i];
 u16(0x18,600);u16(0x1a,600);
 out[0x1c]=0;out[0x1d]=1;out[0x1e]=1;out[0x1f]=5;out[0x20]=0;out[0x21]=2;
 out[0x22]=100;out[0x23]=80;out[0x24]=0;out[0x25]=2;
 u32(0x28,0x80000000u);u32(0x2c,0x80000000u);u32(0x38,0x100);
 return out;
}
// This is the validation used for the standalone native configuration file
// (00444422..00444468), provided for auditing. Replay loading itself copies the
// snapshot without this validation. Do not reject original unknown config bits.
static bool validStandaloneConfig(const Bytes&b){
 return b[0]==1&&b[1]==1&&b[2]==0x43&&b[3]==1&&
        b[0x1c]<2&&b[0x1d]<3&&b[0x1e]<2&&b[0x1f]<6&&b[0x20]<3&&b[0x21]<3;
}
}
