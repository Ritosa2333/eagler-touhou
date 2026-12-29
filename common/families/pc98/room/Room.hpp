#pragma once
#include "Host.hpp"
#include "Frames.hpp"
#include <array>
#include <cstdint>
#include <memory>
#include <string>

namespace eagler::pc98 {
class RoomGame {
public:
    virtual ~RoomGame()=default;
    virtual void Restart()=0;
    virtual unsigned Checksum() const { return 0; }
    virtual bool CanPredict(const RoomFrame&) { return true; }
    virtual bool Capture(unsigned slot)=0;
    virtual void Restore(unsigned slot)=0;
    virtual void Release(unsigned) {}
    virtual void CatchUp(bool) {}
    virtual bool Step(RoomFrame&,bool speculative,bool replaying)=0;
    virtual void Publish(const RoomFrame&,bool audible)=0;
};

// A Room owns transport, handoff and frame history. It never takes a snapshot
// of sockets, presentation clocks, or an audio device.
class Room {
    struct Impl;
    std::unique_ptr<Impl> impl_;
    explicit Room(std::unique_ptr<Impl>);
public:
    ~Room();
    static int PrintGeneration(unsigned title,const char* target);
    // Parse and verify the launch before touching SDL, content or save files.
    // A local game succeeds with no room and needs no Runtime package.
    static bool Prepare(const Options&,unsigned title,const char* target,std::unique_ptr<Room>&);
    void Connect();
    const RoomRules& Rules() const;
    bool Advance(RoomGame& game,std::uint64_t input,const Input& controls);
    bool Pointer(int type,float x,float y);
    void Overlay(SDL_Renderer* renderer) const;
};
}
