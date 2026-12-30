#pragma once
#include "Engine.hpp"
#include <SDL3/SDL.h>
#include <memory>
#include <stdexcept>
#include <string>

namespace th04 {

// A multiplayer restart needs a fresh machine, including all DOSBox-X
// process globals. Unload only after its worker has joined. A standalone
// single-player process owns one lifetime and can link directly.
class Machine {
#ifdef TH04_ENGINE_LIBRARY
    std::unique_ptr<SDL_SharedObject,decltype(&SDL_UnloadObject)> library_{nullptr,SDL_UnloadObject};
    decltype(&th04_engine_start) start_;
    decltype(&th04_engine_step) step_;
    decltype(&th04_engine_stop) stop_;
    template<class Function> Function Resolve(const char* name) {
        const auto symbol=SDL_LoadFunction(library_.get(),name);
        if (!symbol) throw std::runtime_error(SDL_GetError());
        return reinterpret_cast<Function>(symbol);
    }
#else
    static constexpr auto start_=th04_engine_start;
    static constexpr auto step_=th04_engine_step;
    static constexpr auto stop_=th04_engine_stop;
#endif
public:
    explicit Machine(unsigned players,const Th04Challenge* challenge=nullptr) {
#ifdef TH04_ENGINE_LIBRARY
#ifdef __ANDROID__
        library_.reset(SDL_LoadObject(TH04_ENGINE_LIBRARY));
#else
        const char* base=SDL_GetBasePath();
        if (!base) throw std::runtime_error(SDL_GetError());
        library_.reset(SDL_LoadObject((std::string(base)+TH04_ENGINE_LIBRARY).c_str()));
#endif
        if (!library_) throw std::runtime_error(SDL_GetError());
        start_=Resolve<decltype(start_)>("th04_engine_start");
        step_=Resolve<decltype(step_)>("th04_engine_step");
        stop_=Resolve<decltype(stop_)>("th04_engine_stop");
#endif
        if (challenge) {
#ifdef TH04_ENGINE_LIBRARY
            const auto launch=Resolve<decltype(&th04_engine_start_challenge)>("th04_engine_start_challenge");
#else
            const auto launch=th04_engine_start_challenge;
#endif
            launch(players,challenge);
        } else start_(players);
    }
    Machine(const Machine&)=delete;
    Machine& operator=(const Machine&)=delete;
    ~Machine() { stop_(); }
    int Advance(unsigned first,unsigned second,unsigned third,Th04Frame& frame) { return step_(first,second,third,&frame); }
};
}
