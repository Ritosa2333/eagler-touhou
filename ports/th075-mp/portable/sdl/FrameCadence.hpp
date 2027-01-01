#pragma once
#include <eagler/presentation/FrameCadence.hpp>

namespace touhou::sdl {
struct FrameCadence : eagler::presentation::FrameCadence {
    // Multiplayer consumes a tick only after forward simulation succeeds.
    // Never charge the room for a slightly early local menu tick.
    void accumulate(double seconds){
        debt=std::min(.1,std::max(0.,debt)+std::clamp(seconds,0.,.1));
    }
    unsigned due()const{return std::min(4u,unsigned(std::floor((debt+1.e-9)/interval)));}
    void consume(){debt=std::max(0.,debt-interval);}
};
}
