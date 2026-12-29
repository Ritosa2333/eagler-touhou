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
    unsigned participants_=1;

    static unsigned Word(const std::uint8_t* p) { return p[0]|(unsigned(p[1])<<8); }
    static unsigned Ticks(const std::uint8_t* p) { return Word(p+16)|(Word(p+18)<<16); }

    bool Owned(const std::uint8_t* memory,unsigned offset) const {
        const auto& layout=participants_>1?coop:solo;
        if (offset<layout.mailbox || offset>limit-(participants_>1?676:36)) return false;
        const auto* p=memory+offset;
        if (participants_>1) {
            if (participants_==3 && (offset-layout.mailbox+layout.thirdInput>limit-3 ||
                offset-layout.mailbox+layout.thirdMotion>limit-6)) return false;
            if (p[25]!=1 || std::memcmp(p,"TH04COOPLABv001!",16)) return false;
        } else if ((p[22]!=1 && p[22]!=2) || std::memcmp(p,"TH04SOLOINPUTv1!",16)) return false;
        const unsigned data=offset-layout.mailbox+layout.data;
        if (!Ticks(p) || data>limit-0xba8a || Word(p+20)*16!=data) return false;
        const unsigned resident=Word(memory+data+0xba86)+Word(memory+data+0xba88)*16;
        if (resident>limit-80 || std::memcmp(memory+resident,"HUMAConfig",11)) return false;
        const auto state=memory[resident+48];
        return participants_>1?state==0x37:state<0xfd;
    }
public:
    void Select(unsigned players) { offset_=0;participants_=players; }

    void Write(std::uint8_t* memory,unsigned second,unsigned third) const {
        if (participants_<2 || !offset_ || !memory || !Owned(memory,offset_)) return;
        auto* p=memory+offset_;
        const auto set=[](std::uint8_t* target,unsigned keys) {
            target[0]=keys&63;
            target[1]=0;
            target[2]=(keys>>6)&1;
        };
        set(p+22,second);
        if (participants_==3) set(p+coop.thirdInput-coop.mailbox,third);
    }

    unsigned Update(const std::uint8_t* memory,bool locate,int& secondX,int& thirdX,unsigned& state) {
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
        if (participants_>1) {
            secondX=std::int16_t(Word(p+46));
            // Public stage, motion, shot and stock fields, also observed
            // by the local worker. Skip process pointers and scratch space.
            state=2166136261u;
            const auto mix=[&](const std::uint8_t* q,unsigned n) {
                while (n--) state=(state^*q++)*16777619u;
            };
            mix(p+26,16);mix(p+46,4);mix(p+597,12);
            const unsigned stride=p[608];
            if (p[605]==1 && stride>=7 && stride<=22)
                for (unsigned i=0;i<participants_;++i) mix(p+609+i*stride,7);
            if (participants_==3) {
                const auto* third=p+coop.thirdMotion-coop.mailbox;
                thirdX=std::int16_t(Word(third+2));
                mix(third+2,4);
            }
        }
        return Ticks(p);
    }
};
}
