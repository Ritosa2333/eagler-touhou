#include "LauncherRoomProtocol.hpp"

#include <nlohmann/json.hpp>
#include <stdexcept>

namespace eagler::netplay {
namespace launcher_detail {
using Json=nlohmann::json;

inline void require(bool ok){
    if(!ok)throw std::runtime_error("Invalid launcher room");
}

// Flutter supplies the endpoint and the room fields separately. The session
// identity must describe the same run and seat that the relay will receive.
void check_endpoint(std::string_view url,const std::string& room,const LauncherRoom& launch,
                    unsigned players, unsigned seat, std::string_view generation){
    require(url.rfind("ws://",0)==0||url.rfind("wss://",0)==0);
    const auto host=url.find("://")+3;
    const auto end=url.find_first_of("/?",host);
    require(host < url.size() && end>host&&url.substr(host,end-host).find('@')==url.npos);
    require(url.find_first_of("# \r\n\t")==url.npos&&url.find('\0')==url.npos);
    const auto start=url.find('?');
    require(start!=url.npos);
    auto query=url.substr(start+1);
    unsigned seen=0;
    while(!query.empty()){
        const auto split=query.find('&');
        const auto item=query.substr(0,split);
        const auto eq=item.find('=');
        const auto key=item.substr(0,eq);
        const auto value=eq==item.npos?std::string_view{}:item.substr(eq+1);
        auto match=[&](unsigned bit,std::string_view expected){
            require(!(seen&bit)&&value==expected);
            seen|=bit;
        };
        if(key=="room")match(1,room);
        else if(key=="run")match(2,std::to_string(launch.serial));
        else if(key=="players")match(4,std::to_string(players));
        else if(key=="runtimeGeneration")match(8,generation);
        else if(key=="player"){require(launch.spectator.empty());match(16,std::to_string(seat));}
        else if(key=="spectator"){require(!launch.spectator.empty());match(16,launch.spectator);}
        if(split==query.npos)break;
        query.remove_prefix(split+1);
    }
    require(seen==31);
}
}

std::uint32_t LauncherRoomWord(const nlohmann::json& value) {
    launcher_detail::require(value.is_number_unsigned() && value.get<std::uint64_t>() <= UINT32_MAX);
    return value.get<std::uint32_t>();
}

LauncherRoom ParseLauncherRoom(const nlohmann::json& launch, std::string_view generation,
                               std::string_view product) try {
    using namespace launcher_detail;
    const auto& room = launch.at("room");
    if (room.at("runtimeGeneration").get_ref<const std::string&>() != generation)
        throw std::runtime_error("Room requires the prepared Runtime generation");
    LauncherRoom result;
    result.code = launch.at("code").get<std::string>();
    require(result.code.size() >= 4 && result.code.size() <= 8 &&
            result.code.find_first_not_of("0123456789") == result.code.npos);
    result.serial = LauncherRoomWord(launch.at("run"));
    result.spectator_count = LauncherRoomWord(room.value("spectatorCount", Json(0u)));
    result.client = launch.at("client").get<std::string>();
    require(result.serial && result.client.size() >= 8 && result.client.size() <= 64 &&
            result.client.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_") == result.client.npos);
    if (launch.at("spectator").get<bool>()) result.spectator = result.client;
    const auto& seats = room.at("seats");
    require(seats.is_array() && (seats.size() == 2 || seats.size() == 3));
    result.player_count = static_cast<std::uint32_t>(seats.size());
    result.seat = LauncherRoomWord(launch.at("seat"));
    require(result.seat < result.player_count && (result.spectator.empty() || result.seat == 0));
    result.relay = launch.at("gameplay").get<std::string>();
    check_endpoint(result.relay, std::string(product) + "-" + result.code,
                   result, result.player_count, result.seat, generation);
    return result;
} catch (const launcher_detail::Json::exception&) {
    throw std::runtime_error("Malformed launcher room");
}
}
