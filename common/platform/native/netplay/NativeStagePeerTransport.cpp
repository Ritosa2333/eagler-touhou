#include <eagler/netplay/NativeStagePeerTransport.hpp>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <array>
#include <charconv>
#include <cstdio>
#include <cstring>
#include <exception>
#include <thread>
#include <utility>
#include <variant>

namespace Netplay {
namespace {
using Json=nlohmann::json;
using Bytes=std::vector<std::uint8_t>;
constexpr std::size_t queueBudget=16*1024*1024, maxReplay=8*1024*1024, chunk=32768;
constexpr std::size_t replayHeader=20;
constexpr std::size_t maxStageBuffered=65536;
constexpr std::uint8_t stageStop[]{0xe8,'S','T','O','P',1};
using Query=std::initializer_list<std::pair<std::string_view,std::string_view>>;

std::string withQuery(std::string_view url,Query parameters){
    const auto mark=url.find('?');
    std::string result(url.substr(0,mark));
    std::string_view remaining=mark==url.npos?std::string_view{}:url.substr(mark+1);
    const auto append=[&](std::string_view item){result+=result.find('?')==result.npos?'?':'&';result+=item;};
    while(!remaining.empty()){
        const auto end=remaining.find('&');
        const auto item=remaining.substr(0,end), key=item.substr(0,item.find('='));
        if(!item.empty()&&std::none_of(parameters.begin(),parameters.end(),[&](const auto& field){return key==field.first;}))
            append(item);
        if(end==remaining.npos)break;
        remaining.remove_prefix(end+1);
    }
    for(const auto& [key,value]:parameters)if(!value.empty()){
        append(key);
        result+='=';
        result+=value;
    }
    return result;
}
bool validUrl(const char* url){
    return url&&(std::strncmp(url,"ws://",5)==0||std::strncmp(url,"wss://",6)==0)&&!std::strchr(url,'#');
}
std::uint32_t readWord(const std::uint8_t* data){
    std::uint32_t result=0;
    for(unsigned i=0;i<4;++i)result|=std::uint32_t(data[i])<<(i*8);
    return result;
}
void writeWord(std::uint8_t* data,std::uint32_t value){
    for(unsigned i=0;i<4;++i)data[i]=std::uint8_t(value>>(i*8));
}
}

NativeStagePeerTransport::NativeStagePeerTransport(std::string tag, RoomCapabilities capabilities)
    :capabilities_(capabilities),tag_(std::move(tag)){}
NativeStagePeerTransport::~NativeStagePeerTransport(){Close();}

bool NativeStagePeerTransport::Connect(const char* relay,std::uint8_t seat,std::uint8_t count,bool stageHistory){
    return Connect(relay,seat,count,stageHistory,capabilities_);
}

bool NativeStagePeerTransport::Connect(const char* relay,std::uint8_t seat,std::uint8_t count,bool stageHistory,
                                       RoomCapabilities capabilities){
    Close();
    if(!validUrl(relay)||count<2||count>3||seat>=count)return false;
    const auto player=std::to_string(seat),players=std::to_string(count);
    url_=withQuery(relay,{{"signal",{}},{"spectator",{}},{"player",player},{"players",players}});
    history_=stageHistory&&seat==0;
    try{
        peer_.Connect(withQuery(url_,{{"signal","1"}}),tag_,seat,count,false,{},capabilities);
        if(history_)OpenSocket();
        return true;
    }catch(const std::exception& e){
        Close();
        error_=e.what();
        return false;
    }
}

bool NativeStagePeerTransport::ConnectSpectator(const char* relay,const char* viewer,std::uint8_t count,bool stageHistory){
    Close();
    if(!validUrl(relay)||!viewer||!*viewer||count<2||count>3||!stageHistory)return false;
    const auto players=std::to_string(count);
    viewer_=true;
    url_=withQuery(relay,{{"signal",{}},{"player",{}},{"spectator",viewer},{"players",players}});
    return OpenSocket();
}

bool NativeStagePeerTransport::OpenSocket(){
    try{
        socket_=std::make_unique<NativeRoomSocket>(url_);
        if(!viewer_)
            sender_=std::make_unique<NativeSpectatorSender>(*socket_);
        return true;
    }catch(const std::exception& e){
        socket_.reset();
        if(viewer_)error_=e.what();
        return false;
    }
}

void NativeStagePeerTransport::DrainSpectator(){
    if(!std::exchange(gracefulStop_,false))return;
    const auto deadline=Clock::now()+std::chrono::seconds(15);
    const auto pending=[this]{
        return HasPendingSpectatorReplay()||(socket_&&socket_->BufferedAmount()!=0);
    };
    try{
        while(pending()){
            if(!socket_||!socket_->IsOpen()||Clock::now()>=deadline)break;
            Pump();
            if(pending())std::this_thread::sleep_for(std::chrono::milliseconds(1));
        }
    }catch(const std::exception& error){
        std::fprintf(stderr,"%s spectator flush failed: %s\n",tag_.c_str(),error.what());
    }
}

void NativeStagePeerTransport::Close(){
    DrainSpectator();
    sender_.reset();
    peer_.Close();
    socket_.reset();
    url_.clear();
    error_.clear();
    viewer_=history_=stopped_=pending_=sharedReplay_=gracefulStop_=false;
    session_={};
    replay_={};
    queue_.clear();
    queued_=retries_=0;
    retryAt_={};
}

void NativeStagePeerTransport::ReleaseRelayPresence(){
    if(viewer_)return;
    DrainSpectator();
    if(sender_){
        sender_.reset();
        stopped_=true;
    }
    peer_.ReleaseRelayPresence();
    if(socket_)socket_->Close();
}

void NativeStagePeerTransport::SetAdaptiveRouteActive(bool active){peer_.SetAdaptiveRouteActive(active);}

void NativeStagePeerTransport::Pump(){
    if(!viewer_){
        peer_.Pump();
        if(!replay_.bytes.empty()&&Clock::now()>=replay_.deadline)replay_={};
        if(sender_&&sender_->Failed()){
            stopped_=true;
            replay_={};
            return;
        }
    }
    if(viewer_&&!error_.empty())return;
    if(!socket_)return;
    if(socket_->IsClosed()&&viewer_){
        const auto now=Clock::now();
        if(retryAt_==Clock::time_point{})retryAt_=now+std::chrono::milliseconds(200u<<std::min(retries_,3u));
        if(now<retryAt_)return;
        retryAt_={};
        if(++retries_>5){error_="Spectator relay disconnected";return;}
        OpenSocket();
        return;
    }
    if(!socket_->IsOpen())return;
    try{
        if(viewer_){
            for(unsigned i=0;i<128&&error_.empty();++i){
                auto message=socket_->Receive();
                if(!message)break;
                if(auto* raw=std::get_if<Netplay::NativeRoomSocket::Binary>(&*message))
                    ReceiveBinary(reinterpret_cast<const std::uint8_t*>(raw->data()),raw->size());
                else if(auto* text=std::get_if<std::string>(&*message))ReceiveSession(*text);
            }
        }else{
            for(unsigned i=0;i<16&&socket_->Receive();++i){}
            if(FlushSession())FlushReplay();
        }
    }catch(const std::exception& e){
        if(viewer_)error_=e.what();
        else stopped_=true;
    }
}

bool NativeStagePeerTransport::IsOpen() const{return viewer_?socket_&&socket_->IsOpen():peer_.IsOpen();}
bool NativeStagePeerTransport::Failed() const{return viewer_?!error_.empty():peer_.Failed();}
bool NativeStagePeerTransport::Recovering() const{return viewer_?!Failed()&&!IsOpen():peer_.Recovering();}
bool NativeStagePeerTransport::Disconnected() const{return viewer_?Failed():peer_.Disconnected();}
bool NativeStagePeerTransport::SendTo(std::uint8_t n,const std::uint8_t* b,std::size_t s){return !viewer_&&peer_.SendTo(n,b,s);}
bool NativeStagePeerTransport::SendRepairTo(std::uint8_t n,const std::uint8_t* b,std::size_t s){return !viewer_&&peer_.SendRepairTo(n,b,s);}
bool NativeStagePeerTransport::SendControl(const std::uint8_t* b,std::size_t s){return !viewer_&&peer_.SendControl(b,s);}
std::size_t NativeStagePeerTransport::BufferedAmount() const{return viewer_?0:peer_.BufferedAmount();}
const std::string& NativeStagePeerTransport::LastError() const{return !error_.empty()?error_:peer_.LastError();}
const char* NativeStagePeerTransport::Mode() const{return viewer_?"spectator":"rtc";}

bool NativeStagePeerTransport::Poll(Bytes* packet){
    if(!viewer_)return peer_.Poll(packet);
    if(!packet||queue_.empty())return false;
    *packet=std::move(queue_.front());
    queued_-=packet->size();
    queue_.pop_front();
    return true;
}

void NativeStagePeerTransport::BeginSpectatorSession(std::uint64_t session,std::uint32_t seed){
    if(!history_||!session||seed>65535||(session_.identity==session&&session_.seed==seed))return;
    session_={session,seed,session_.identity?session_.generation+1:0};
    stopped_=gracefulStop_=false;
    pending_=true;
    sharedReplay_=false;
    replay_={};
}

bool NativeStagePeerTransport::TakeSpectatorSession(std::uint64_t* session,std::uint32_t* seed){
    if(!viewer_||!pending_||!session||!seed)return false;
    *session=session_.identity;
    *seed=session_.seed;
    pending_=false;
    return true;
}

bool NativeStagePeerTransport::FlushSession(){
    if(!pending_)return true;
    if(!socket_||!socket_->IsOpen()||!sender_)return false;
    char id[17];
    std::snprintf(id,sizeof(id),"%016llx",static_cast<unsigned long long>(session_.identity));
    auto message=Json{{"type","spectator-session"},{"session",id},{"seed",session_.seed},{"generation",session_.generation}}.dump();
    if(!sender_->Enqueue(std::move(message)))return false;
    pending_=false;
    return true;
}

bool NativeStagePeerTransport::SendStageWire(Bytes wire,bool terminal){
    return socket_&&socket_->IsOpen()&&sender_&&sender_->Enqueue(std::move(wire),terminal);
}

bool NativeStagePeerTransport::SendSpectator(const std::uint8_t* data,std::size_t size){
    if(!history_||stopped_||!data||!size||size>=queueBudget||SpectatorState()!=1)return false;
    const auto buffered=socket_->BufferedAmount();
    if(buffered&&(buffered>=maxStageBuffered||size>=maxStageBuffered-buffered))return false;
    try{if(!FlushSession())return false;}catch(const std::exception&){return false;}
    Bytes wire(size+1,0xe8);
    std::memcpy(wire.data()+1,data,size);
    return SendStageWire(std::move(wire));
}

void NativeStagePeerTransport::StopSpectators(bool graceful){
    if(!history_||stopped_)return;
    stopped_=true;
    gracefulStop_=graceful;
    SendStageWire(Bytes(std::begin(stageStop),std::end(stageStop)),true);
}

int NativeStagePeerTransport::SpectatorState() const{
    if(stopped_||!socket_||socket_->IsClosed()||(sender_&&sender_->Failed()))return -1;
    return socket_->IsOpen()?1:0;
}

void NativeStagePeerTransport::ShareSpectatorReplay(const std::uint8_t* bytes,std::size_t size,bool extended){
    if(!history_||!session_.identity||!bytes||!size||size>maxReplay||sharedReplay_)return;
    sharedReplay_=true;
    replay_={Bytes(bytes,bytes+size),0,extended,Clock::now()+std::chrono::seconds(15)};
}

bool NativeStagePeerTransport::HasPendingSpectatorReplay() const{
    return !replay_.bytes.empty()||(sender_&&sender_->Pending());
}

void NativeStagePeerTransport::FlushReplay(){
    if(replay_.bytes.empty()||!session_.identity)return;
    if(socket_->BufferedAmount()>chunk)return;
    const auto count=std::min(chunk,replay_.bytes.size()-replay_.offset);
    Bytes wire(replayHeader+count);
    wire[0]=0xe9;
    wire[1]=1;
    wire[2]=replay_.extended;
    writeWord(wire.data()+4,std::uint32_t(session_.identity));
    writeWord(wire.data()+8,std::uint32_t(session_.identity>>32));
    writeWord(wire.data()+12,std::uint32_t(replay_.bytes.size()));
    writeWord(wire.data()+16,std::uint32_t(replay_.offset));
    std::memcpy(wire.data()+replayHeader,replay_.bytes.data()+replay_.offset,count);
    if(!SendStageWire(std::move(wire)))return;
    replay_.offset+=count;
    if(replay_.offset==replay_.bytes.size())replay_={};
}

void NativeStagePeerTransport::ReceiveSession(const std::string& message){
    if(message.size()>1024)return;
    const auto value=Json::parse(message,nullptr,false);
    if(!value.is_object()||!value.contains("type")||value["type"]!="spectator-session"||
        !value.contains("session")||!value["session"].is_string()||!value.contains("seed")||
        !value["seed"].is_number_unsigned()||!value.contains("generation")||!value["generation"].is_number_unsigned())return;
    const auto id=value["session"].get<std::string>();
    const auto seed=value["seed"].get<std::uint64_t>(),generation=value["generation"].get<std::uint64_t>();
    if(id.size()!=16||id.find_first_not_of("0123456789abcdef")!=id.npos||seed>65535||generation>UINT32_MAX)return;
    std::uint64_t identity=0;
    const auto parsed=std::from_chars(id.data(),id.data()+id.size(),identity,16);
    if(parsed.ec!=std::errc{}||!identity)return;
    session_={identity,std::uint32_t(seed),std::uint32_t(generation)};
    queue_.clear();
    queued_=retries_=0;
    pending_=true;
    replay_={};
    sharedReplay_=false;
}

void NativeStagePeerTransport::ReceiveBinary(const std::uint8_t* data,std::size_t size){
    if(!size||!session_.identity)return;
    if(data[0]==0xe9){
        if(size<=replayHeader||size>replayHeader+chunk||data[1]!=1||data[2]>1||data[3]||sharedReplay_)return;
        const auto identity=std::uint64_t(readWord(data+4))|(std::uint64_t(readWord(data+8))<<32);
        const auto total=readWord(data+12),offset=readWord(data+16);
        const auto count=size-replayHeader;
        if(identity!=session_.identity||!total||total>maxReplay||offset>total||count>total-offset)return;
        if(replay_.bytes.empty()&&!offset)replay_={Bytes(total),0,data[2]!=0,{}};
        if(replay_.bytes.size()!=total||replay_.offset!=offset||replay_.extended!=(data[2]!=0))return;
        std::memcpy(replay_.bytes.data()+offset,data+replayHeader,count);
        replay_.offset+=count;
        return;
    }
    if(size>queueBudget-queued_||queue_.size()>=131072){
        error_="Spectator fell too far behind";
        return;
    }
    queue_.emplace_back(data,data+size);
    queued_+=size;
}

bool NativeStagePeerTransport::TakeSpectatorReplay(Bytes& bytes){
    if(!viewer_||sharedReplay_||replay_.bytes.empty()||replay_.offset!=replay_.bytes.size())return false;
    bytes=std::move(replay_.bytes);
    sharedReplay_=true;
    return true;
}
}
