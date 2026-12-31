#include "../platform/native/netplay/RoomAbandon.hpp"
#include <stdexcept>
#include <utility>
#include <vector>

using eagler::netplay::RoomAbandon;
using Json = nlohmann::json;

namespace {
void check(bool ok, const char* reason) {
    if (!ok) throw std::runtime_error(reason);
}
}

int main() {
    RoomAbandon client;
    const std::string room="fixture", member="P2";
    Json state=Json::parse(R"({"type":"state","roomDirectory":{"runAbandon":true},
        "room":{"roomInstance":"fixture","startSerial":4,"playerCount":3,
            "seats":[{"clientId":"P1"},{"clientId":"P2"},{"clientId":"P3"}]}})");
    unsigned run=4;
    std::vector<Json> sent;
    const auto poll=[&](bool request,std::uint64_t now,bool online=true) {
        return client.Poll(request,run,online,now,[&](Json action){sent.push_back(action);});
    };
    const auto read=[&](const Json& message){client.Observe(message,room,member,run);};
    auto legacy=state;
    legacy.erase("roomDirectory");
    read(legacy);
    check(!client.CanAbandon(room,run),"Legacy relay advertised a decision");
    check(poll(true,0)==false,"Legacy relay must not be assumed to have a receipt");
    client.Observe(state,room,"viewer",run);
    check(!client.CanAbandon(room,run),"Viewer advertised a decision");
    check(poll(true,1)==false,"Spectator cannot abandon");
    read(state);
    read(legacy);
    check(client.CanAbandon(room,run) && !client.CanAbandon("new",run) && !client.CanAbandon(room,run+1),
          "Decision must require the current instance and run");
    client.Disconnect();
    read(legacy);
    check(!client.CanAbandon(room,run),"A new connection must advertise support again");
    read(state);
    check(poll(false,2)==false && sent.empty(),"No action without confirmation");
    check(!poll(true,20) && sent.size()==1,"First send must be immediate");
    check(!client.CanAbandon(room,run) && client.Pending(),"Repeated confirmation while a reply is pending");
    const auto first=sent.front();
    check(first.at("type")=="run-abandon" && first.at("roomInstance")==room && first.at("serial")==run,
          "Must bind the current room and run");
    check(!poll(true,1019) && sent.size()==1,"Repeat press must not restart the timer");
    client.Disconnect();
    check(!poll(false,1020,false) && sent.size()==1,"No sending until handoff is restored");
    read(state);
    check(!poll(false,1200) && sent.size()==2 && sent.back()==first,"Retry must keep the original id");
    auto receipt=first;
    receipt.update({{"type","run-abandon-result"},{"ok",true},{"seat",1u}});
    for (const auto& changes : Json::parse(R"([{"serial":3},{"roomInstance":"other"},{"id":"stale"},
            {"ok":false},{"ok":1},{"seat":-1},{"seat":3},{"seat":0.5},{"type":"state"}])")) {
        auto invalid=receipt;
        invalid.update(changes);
        read(invalid);
        check(!poll(false,1300),"Invalid receipt completed the request");
    }
    state["room"]["abandonedBy"]=1u;
    read(state);
    check(!poll(false,1301),"A broadcast is not a receipt");
    for (unsigned i=2;i<10;++i) check(!poll(false,i*1000+200),"Stopped too early");
    check(poll(false,10020)==false && sent.size()==10,"Retry window must be bounded");
    check(client.CanAbandon(room,run),"Timed out request must allow an explicit retry");
    check(!poll(true,10100) && sent.back().at("id")!=first.at("id"),"Retry must use a fresh id");
    read(receipt);
    check(!poll(false,10101),"Late first response completed the second request");
    receipt["id"]=sent.back().at("id");
    receipt["seat"]=0u;
    read(receipt);
    check(!client.CanAbandon(room,run),"Decision already received");
    check(poll(false,10102)==true,"Another seat may have abandoned first");
    check(!client.CanAbandon(room,run),"Completed run cannot be abandoned again");
    state["room"]["startSerial"]=++run;
    state["room"].erase("abandonedBy");
    read(state);
    read(receipt);
    check(client.CanAbandon(room,run),"New run must allow a fresh decision");
    check(poll(false,10103)==false,"New run must not inherit a completion");
    check(!poll(true,10104),"Expected another confirmed request in this run");
    auto other=state;
    std::swap(other["room"]["seats"][0],other["room"]["seats"][1]);
    client.Disconnect();
    read(other);
    auto oldIdentity=sent.back();
    oldIdentity.update({{"type","run-abandon-result"},{"ok",true},{"seat",0u}});
    read(oldIdentity);
    check(poll(false,11104)==false && sent.size()==12,"Seat change must prevent delivery and retry");
    state["room"]["startSerial"]=++run;
    for (const auto& value : Json::parse(R"([1,3,-1,true,0.5,null])")) {
        state["room"]["abandonedBy"]=value;
        read(state);
        check(poll(false,0)==false,"Unverified or local broadcast triggered departure");
    }
    state["room"]["abandonedBy"]=0u;
    read(state);
    check(poll(false,0)==true,"Missed a confirmed departure from another player");
    read(state);
    check(poll(false,0)==false && sent.size()==12,"Duplicate state triggered a second departure");
}
