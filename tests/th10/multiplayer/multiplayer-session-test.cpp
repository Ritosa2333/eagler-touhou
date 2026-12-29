#include "../../../ports/th10-mp/web/cpp/multiplayer/SessionSetup.hpp"
#include "multiplayer-contract-fixture.hpp"
#include <cassert>
#include <cstring>
using namespace th10::multiplayer;
int main(){
    SessionSetup first{},second{};
    std::uint32_t words[]{1,3,0,2,65535,0,0,1,2,1,1};
    assert(DecodeSessionSetup(first,words,11));
    assert(first.playerCount==3&&first.loadouts[1].shot==2);
    const auto contract=GameplayContract(first);
    assert(contract!=LegacyGameplayContractV4(first));
    assert(contract!=historical_contract(first,0x1000000fu));
    assert(contract!=historical_contract(first,0x10000005u));
    assert(contract!=historical_contract(first,0x10000009u));
    assert(contract!=historical_contract(first,0x1000000bu));
    auto challenge=first;challenge.challenge_mode=true;
    assert(GameplayContract(challenge)!=contract);
    assert(contract!=historical_contract(first,0x10000008u));
    assert(contract!=historical_contract(first,0x10000007u));
    assert(contract!=historical_contract(first,0x10000006u));
    words[2]=2;assert(DecodeSessionSetup(second,words,11));
    assert(GameplayContract(second)==contract);
    words[10]=2;assert(DecodeSessionSetup(second,words,11));
    assert(GameplayContract(second)!=contract);
    const auto saved=first;
    words[1]=2;assert(!DecodeSessionSetup(first,words,11));
    assert(std::memcmp(&first,&saved,sizeof(first))==0);
    words[2]=0;words[9]=words[10]=0;
    assert(DecodeSessionSetup(first,words,11));
    words[8]=3;assert(!DecodeSessionSetup(first,words,11));
    words[8]=2;words[4]=65536;assert(!DecodeSessionSetup(first,words,11));
    words[4]=0;first.started=true;assert(!DecodeSessionSetup(first,words,11));
    assert(!DecodeSessionSetup(second,nullptr,11));

    SessionSetup network{};
    std::uint32_t v2[]{2,2,1,3,1234,0x55667788u,0x11223344u,0,0,1,2,0,0};
    assert(DecodeSessionSetup(network,v2,13));
    assert(network.sessionId==0x1122334455667788ull&&network.playerCount==2&&network.localPlayer==1);
    assert(network.input_delay==0);
    const auto networkContract=GameplayContract(network);
    network.sessionId=0;assert(GameplayContract(network)==networkContract);
    v2[5]=v2[6]=0;SessionSetup invalid{};assert(!DecodeSessionSetup(invalid,v2,13));
    // A short nonnull input must be rejected before dereferencing words[0].
    for(std::size_t count=0;count<11;++count)
        assert(!DecodeSessionSetup(invalid,reinterpret_cast<const std::uint32_t*>(1),count));
    assert(!DecodeSessionSetup(invalid,reinterpret_cast<const std::uint32_t*>(1),12));
    std::uint32_t v3[]{3,2,1,3,1234,0x55667788u,0x11223344u,3,0,0,1,2,0,0};
    SessionSetup timed{};assert(DecodeSessionSetup(timed,v3,14));assert(timed.input_delay==3);
    v3[7]=9;assert(!DecodeSessionSetup(invalid,v3,14));
    assert(!DecodeSessionSetup(invalid,reinterpret_cast<const std::uint32_t*>(1),15));
    for (unsigned mode=0;mode<=2;++mode) {
        std::uint32_t v5[]{5,2,0,1,1234,71,0,0,0,0,1,1,0,0,mode,0,2,1,2,3,4,1};
        SessionSetup rules{};assert(DecodeSessionSetup(rules,v5,22));
        assert(rules.challenge_mode&&rules.adonis_mode==mode);
        v5[21]=2;assert(!DecodeSessionSetup(invalid,v5,22));
        v5[21]=1;v5[15]=1;
        assert(DecodeSessionSetup(invalid,v5,22)==(mode!=0));
    }
}
