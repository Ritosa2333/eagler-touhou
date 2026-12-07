#include "Rules.generated.hpp"
#include "Spectator.hpp"
#include <eagler/netplay/BrowserPeerTransport.hpp>
#include <eagler/netplay/AdonisConnection.hpp>
#include <eagler/netplay/SessionChannel.hpp>
#include <emscripten.h>

namespace {
using namespace Netplay;
BrowserPeerTransport transport;
kaikeidou::multiplayer::SpectatorBridge spectators(transport);
AdonisConnection calibration(transport);
SessionChannel channel(calibration);
SessionGate gate;
RollbackCore inputs;
SessionConfig session;
std::array<std::uint32_t,16> config{},status{};
std::array<std::uint32_t,9> decisions{},confirmed_inputs{};
std::array<std::uint32_t,3> capture_words{};
FrameDecision prepared;
char relay_url[2048]{};
std::array<std::uint8_t,4096> spectator_header{};
std::array<char,256> spectator_text{};
std::array<unsigned,14> spectator_status{};
std::string error;
unsigned mode=0,delay=0,captured=0;
bool connected=false,viewer=false,finishing=false,spectators_finished=false,relay_released=false;
unsigned terminal_frame=Netplay::INVALID_FRAME;
std::uint64_t clock_us=0;
template<class F>int checked(F action){
    return action()?0:-1;
}
bool require(bool okay,const char* message){if(!okay)error=message;return okay;}
bool channelResult(bool okay){if(!okay)error=channel.ErrorText();return okay;}
bool configure(unsigned selected){
    delay=selected;auto agreed=session;agreed.gameplayAbi=AdonisGameplayAbi(session.gameplayAbi,AdonisMode(mode),delay);
    if(!require(gate.Reset(agreed),"联机开局参数无效"))return false;CoreConfig c;c.sessionId=session.sessionId;c.playerCount=session.playerCount;c.localPlayer=session.localPlayer;
    c.inputDelay=delay;c.maxRollbackFrames=kaikeidou::multiplayer::rules::RollbackFrames;c.allowPrediction=mode==0;c.predictableButtons=15|16|64;c.directionButtons=15;c.prediction=InputPrediction::ConfirmedHold;c.predictAnalog=true;
    if(!require(inputs.Reset(c),"联机输入参数无效"))return false;SessionChannelConfig policy;policy.inputResendMs=16;policy.adonisPhase=mode==1;policy.retryEarlyReady=true;
    return channelResult(channel.BeginSession(agreed,clock_us/1000,policy));
}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE const char* thkkd_net_error(){return error.c_str();}
EMSCRIPTEN_KEEPALIVE char* thkkd_net_url(){return relay_url;}
EMSCRIPTEN_KEEPALIVE std::uint32_t* thkkd_net_config(){return config.data();}
EMSCRIPTEN_KEEPALIVE void thkkd_net_close(){transport.Close();channel.Clear();calibration.Clear();gate.Clear();inputs.Clear();spectators.Clear();connected=viewer=finishing=spectators_finished=relay_released=false;terminal_frame=Netplay::INVALID_FRAME;captured=0;error.clear();}
EMSCRIPTEN_KEEPALIVE int thkkd_net_connect(double now){return checked([&]{
    thkkd_net_close();clock_us=std::uint64_t(now);session={};session.sessionId=std::uint64_t(config[0])|(std::uint64_t(config[1])<<32);session.seed=config[2];session.gameplayAbi=config[3];session.gameId=0x4b4b44;
    if(!require(config[4]>=2&&config[4]<=3&&config[5]<config[4]&&config[6]<=1&&config[7]<=9,"联机会话参数无效"))return false;
    session.playerCount=std::uint8_t(config[4]);session.localPlayer=std::uint8_t(config[5]);mode=config[6];delay=config[7];
    if(!require(transport.Connect(relay_url,session.localPlayer,session.playerCount,true),"联机通道创建失败"))return false;connected=true;
    if(mode==1)calibration.Prepare(session,AdonisMode::Delay,config[8]!=0,delay,2);else return configure(delay);return true;
});}
EMSCRIPTEN_KEEPALIVE int thkkd_net_pump(double now){return checked([&]{
    if(!require(connected,"联机会话尚未连接"))return false;clock_us=std::uint64_t(now);
    if(viewer){if(spectators.Pump())return true;error=spectators.Error();return false;}
    if(finishing){
        spectators.Publish(inputs.ConfirmedThroughAllRemotes(),inputs.LastSimulatedFrame());
        if(!transport.Failed()&&!transport.Disconnected()){
            channel.Pump(gate,inputs,clock_us/1000,false);
            if(channel.Active()){channel.FlushRetirementFence(inputs,terminal_frame,clock_us/1000);if(channel.CanRetire(inputs,terminal_frame))channel.Retire(inputs,terminal_frame,clock_us/1000);}
            if(!relay_released&&!channel.Active()&&(session.localPlayer!=0||spectators_finished)){transport.ReleaseRelayPresence();relay_released=true;}
        }return true;
    }
    if(!require(!transport.Failed(),transport.LastError().c_str()))return false;
    if(transport.Disconnected())return channelResult(channel.Pump(gate,inputs,clock_us/1000,false));
    if(!calibration.Pump(clock_us,true)){error=calibration.Error();return false;}
    if(calibration.NeedsApply()){const auto choice=calibration.Startup().Selected();if(!require(choice.prediction==0&&choice.delay<=9,"纯延迟测量结果无效")||!configure(choice.delay))return false;calibration.Applied();}
    if(!calibration.Waiting()&&!channelResult(channel.Pump(gate,inputs,clock_us/1000,captured!=0)))return false;
    spectators.Publish(inputs.ConfirmedThroughAllRemotes(),inputs.LastSimulatedFrame());return true;
});}
EMSCRIPTEN_KEEPALIVE const std::uint32_t* thkkd_net_status(){
    status={};status[0]=connected&&!calibration.Waiting()&&gate.CanStart();status[1]=delay;status[2]=inputs.LastSimulatedFrame();status[3]=inputs.ConfirmedThroughAllRemotes();status[4]=inputs.RollbackFrame();status[5]=captured;
    status[6]=channel.PacketsSent();status[7]=channel.PacketsReceived();status[8]=channel.RepairsSent();status[9]=mode;status[10]=unsigned(calibration.Waiting());status[11]=finishing;status[12]=finishing&&!channel.Active();status[13]=transport.Disconnected()||transport.Failed();return status.data();
}
EMSCRIPTEN_KEEPALIVE const std::uint32_t* thkkd_net_calibration(){return calibration.Status();}
EMSCRIPTEN_KEEPALIVE const char* thkkd_net_route(){return transport.Mode();}
EMSCRIPTEN_KEEPALIVE double thkkd_net_interval(){return channel.IntervalScale();}
EMSCRIPTEN_KEEPALIVE double thkkd_net_phase_delay(){return channel.TakeAdonisDelayMs();}
EMSCRIPTEN_KEEPALIVE int thkkd_net_capture(unsigned frame,unsigned buttons){return checked([&]{
    if(!require(gate.CanStart()&&!calibration.Waiting()&&frame==captured&&buttons<1024,"本机席位输入采样顺序无效"))return false;
    if(!require(inputs.ScheduleLocalInput(frame,std::uint16_t(buttons)),"本机席位输入保存失败"))return false;++captured;return channelResult(channel.LocalCaptured(inputs,frame,clock_us/1000));
});}
EMSCRIPTEN_KEEPALIVE std::uint32_t* thkkd_net_capture_words(){return capture_words.data();}
EMSCRIPTEN_KEEPALIVE int thkkd_net_capture_input(unsigned frame){return checked([&]{
    if(!require(gate.CanStart()&&!calibration.Waiting()&&frame==captured,"本机席位输入采样顺序无效"))return false;
    const auto input=kaikeidou::multiplayer::unpack_input(capture_words.data());
    if(!require(inputs.ScheduleLocalInput(frame,input),"本机席位输入保存失败"))return false;++captured;return channelResult(channel.LocalCaptured(inputs,frame,clock_us/1000));
});}
EMSCRIPTEN_KEEPALIVE int thkkd_net_prepare(unsigned frame){
    prepared={};std::array<FrameInput,3> exact;if(inputs.HasRollbackRequest()||(!gate.CanStart()&&!(transport.Disconnected()&&inputs.ConfirmedInputs(frame,&exact))))return 0;
    prepared=inputs.PrepareFrame(frame);if(!prepared.canAdvance)return 0;
    for(unsigned i=0;i<session.playerCount;++i){const auto& input=prepared.inputs[i];if(!kaikeidou::multiplayer::valid_input(input)){error="收到无效席位输入";return -1;}kaikeidou::multiplayer::pack_input(input,decisions.data()+i*3);}
    return 1;
}
EMSCRIPTEN_KEEPALIVE const std::uint32_t* thkkd_net_decision(){return decisions.data();}
EMSCRIPTEN_KEEPALIVE int thkkd_net_mark(unsigned frame){return checked([&]{return require(inputs.MarkSimulated(frame,prepared),"联机帧提交顺序无效");});}
EMSCRIPTEN_KEEPALIVE int thkkd_net_rewind(unsigned frame){return checked([&]{return require(inputs.RewindSimulationTo(frame),"联机输入回滚请求无效");});}
EMSCRIPTEN_KEEPALIVE int thkkd_net_confirmed(unsigned frame){
    std::array<FrameInput,3> exact;if(!inputs.ConfirmedInputs(frame,&exact))return 0;for(unsigned i=0;i<session.playerCount;++i)kaikeidou::multiplayer::pack_input(exact[i],confirmed_inputs.data()+i*3);return 1;
}
EMSCRIPTEN_KEEPALIVE const std::uint32_t* thkkd_net_confirmed_inputs(){return confirmed_inputs.data();}
EMSCRIPTEN_KEEPALIVE int thkkd_net_finish(unsigned frame){return checked([&]{std::array<FrameInput,3> exact;if(!require(connected&&!viewer&&!inputs.HasRollbackRequest()&&inputs.LastSimulatedFrame()==frame&&inputs.ConfirmedInputs(frame,&exact),"局末输入尚未完整确认"))return false;terminal_frame=frame;finishing=true;return true;});}
EMSCRIPTEN_KEEPALIVE std::uint8_t* thkkd_sv_buffer(){return spectator_header.data();}
EMSCRIPTEN_KEEPALIVE char* thkkd_sv_text(){return spectator_text.data();}
EMSCRIPTEN_KEEPALIVE int thkkd_sv_begin(unsigned size){return checked([&]{if(!require(size<=spectator_header.size()&&gate.CanStart(),"旁观发布尚未就绪"))return false;if(spectators.BeginPublisher(gate.Config(),spectator_header.data(),size))return true;error=spectators.Error();return false;});}
EMSCRIPTEN_KEEPALIVE int thkkd_sv_record(unsigned frame,unsigned stage,unsigned boss){std::array<FrameInput,3> exact;if(inputs.HasRollbackRequest()||!inputs.ConfirmedInputs(frame,&exact))return -1;return spectators.Record(frame,stage,boss,exact)?1:0;}
EMSCRIPTEN_KEEPALIVE int thkkd_sv_finish(unsigned frame){spectators.Publish(inputs.ConfirmedThroughAllRemotes(),inputs.LastSimulatedFrame());const bool done=spectators.Finish(frame);if(done)spectators_finished=true;return done?1:0;}
EMSCRIPTEN_KEEPALIVE int thkkd_sv_connect(){return checked([&]{
    thkkd_net_close();session={};session.sessionId=std::uint64_t(config[0])|(std::uint64_t(config[1])<<32);session.seed=config[2];session.gameplayAbi=config[3];session.gameId=0x4b4b44;
    if(!require(config[4]>=2&&config[4]<=3,"旁观人数无效"))return false;session.playerCount=std::uint8_t(config[4]);if(!spectators.BeginViewer(relay_url,spectator_text.data(),session)){error=spectators.Error();return false;}connected=viewer=true;return true;
});}
EMSCRIPTEN_KEEPALIVE int thkkd_sv_step(unsigned budget){return checked([&]{if(!require(viewer,"当前不是旁观会话"))return false;if(spectators.Step(budget))return true;error=spectators.Error();return false;});}
EMSCRIPTEN_KEEPALIVE const unsigned* thkkd_sv_status(){spectator_status=spectators.Status();return spectator_status.data();}
EMSCRIPTEN_KEEPALIVE const char* thkkd_sv_state(){return spectators.State();}
EMSCRIPTEN_KEEPALIVE const char* thkkd_sv_header(){return spectators.Header();}
EMSCRIPTEN_KEEPALIVE const char* thkkd_sv_error(){return spectators.Error();}
EMSCRIPTEN_KEEPALIVE int thkkd_sv_control(unsigned action,unsigned frame){const auto* command=action<4?std::array<const char*,4>{{"pause","play","seek","live"}}[action]:"";return spectators.Control(spectator_text.data(),command,frame)?1:0;}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_sv_export_size(){return spectators.Export();}
EMSCRIPTEN_KEEPALIVE const std::uint8_t* thkkd_sv_export_data(){return spectators.Exported();}
}
