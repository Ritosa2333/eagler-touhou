#pragma once
#include <eagler/io/NativeRuntime.hpp>
#include <nlohmann/json.hpp>
#include <stdexcept>
#include <string_view>
#include <vector>

namespace eagler::netplay {
struct LauncherRoom {
    std::vector<std::uint32_t> setup;
    std::string relay,spectator;
    std::string client;
    std::uint32_t serial=0,spectator_count=0;
};

namespace launcher_detail {
using Json=nlohmann::json;

inline void require(bool ok){
    if(!ok)throw std::runtime_error("Invalid launcher room");
}

inline std::uint32_t word(const Json& value){
    require(value.is_number_unsigned()&&value.get<std::uint64_t>()<=UINT32_MAX);
    return value.get<std::uint32_t>();
}

// Flutter supplies the endpoint and the room fields separately. The session
// identity must describe the same run and seat that the relay will receive.
template<class Setup>
void check_endpoint(std::string_view url,const std::string& room,const LauncherRoom& launch,
                    const Setup& setup,const std::string& generation){
    require(url.rfind("ws://",0)==0||url.rfind("wss://",0)==0);
    const auto host=url.find("://")+3;
    const auto end=url.find_first_of("/?",host);
    require(end>host&&url.substr(host,end-host).find('@')==url.npos);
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
        else if(key=="players")match(4,std::to_string(setup.player_count));
        else if(key=="runtimeGeneration")match(8,generation);
        else if(key=="player"){require(launch.spectator.empty());match(16,std::to_string(setup.local_player));}
        else if(key=="spectator"){require(!launch.spectator.empty());match(16,launch.spectator);}
        if(split==query.npos)break;
        query.remove_prefix(split+1);
    }
    require(seen==31);
}
}

template<class Setup,class Configure>
LauncherRoom ParseLauncherRoom(std::string_view line,const io::NativeRuntime& installed,
                               const std::string& product,Configure configure)try{
    using namespace launcher_detail;
    const auto launch=Json::parse(line);
    const auto& room=launch.at("room");
    if(room.at("runtimeGeneration")!=installed.runtimeGeneration)
        throw std::runtime_error("Room requires the prepared Runtime generation");
    const auto code=launch.at("code").get<std::string>();
    require(code.size()>=4&&code.size()<=8&&code.find_first_not_of("0123456789")==code.npos);
    LauncherRoom result;
    result.serial=word(launch.at("run"));
    result.spectator_count=word(room.value("spectatorCount",Json(0u)));
    result.client=launch.at("client").get<std::string>();
    require(result.serial&&result.client.size()>=8&&result.client.size()<=64&&
        result.client.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")==result.client.npos);
    if(launch.at("spectator").get<bool>())result.spectator=result.client;
    const auto& seats=room.at("seats");
    require(seats.is_array()&&(seats.size()==2||seats.size()==3));
    Setup setup;
    configure(setup,room);
    setup.player_count=static_cast<std::uint32_t>(seats.size());
    setup.local_player=word(launch.at("seat"));
    require(result.spectator.empty()||setup.local_player==0);
    for(unsigned i=0;i<seats.size();++i)setup.selections[i]=word(seats[i].at("loadout"));
    setup.difficulty=word(room.at("difficulty"));
    setup.seed=std::stoul(code)&0xffffu;
    const auto name=product+"-"+code;
    const auto id=eagler::io::RoomSessionIdentity(product+":"+name+":"+std::to_string(result.serial));
    setup.session_id=id[0]|(std::uint64_t(id[1])<<32);
    setup.mode=word(room.at("adonisMode"));
    setup.automatic=room.value("inputDelayAuto",false);
    setup.requested_delay=setup.input_delay=word(room.value("inputDelay",Json(0u)));
    setup.prediction_reserve=word(room.value("predictionReserve",Json(2u)));
    setup.challenge=room.value("challengeMode",false);
    setup.keep_bullets_on_miss=room.value("challengeKeepBullets",false);
    setup.build=installed.build;
    require(setup.valid());
    result.relay=launch.at("gameplay").get<std::string>();
    check_endpoint(result.relay,name,result,setup,installed.runtimeGeneration);
    const auto encoded=EncodeSessionSetup(setup);
    result.setup.assign(encoded.begin(),encoded.end());
    return result;
}catch(const launcher_detail::Json::exception&){
    // A parse error can include parts of the private launch payload.
    throw std::runtime_error("Malformed launcher room");
}
}
