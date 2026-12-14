#include "multiplayer/RoomSetupTh14.hpp"
#include <array>
#include <cstdio>
#include <stdexcept>

namespace {
void check(bool value,const char* message){if(!value)throw std::runtime_error(message);}
}
int main(){
    try{
        using namespace th11;
        // Descriptor and ABI from an existing 2,409-frame room recording.
        const std::array<u8,32> legacy{{1,14,2,1,229,12,0,12,0,0,1,0,0,0,0,0,
            45,232,37,235,181,193,194,18,117,148,79,236,253,78,223,179}};
        const std::array<u32,4> build{{3945130029u,314753461u,3964638325u,3017756413u}};
        Netplay::InputReplayInfo info;
        info.config={14,544629335u,2,0,{legacy.begin(),legacy.end()}};
        RoomSetupTh14 setup;
        check(setup.read(info,build),"legacy room descriptor rejected");
        check(!setup.bounded_beams,"legacy recording selected new beam rules");
        check(setup.describe()==info.config.description&&setup.abi()==544629335u,"legacy descriptor or ABI changed");
        setup.bounded_beams=true;
        const auto current=setup.describe();
        check(current.size()==legacy.size()&&current[0]==2,"new descriptor version or size");
        for(std::size_t n=1;n<current.size();++n)check(current[n]==legacy[n],"new rules changed unrelated descriptor bytes");
        check(setup.abi()==3771620024u,"new rule ABI differs from fixed descriptor reference");
        info.config.description=current;info.config.gameplayAbi=3771620024u;
        RoomSetupTh14 decoded;
        check(decoded.read(info,build)&&decoded.bounded_beams,"new rule descriptor round trip");
        info.config.gameplayAbi=544629335u;
        check(!decoded.read(info,build),"new rule bytes accepted with legacy ABI");
        info.config.description[0]=3;
        check(!decoded.read(info,build),"unsupported descriptor schema accepted");
        info.config.description.assign(legacy.begin(),legacy.end());
        info.config.description.push_back(0);
        check(!decoded.read(info,build),"trailing descriptor bytes accepted");
        info.config.description.assign(legacy.begin(),legacy.end());
        auto other_build=build;other_build[0]^=1;
        check(!decoded.read(info,other_build),"foreign build accepted");
        check(decoded.read(info,build)&&!decoded.bounded_beams,"legacy rules did not recover after rejection");
        return 0;
    }catch(const std::exception& error){std::fprintf(stderr,"%s\n",error.what());return 1;}
}
