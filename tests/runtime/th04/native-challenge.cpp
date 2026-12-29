#include "ChallengeLayout.hpp"
#include "Mailbox.hpp"
#include <array>
#include <cstring>
#include <stdexcept>
#include <vector>

namespace {
void Check(bool ok) {
    if (!ok) throw std::runtime_error("Unexpected TH04 challenge mailbox state");
}
}
int main() {
    using namespace th04;
    constexpr unsigned code=0x10000,config=0x8000;
    constexpr unsigned data=code+coop.data+challenge.gap;
    std::vector<std::uint8_t> memory(0xa0000);
    auto* p=memory.data()+code+coop.mailbox;
    auto* resident=memory.data()+config;
    auto* guest=memory.data()+code;
    std::memcpy(p,"TH04COOPLABv001!",16);
    std::memcpy(resident,"HUMAConfig",11);
    resident[48]=0x37;
    p[16]=1;
    p[20]=(data/16)&255;
    p[21]=data/4096;
    p[25]=p[605]=1;
    p[608]=challenge.stride;
    memory[data+0xba89]=config/4096;
    const auto slot=[&](unsigned i) { return p+challenge.stocks+i*challenge.stride; };
    const auto tally=[&](unsigned i) {
        auto* b=guest+challenge.offset+i*4;
        return std::int32_t(b[0]|(unsigned(b[1])<<8)|(unsigned(b[2])<<16)|(unsigned(b[3])<<24));
    };
    Mailbox mailbox;
    unsigned first=48,state=0;
    int x=0,y=0;
    const auto step=[&] { return mailbox.Update(memory.data(),true,x,y,state); };
    const auto begin=[&] { Check(mailbox.Write(memory.data(),first,48,48)); };
    mailbox.Select(3,&challenge);
    Check(step()==1);
    p[608]=0;
    const auto invalid=memory;
    Check(!mailbox.Write(memory.data(),first,48,48) && memory==invalid);
    p[608]=challenge.stride;
    begin();
    Check(first==32 && p[22]==32 && guest[coop.thirdInput]==32);
    Check(resident[11]==2 && resident[13]==0 && guest[challenge.resistance]==2);
    slot(0)[0]=1;
    slot(1)[1]=1;
    slot(2)[0]=3;
    Check(step()==1);
    for (unsigned i=0;i<3;++i) Check(slot(i)[0]==2 && slot(i)[1]==0);
    guest[challenge.offline]=4;
    slot(2)[0]=0;
    begin();
    Check(tally(0)==1 && tally(1)==-1 && tally(2)==-1);
    Check(slot(2)[0]==0 && guest[challenge.resistance]==3);
    Check(step()==1);
    guest[challenge.paused+3]=1;
    slot(0)[0]=4;
    begin();
    Check(step()==1 && slot(0)[0]==4);
    guest[challenge.paused+3]=0;
    begin();
    Check(tally(0)==1 && tally(2)==-1 && slot(0)[0]==2);
    // MAIN has exited. Its former addresses can now belong to another program.
    resident[48]=0;
    slot(0)[0]=0;
    const auto before=memory;
    Check(step()==0);
    begin();
    Check(memory==before);
    // A vote starts a new session. The former third seat must not leak through.
    resident[48]=0x37;
    mailbox.Select(2,&challenge);
    Check(step()==1);
    begin();
    Check(tally(0)==0 && tally(1)==0 && tally(2)==0);
}
