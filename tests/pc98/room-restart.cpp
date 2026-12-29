#include <eagler/netplay/RoomRestart.hpp>
#include <limits>
#include <stdexcept>

namespace {
using eagler::netplay::RoomRestart;
using Json=nlohmann::json;

void Require(bool condition) {
    if (!condition) throw std::runtime_error("Room restart contract failed");
}

Json Snapshot(unsigned run) {
    return {{"code","8034"},{"start",{{"serial",run}}},{"room",{
        {"phase","running"},{"runtimeGeneration","test-runtime"},{"startSerial",run},
        {"restartFrom",run-1},{"playerCount",2u},
        {"seats",Json::array({{{"clientId","host"}},{{"clientId","guest"}}})},
        {"spectators",Json::array({{{"clientId","viewer"}}})}}}};
}

void Test(bool spectator) {
    auto client=spectator?"viewer":"guest";
    RoomRestart state("8034","test-runtime",client,7,2,1,spectator);
    auto current=Snapshot(7), next=Snapshot(8);
    const auto reject=[&](Json view) {
        Require(!state.Observe(view));
        Require(state.Serial()==7);
    };
    Require(state.ForClient(client) && !state.ForClient("another"));
    reject(next); // No current roster yet.
    reject(nullptr);
    reject(Json::object());
    current["room"]["restartVote"]={{"status","voting"},{"id","one"}};
    reject(current);
    Require(state.Vote()==(spectator?"":"one"));
    current["room"]["restartVote"]["status"]="countdown";
    reject(current);
    Require(state.Vote().empty() && state.Countdown());
    reject(Snapshot(6));
    reject(Snapshot(9));
    const auto change=[&](const char* key,Json value) {
        auto wrong=next;
        wrong[Json::json_pointer(key)]=std::move(value);
        reject(wrong);
    };
    change("/code","8035");
    change("/room/runtimeGeneration","other");
    change("/room/playerCount",3u);
    change("/room/phase","lobby");
    change("/room/restartFrom",6u);
    change("/room/restartFrom",7.0);
    change("/room/startSerial",9u);
    change("/room/seats/1/clientId","other");
    change("/room/seats/0/clientId","other");
    change("/room/seats/0/clientId","guest");
    change("/start/serial",7u);
    change("/start/serial",9u);
    change("/start",nullptr);
    if (spectator) change("/room/spectators",Json::array());
    auto missing=next;
    missing["room"].erase("restartFrom");
    reject(missing);
    Require(state.Countdown());
    Require(state.Observe(next) && state.Serial()==8 && !state.Countdown());
    Require(!state.Observe(next) && !state.Observe(current) && state.Serial()==8);
    Require(!state.Countdown());
    Require(state.Observe(Snapshot(9)) && state.Serial()==9);
}
}

int main() {
    Test(false);
    Test(true);
    constexpr unsigned max=std::numeric_limits<unsigned>::max();
    RoomRestart last("8034","test-runtime","guest",max,2,1,false);
    Require(!last.Observe(Snapshot(max)) && !last.Observe(Snapshot(0)) && last.Serial()==max);
}
