#pragma once
#include "MailboxLayout.hpp"
#include <cstdint>
#include <cstring>

namespace th04 {

// Mirror the ownership checks from solo-worker.js and netplay/runtime.js.
// After MAIN exits its former code can survive in a different program's
// heap. A matching signature alone never permits reading or writing input.
class Mailbox {
    static constexpr unsigned limit=0xa0000;
    unsigned offset_=0;
    bool cooperative_=false;

    static unsigned Word(const std::uint8_t* p) { return p[0]|(unsigned(p[1])<<8); }
    static unsigned Ticks(const std::uint8_t* p) { return Word(p+16)|(Word(p+18)<<16); }

    bool Owned(const std::uint8_t* memory,unsigned offset) const {
        const auto& layout=cooperative_?coop:solo;
        if (offset<layout.mailbox || offset>limit-(cooperative_?676:36)) return false;
        const auto* p=memory+offset;
        if (cooperative_) {
            if (p[25]!=1 || std::memcmp(p,"TH04COOPLABv001!",16)) return false;
        } else if ((p[22]!=1 && p[22]!=2) || std::memcmp(p,"TH04SOLOINPUTv1!",16)) return false;
        const unsigned data=offset-layout.mailbox+layout.data;
        if (!Ticks(p) || data>limit-0xba8a || Word(p+20)*16!=data) return false;
        const unsigned resident=Word(memory+data+0xba86)+Word(memory+data+0xba88)*16;
        if (resident>limit-80 || std::memcmp(memory+resident,"HUMAConfig",11)) return false;
        const auto state=memory[resident+48];
        return cooperative_?state==0x37:state<0xfd;
    }
public:
    void Select(bool cooperative) { offset_=0;cooperative_=cooperative; }

    void Write(std::uint8_t* memory,unsigned second) const {
        if (!cooperative_ || !offset_ || !memory || !Owned(memory,offset_)) return;
        auto* p=memory+offset_;
        p[22]=second&63;
        p[23]=0;
        p[24]=(second>>6)&1;
    }

    unsigned Update(const std::uint8_t* memory,bool locate,int& secondX) {
        if (!memory) { offset_=0;return 0; }
        if (offset_ && !Owned(memory,offset_)) offset_=0;
        if (!offset_ && locate) {
            for (unsigned at=0;at<limit;++at) {
                if (memory[at]!='T' || !Owned(memory,at)) continue;
                if (offset_) { offset_=0;return 0; }
                offset_=at;
            }
        }
        if (!offset_) return 0;
        const auto* p=memory+offset_;
        if (cooperative_) secondX=std::int16_t(Word(p+46));
        return Ticks(p);
    }
};
}
