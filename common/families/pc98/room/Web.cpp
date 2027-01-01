#include "Session.hpp"
#include <eagler/io/Sha256.hpp>
#include <eagler/netplay/BrowserPeerTransport.hpp>
#include <array>
#include <cstdint>

namespace {
using namespace eagler::pc98;
struct BrowserRoom {
    Netplay::BrowserPeerTransport transport;
    Session session;
    RoomFrame row{};
    BrowserRoom(const char* tag,bool wait)
        : transport({tag,tag,"pc98",wait?Netplay::RoomCapabilities::InteractiveRtc():Netplay::RoomCapabilities{}}),
          session(transport) {}
};

// A reactor instance belongs to one launch. The buffer carries only setup
// strings and their fingerprints. Frame and network state stay in Session.
std::array<std::uint8_t,8192> buffer;
}

extern "C" {
std::uint8_t* pc98_room_text() { return buffer.data(); }
int pc98_room_identity(unsigned size) {
    if (!size || size>=buffer.size()) return 0;
    const auto digest=eagler::io::sha256({buffer.data(),size});
    for(unsigned i=0;i<8;++i) buffer[i]=digest[i];
    return 1;
}
BrowserRoom* pc98_room_connect(unsigned title,unsigned count,unsigned seat,unsigned seed,
                               unsigned low,unsigned high,unsigned abi,unsigned mode,unsigned delay,
                               unsigned length,double now,int prompt) {
    if (title<1 || title>3 || !length || length>=buffer.size() || !(now>=0)) return nullptr;
    buffer[length]=0;
    const char* tags[]={"th01mp","th02mp","th03mp"};
    // Older shells omit this trailing Wasm argument, which converts to zero.
    const bool wait=prompt==1;
    auto* state=new BrowserRoom(tags[title-1],wait);
    if (!state->session.Begin({title,count,seat,seed},{low,high},abi,mode,delay,std::uint64_t(now),wait) ||
        (wait && !state->session.EnableRoomWaiting({low,high})) ||
        !state->transport.Connect(reinterpret_cast<const char*>(buffer.data()),seat,count,true)) {
        delete state;
        return nullptr;
    }
    return state;
}
void pc98_room_close(BrowserRoom* room) { delete room; }
int pc98_room_pump(BrowserRoom* room,double now) {
    if (!room->session.Pump(std::uint64_t(now))) return -int(room->session.Error())-1;
    // A route can be recovering while a previously started room waits.
    return int(room->session.Ready()) | (room->session.Waiting()?2:0);
}
int pc98_room_needs_input(BrowserRoom* room) { return room->session.NeedsInput(); }
int pc98_room_capture(BrowserRoom* room,double input,double now) {
    if (!(input>=0 && input<35184372088832.0) || double(std::uint64_t(input))!=input) return 0;
    return room->session.Capture(std::uint64_t(input),std::uint64_t(now));
}
unsigned pc98_room_correction(BrowserRoom* room) { return room->session.Correction(); }
int pc98_room_rewind(BrowserRoom* room,unsigned frame) { return room->session.Rewind(frame); }
unsigned pc98_room_replay_end(BrowserRoom* room) { return room->session.ReplayEnd(); }
unsigned pc98_room_confirmed(BrowserRoom* room) { return room->session.Confirmed(); }
void pc98_room_discard(BrowserRoom* room,unsigned frame) { room->session.Discard(frame); }
unsigned pc98_room_next(BrowserRoom* room) { return room->session.Next(); }
int pc98_room_prepare(BrowserRoom* room,int exact) {
    const auto action=room->session.Prepare(room->row,exact!=0);
    if (action==Session::Action::Invalid) return -1;
    if (action==Session::Action::Wait) return 0;
    return room->session.Predicted()?2:1;
}
double pc98_room_input(BrowserRoom* room,unsigned seat) { return seat<3?double(room->row.inputs[seat]):0; }
int pc98_room_finish(BrowserRoom* room,unsigned frame) { return room->session.Finish(frame); }
}
