#pragma once
#include <array>
#include <cstdint>

struct Th04Challenge {
    unsigned size,at,gap,offset;
    unsigned stocks,stride,mirrorLives,mirrorBombs;
    unsigned paused,offline,resistance,lives;
    unsigned multipliers[4];
    const unsigned* edits;
    unsigned count;
};

namespace th04 {
// The guest owns its life and Bomb fields. Keep the signed challenge tally
// outside the game and mirror the Web challenge contract at confirmed ticks.
class Challenge {
    std::array<std::int64_t,3> counts_{};
    unsigned mailbox_=0,resident_=0,offline_=0;

    static bool Valid(const Th04Challenge& profile,const std::uint8_t* p) {
        return p[605]==1 && p[608]==profile.stride;
    }
    void Normalize(const Th04Challenge& profile,std::uint8_t* memory,unsigned players) const {
        for (unsigned i=0;i<players;++i) {
            if (offline_&(1u<<i)) continue;
            auto* slot=memory+mailbox_+profile.stocks+i*profile.stride;
            slot[0]=profile.lives;
            slot[1]=0;
            if (!i) {
                memory[resident_+profile.mirrorLives]=slot[0];
                memory[resident_+profile.mirrorBombs]=slot[1];
            }
        }
    }
public:
    bool Begin(const Th04Challenge& profile,std::uint8_t* memory,unsigned mailbox,unsigned resident,unsigned players,unsigned codeOffset) {
        auto* code=memory+mailbox-codeOffset;
        auto* p=memory+mailbox;
        if (!Valid(profile,p)) return false;
        const unsigned offline=code[profile.offline];
        unsigned active=0;
        for (unsigned i=0;i<players;++i)
            if (!(offline&(1u<<i)) && !p[profile.stocks+i*profile.stride+2]) ++active;
        code[profile.resistance]=profile.multipliers[active];
        if (code[profile.paused+3]) return true;
        for (unsigned i=0;i<counts_.size();++i) {
            if (counts_[i]<INT32_MIN || counts_[i]>INT32_MAX) return false;
            const auto value=std::uint32_t(counts_[i]);
            for (unsigned j=0;j<4;++j)
                code[profile.offset+i*4+j]=std::uint8_t(value>>(8*j));
        }
        mailbox_=mailbox;
        resident_=resident;
        offline_=offline;
        Normalize(profile,memory,players);
        return true;
    }
    void Finish(const Th04Challenge& profile,std::uint8_t* memory,unsigned mailbox,unsigned resident,unsigned players) {
        if (mailbox_ && mailbox_==mailbox && resident_==resident && Valid(profile,memory+mailbox)) {
            for (unsigned i=0;i<players;++i) {
                if (offline_&(1u<<i)) continue;
                const auto* slot=memory+mailbox+profile.stocks+i*profile.stride;
                counts_[i]+=int(profile.lives)-slot[0]-slot[1];
            }
            Normalize(profile,memory,players);
        }
        mailbox_=0;
    }
    unsigned Checksum(unsigned state) const {
        for (auto count:counts_) state=(state^std::uint32_t(count))*16777619u;
        return state;
    }
};
}
