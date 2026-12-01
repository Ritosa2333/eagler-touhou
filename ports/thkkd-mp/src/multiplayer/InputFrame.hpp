#pragma once
#include "core/shared/ThrowGuard.hpp"
#include <eagler/netplay/NetplayProtocol.hpp>
#include <array>
#include <cmath>
#include <cstring>
#include <stdexcept>

namespace kaikeidou::multiplayer {
using InputFrame=Netplay::FrameInput;
inline bool valid_input(const InputFrame& input){
    using Mode=Netplay::AnalogMode;
    if(input.buttons>1023||!std::isfinite(input.x)||!std::isfinite(input.y))return false;
    if(input.analogMode==Mode::None)return input.x==0&&input.y==0&&!input.unlimited;
    if(input.analogMode==Mode::Joystick)return std::abs(input.x)<=1&&std::abs(input.y)<=1&&!input.unlimited;
    return (input.analogMode==Mode::DirectTouchDelta||input.analogMode==Mode::DirectTouchBegin)&&std::abs(input.x)<=32768&&std::abs(input.y)<=32768;
}
inline void pack_input(const InputFrame& input,std::uint32_t* out){
    if(!valid_input(input))THKKD_THROW((std::invalid_argument("席位输入无效")));
    out[0]=input.buttons|(unsigned(input.analogMode)<<16)|(unsigned(input.unlimited)<<24)|(unsigned(input.touchUsed)<<25)|(unsigned(input.touchBomb)<<26);
    std::memcpy(out+1,&input.x,4);std::memcpy(out+2,&input.y,4);
}
inline InputFrame unpack_input(const std::uint32_t* words){
    if(words[0]&~0x070703ffu)THKKD_THROW((std::invalid_argument("席位输入标志无效")));
    InputFrame input;input.buttons=words[0]&1023;input.analogMode=Netplay::AnalogMode((words[0]>>16)&7);
    input.unlimited=(words[0]>>24)&1;input.touchUsed=(words[0]>>25)&1;input.touchBomb=(words[0]>>26)&1;
    std::memcpy(&input.x,words+1,4);std::memcpy(&input.y,words+2,4);
    if(!valid_input(input))THKKD_THROW((std::invalid_argument("席位坐标输入无效")));return input;
}
}
