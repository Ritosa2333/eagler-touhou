#pragma once

#include <eagler/netplay/NativeLobby.hpp>
#include <memory>

namespace eagler::netplay {

class RoomRestart;

class RoomHost {
public:
#ifndef __ANDROID__
    static std::string ReadLaunch();
#endif
    RoomHost(std::string product, std::string gameplayUrl, std::string client, unsigned serial);
    ~RoomHost();
    void Pump(bool ready);
    void Pump(bool ready, RoomRestart* restarts);
    void Finish();
    // Opt in only when the game retains its own lobby between rounds.
    bool AdoptRestart(RoomRestart& sequence);
    bool OwnsRoom() const { return ownsRoom_; }
    Netplay::NativeLobby* Connection() const { return lobby_.get(); }

private:
    struct Inbox;
    struct Port;
    std::unique_ptr<Port> port_;
    std::shared_ptr<Inbox> inbox_;
    std::unique_ptr<Netplay::NativeLobby> lobby_;
    std::string product_, url_, client_;
    unsigned serial_;
    bool announced_ = false;
    bool returned_ = false;
    bool ownsRoom_ = false;
    std::uint64_t nextPoll_ = 0;
};

}
