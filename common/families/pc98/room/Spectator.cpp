#include "Spectator.hpp"
#include <nlohmann/json.hpp>
#include <zlib.h>
#include <algorithm>
#include <stdexcept>
#include <string_view>

namespace eagler::pc98 {
namespace {
using Json=nlohmann::json;
using Bytes=std::vector<std::uint8_t>;
constexpr unsigned maxFrames=216000;

Bytes Packet(unsigned kind,unsigned players,unsigned first,unsigned count,const std::string& body={}) {
    // services/relay/src/pc98-spectator.mjs consumes the existing P98S lane.
    Bytes bytes{'P','9','8','S',1,std::uint8_t(kind),std::uint8_t(players),0};
    for (auto word:{first,count}) for (int j=0;j<32;j+=8) bytes.push_back(std::uint8_t(word>>j));
    if (kind==2) {
        z_stream stream{};
        if (deflateInit2(&stream,Z_BEST_SPEED,Z_DEFLATED,15+16,8,Z_DEFAULT_STRATEGY)!=Z_OK)
            throw std::runtime_error("Cannot initialize PC-98 spectator compression");
        bytes.resize(16383);
        stream.next_in=reinterpret_cast<Bytef*>(const_cast<char*>(body.data()));
        stream.avail_in=static_cast<uInt>(body.size());
        stream.next_out=bytes.data()+16;
        stream.avail_out=static_cast<uInt>(bytes.size()-16);
        const int status=deflate(&stream,Z_FINISH);
        const auto size=stream.total_out;
        deflateEnd(&stream);
        if (status!=Z_STREAM_END) throw std::runtime_error("PC-98 spectator batch too large");
        bytes.resize(16+size);
    } else bytes.insert(bytes.end(),body.begin(),body.end());
    return bytes;
}

Json DecodeRows(const Bytes& bytes) {
    std::array<Bytef,16384> plain{};
    z_stream stream{};
    stream.next_in=const_cast<Bytef*>(bytes.data()+16);
    stream.avail_in=static_cast<uInt>(bytes.size()-16);
    stream.next_out=plain.data();
    stream.avail_out=static_cast<uInt>(plain.size());
    if (inflateInit2(&stream,15+16)!=Z_OK) throw std::runtime_error("Cannot read PC-98 spectator data");
    const auto result=inflate(&stream,Z_FINISH);
    const auto size=stream.total_out;
    const auto remaining=stream.avail_in;
    inflateEnd(&stream);
    if (result!=Z_STREAM_END || remaining) throw std::runtime_error("Invalid PC-98 spectator data");
    return Json::parse(plain.begin(),plain.begin()+size);
}
}

void Spectator::Queue(const RoomFrame& frame) {
    if (ended_) return;
    if (frame.frame!=offset_+rows_.size() || frame.frame>=maxFrames || rows_.size()>=3600) {
        ended_=true;
        rows_.clear();
        return;
    }
    rows_.push_back(frame);
}

void Spectator::Publish(Netplay::NativeStagePeerTransport& transport,unsigned players,bool finish) {
    if (ended_ || transport.SpectatorState()!=1) return;
    const auto send=[&](const Bytes& packet){ return transport.SendSpectator(packet.data(),packet.size()); };
    if (!started_) {
        if (!send(Packet(1,players,0,0,header_))) return;
        started_=true;
    }
    if (!rows_.empty() && (finish || rows_.size()>=4)) {
        const auto count=std::min<unsigned>(60,unsigned(rows_.size()));
        Json batch=Json::array();
        for (unsigned i=0;i<count;++i) batch.push_back(std::vector<std::uint64_t>(rows_[i].inputs.begin(),rows_[i].inputs.begin()+players));
        if (!send(Packet(2,players,offset_,count,batch.dump()))) return;
        offset_+=count;
        rows_.erase(rows_.begin(),rows_.begin()+count);
    }
    if (finish && rows_.empty() && send(Packet(3,players,offset_,0))) ended_=true;
}

void Spectator::Join(const std::string& url,const std::string& client) {
    std::string_view query=url;
    const auto mark=query.find('?');
    if (mark==query.npos) throw std::runtime_error("Missing spectator endpoint");
    std::string result(query.substr(0,mark));
    result+="?spectator="+client;
    query.remove_prefix(mark+1);
    while (!query.empty()) {
        const auto end=query.find('&');
        const auto item=query.substr(0,end),key=item.substr(0,item.find('='));
        if (!item.empty() && key!="player" && key!="signal" && key!="spectator") {
            result+='&';
            result+=item;
        }
        if (end==query.npos) break;
        query.remove_prefix(end+1);
    }
    viewer_=std::make_unique<Netplay::NativeRoomSocket>(result);
}

void Spectator::Receive(const Bytes& bytes) {
    const auto invalid=[] { throw std::runtime_error("Inconsistent PC-98 spectator history"); };
    if (bytes.size()<16 || bytes.size()>16384 ||
        std::string_view(reinterpret_cast<const char*>(bytes.data()),4)!="P98S" ||
        bytes[4]!=1 || bytes[7]) invalid();
    auto word=[&](int at) {
        unsigned value=0;
        for (int i=0;i<4;++i) value|=unsigned(bytes[at+i])<<(8*i);
        return value;
    };
    const unsigned first=word(8),count=word(12);
    if (first!=offset_+rows_.size()) invalid();
    switch (bytes[5]) {
    case 1:
        if (started_ || first || count || std::string(bytes.begin()+16,bytes.end())!=header_) invalid();
        started_=true;
        break;
    case 2: {
        if (!started_ || ended_ || !count || count>60 || first+count>maxFrames) invalid();
        const auto batch=DecodeRows(bytes);
        if (!batch.is_array() || batch.size()!=count) invalid();
        for (const auto& values:batch) {
            if (!values.is_array() || values.size()!=bytes[6]) invalid();
            RoomFrame frame{offset_+unsigned(rows_.size())};
            unsigned seat=0;
            for (const auto& value:values) {
                if (!value.is_number_unsigned() || value.get<std::uint64_t>()>=(1ull<<45)) invalid();
                frame.inputs[seat++]=value.get<std::uint64_t>();
            }
            rows_.push_back(frame);
        }
        break;
    }
    case 3: case 5:
        if (!started_ || count || bytes.size()!=16) invalid();
        if (bytes[5]==3) ended_=true;
        else live_=true;
        break;
    default: invalid();
    }
}

bool Spectator::Watch(RoomGame& game,unsigned players) {
    for (int i=0;i<32;++i) {
        const auto message=viewer_->Receive();
        if (!message) break;
        auto* bytes=std::get_if<Netplay::NativeRoomSocket::Binary>(&*message);
        if (!bytes) continue;
        const auto* data=reinterpret_cast<const std::uint8_t*>(bytes->data());
        if (bytes->size()<16 || data[6]!=players) throw std::runtime_error("Wrong spectator player count");
        Receive(Bytes(data,data+bytes->size()));
    }
    // Catch-up never plays a backlog of old audio or mutates a save file.
    unsigned budget=rows_.size()>16?8:1;
    while ((live_ || ended_) && !rows_.empty() && budget--) {
        auto frame=rows_.front();
        rows_.pop_front();
        const bool audible=rows_.size()<8 && budget==0;
        game.CatchUp(!audible);
        if (!game.Step(frame,false,false)) return false;
        game.Publish(frame,audible);
        ++offset_;
    }
    return !(viewer_->IsClosed() || ended_) || !rows_.empty();
}
}
