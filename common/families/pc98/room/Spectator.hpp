#pragma once
#include "Room.hpp"
#include <eagler/netplay/NativeRoomSocket.hpp>
#include <eagler/netplay/NativeStagePeerTransport.hpp>
#include <deque>
#include <vector>

namespace eagler::pc98 {
class Spectator {
    using Bytes=std::vector<std::uint8_t>;
    std::unique_ptr<Netplay::NativeRoomSocket> viewer_;
    std::string header_;
    unsigned offset_=0;
    bool started_=false,ended_=false,live_=false;
    std::deque<RoomFrame> rows_;
    void Receive(const Bytes&);
public:
    explicit Spectator(std::string header):header_(std::move(header)) {}
    void Join(const std::string& url,const std::string& client);
    void Queue(const RoomFrame& frame);
    void Publish(Netplay::NativeStagePeerTransport&,unsigned players,bool finish=false);
    bool Watch(RoomGame& game,unsigned players);
    unsigned Watched() const { return offset_; }
    bool Ready() const { return started_ && live_; }
};
}
