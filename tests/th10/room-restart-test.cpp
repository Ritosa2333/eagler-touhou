#include <eagler/netplay/RoomRestart.hpp>
#include "multiplayer/RoomRestartInput.hpp"
#include <cassert>

namespace {
using Json=nlohmann::json;
using eagler::netplay::RoomRestart;
using namespace th10::multiplayer;

void pause_input() {
    InputLanes::State lanes{};
    RoomRestartInput host{},guest{};
    lanes.seats[1].raw_pressed=0x4000;
    host.Record(12,lanes,0,0x4000);
    guest.Record(12,lanes,1,0x4000);
    assert(!host.Take(12)&&!guest.Take(Netplay::INVALID_FRAME)&&!guest.Take(11));
    assert(guest.Take(12)&&!guest.Take(13));
    guest.Rewind(10);
    guest.Record(12,lanes,1,0x4000);
    assert(!guest.Take(12));

    // Correct an unconfirmed request. P1 wins a simultaneous edge.
    guest.Record(24,lanes,1,0x4000);
    guest.Rewind(22);
    lanes.seats[0].raw_pressed=lanes.seats[1].raw_pressed=1;
    host.Record(24,lanes,0,0x1001);
    guest.Record(24,lanes,1,0x1001);
    assert(!guest.Take(24)&&host.Take(24));
}

Json current_room() {
    return Json::parse(R"({"type":"state","room":{
        "roomInstance":"example","startSerial":5,"phase":"running","runtimeGeneration":"A","settingsVersion":4,
        "playerCount":2,"seats":[{"clientId":"host"},{"clientId":"guest"}],
        "spectators":[{"clientId":"viewer"}],"restartAvailable":true
    }})");
}

void lobby_vote() {
    RoomRestart guest("4321","A","guest",5,2,1,false);
    auto frame=current_room();
    assert(!guest.CanRequest());
    assert(!guest.ObserveLobby(frame,"example",100)&&guest.CanRequest());
    auto& vote=frame["room"]["restartVote"];
    vote={{"status","voting"},{"id","v1"},{"remainingMs",1000u},{"accepted",{0u}}};
    assert(!guest.ObserveLobby(frame,"example",200)&&!guest.CanRequest());
    assert(guest.Prompt().accepted==1&&guest.MayVote("v1",1199));
    assert(!guest.MayVote("v1",1200)&&!guest.MayVote("different",210));
    guest.Disconnect();
    assert(!guest.MayVote("v1",210)&&!guest.CanRequest());
    vote["accepted"]={1u};
    assert(!guest.ObserveLobby(frame,"example",300)&&!guest.MayVote("v1",301));
    vote["status"]="rejected";
    assert(!guest.ObserveLobby(frame,"example",350)&&guest.CanRequest()&&guest.Serial()==5);
    vote["id"]="bad";
    vote["status"]="voting";
    vote["accepted"]={0u,0u};
    assert(!guest.ObserveLobby(frame,"example",400)&&!guest.MayVote("bad",401));
}

void repeated_ballots() {
    RoomRestart guest("4321","A","guest",5,2,1,false);
    auto frame=current_room();
    auto& vote=frame["room"]["restartVote"];
    const auto update=[&](const char* id,const char* status,unsigned milliseconds) {
        vote={{"status",status},{"id",id},{"remainingMs",milliseconds},{"accepted",{0u}}};
        assert(!guest.ObserveLobby(frame,"example",100));
    };
    update("z","voting",1000u);
    update("z","expired",500u);
    update("a","voting",900u);
    update("z","voting",1000u);
    assert(guest.MayVote("a",200)&&!guest.MayVote("z",200)&&guest.Prompt().id=="a");

    // The broadcaster can coalesce away a result. A new, unseen id
    // must still work, even if the previous prompt was active.
    update("b","voting",800u);
    update("a","voting",900u);
    update("z","expired",500u);
    assert(guest.MayVote("b",200)&&guest.Prompt().deadline==900);
    guest.Disconnect();
    update("b","voting",600u);
    assert(guest.MayVote("b",200)&&guest.Prompt().deadline==700);
    vote["status"]="countdown";
    vote["accepted"]={0u,1u};
    assert(!guest.ObserveLobby(frame,"example",100)&&guest.Countdown());
    update("b","voting",700u);
    assert(guest.Countdown()&&!guest.MayVote("b",200));
    update("b","cancelled",500u);
    update("b","voting",800u);
    assert(!guest.MayVote("b",200)&&guest.CanRequest()&&guest.Prompt().status=="cancelled");

    auto& room=frame["room"];
    room.erase("restartVote");
    room["restartFrom"]=5u;
    room["startSerial"]=6u;
    room["phase"]="starting";
    assert(guest.ObserveLobby(frame,"example",300));
    room["phase"]="running";
    room["restartVote"]={{"status","voting"},{"id","z"},{"remainingMs",500u},{"accepted",{0u}}};
    assert(!guest.ObserveLobby(frame,"example",400)&&guest.MayVote("z",401));
}

void transition(bool spectator) {
    RoomRestart sequence("4321","A",spectator?"viewer":"guest",5,2,1,spectator);
    auto frame=current_room();
    assert(!sequence.ObserveLobby(frame,"example",100));
    assert(sequence.CanRequest()!=spectator);
    auto& room=frame["room"];
    room["restartVote"]={{"status","voting"},{"id","v2"},{"remainingMs",200u},{"accepted",{0u}}};
    assert(!sequence.ObserveLobby(frame,"example",200));
    assert(sequence.MayVote("v2",201)!=spectator);
    room.erase("restartVote");
    room["restartFrom"]=5u;
    room["startSerial"]=6u;
    room["phase"]="starting";
    frame["type"]="start";
    frame["serial"]=6u;
    const auto reject=[&](const Json& stale) {
        assert(!sequence.ObserveLobby(stale,"example",300)&&sequence.Serial()==5);
    };
    auto wrong=frame;
    wrong["room"]["runtimeGeneration"]="B";
    reject(wrong);
    // The retained game must agree with the launcher's run binding.
    for (const Json& version : {Json(3u), Json(5u), Json("4"), Json(0u)}) {
        wrong=frame;
        wrong["room"]["settingsVersion"]=version;
        reject(wrong);
    }
    wrong=frame;
    wrong["room"].erase("settingsVersion");
    reject(wrong);
    wrong=frame;
    wrong["room"]["seats"][0]["clientId"]="new host";
    reject(wrong);
    wrong=frame;
    wrong["room"]["roomInstance"]="replaced";
    reject(wrong);
    wrong=frame;
    wrong["room"]["restartFrom"]=4u;
    reject(wrong);
    wrong=frame;
    wrong["serial"]=7u;
    reject(wrong);
    if (spectator) {
        wrong=frame;
        wrong["room"]["spectators"]=Json::array();
        reject(wrong);
        frame["type"]="state";
        frame.erase("serial");
    }
    assert(sequence.ObserveLobby(frame,"example",400)&&sequence.Serial()==6);
    assert(!sequence.ObserveLobby(current_room(),"example",410)&&sequence.Serial()==6);
    assert(!sequence.MayVote("v2",411)&&!sequence.CanRequest());
}
}

int main() {
    pause_input();
    lobby_vote();
    repeated_ballots();
    transition(false);
    transition(true);
}
