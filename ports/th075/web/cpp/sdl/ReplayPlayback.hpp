#pragma once
#include <sstream>

namespace th075::sdl {
inline unsigned replayStage=0,replayTotal=0,replayTick=0,replayStartedAt=0;
inline bool replay_file(const char* path,ReplayFile& file){
 if(!path)return false;
 std::string name(path);
 if(name.rfind("/save/",0)==0)name.erase(0,6);
 if(name.rfind("replay/",0)!=0||name.find("..")!=std::string::npos||
    name.find('\\')!=std::string::npos||name.size()>240)return false;
 std::vector<u8> bytes;
 if(!FileResources::read_file("/save/"+name,bytes)||bytes.size()>64*1024*1024||
    !file.load(bytes.data(),bytes.size())||file.rounds.empty())return false;
 // Validate every selected round using the game's own configuration reader.
 for(u32 i=0;i<file.rounds.size();++i){
  GameSelection selection;SelectionSettings settings;RoundRules rules;ReplayStreams streams;
  if(file.header[10]>10||file.header[11]>2||file.header[12]>2||file.header[13]>8||
     file.rounds[i].opponentOptions[0]>10||file.rounds[i].playerInputs.empty()||file.rounds[i].playerInputs.size()%2||
     !ReplayConfiguration::load(file,i,selection,settings,rules,streams))return false;
 }
 return true;
}
}

extern "C" {
EMSCRIPTEN_KEEPALIVE const char* th075_replay_inspect(const char* path){
 using namespace th075;using namespace th075::sdl;
 static std::string info;
 ReplayFile file;
 if(!replay_file(path,file))return nullptr;
 const auto& h=file.header;
 std::ostringstream out;
 out<<"{\"name\":\"";
 for(unsigned i=0;i<8;++i){const auto c=h[i];out<<(c<26?char('A'+c):c<52?char('a'+c-26):c<62?char('0'+c-52):' ');}
 out<<"\",\"character\":"<<unsigned(h[10])<<",\"difficulty\":"<<(h[13]?int((h[13]-1)%4):-1)
    <<",\"mode\":\""<<(h[13]==0?"versus":h[13]<5?"story":"arcade")<<"\",\"stages\":[";
 for(unsigned i=0;i<file.rounds.size();++i){
  if(i)out<<',';
  out<<"{\"id\":"<<i<<",\"score\":"<<file.rounds[i].initialScore
     <<",\"frames\":"<<file.rounds[i].playerInputs.size()/2<<'}';
 }
 out<<"]}";info=out.str();return info.c_str();
}
EMSCRIPTEN_KEEPALIVE int eagler_replay_open(const char* path,unsigned round){
 using namespace th075;using namespace th075::sdl;
 ReplayFile file;
 if(!app||!replay_file(path,file)||round>=file.rounds.size())return 0;
 previous=-1;cadence.reset();clear_inputs();
 std::string name(path);if(name.rfind("/save/",0)==0)name.erase(0,6);
 if(!app->open_replay(name.c_str(),round))return 0;
 replayStage=round;replayTotal=unsigned(file.rounds[round].playerInputs.size()/2);
 replayTick=0;replayStartedAt=app->now;return 1;
}

EMSCRIPTEN_KEEPALIVE const char* eagler_replay_inspect(const void*,unsigned,const char* path){
 return th075_replay_inspect(path);
}
EMSCRIPTEN_KEEPALIVE const char* eagler_replay_error(){return th075_error();}
EMSCRIPTEN_KEEPALIVE const unsigned* eagler_replay_state(){
 using namespace th075::sdl;
 static unsigned state[5];
 const auto frame=app&&app->battle?app->battle->simulation.replay.inputCursor/2:0;
 state[0]=frame;state[1]=replayTotal;
 state[2]=!app||!app->battle||app->battle->simulation.replay.exhausted||frame>=replayTotal;
 state[3]=state[4]=replayStage;
 return state;
}
EMSCRIPTEN_KEEPALIVE int eagler_replay_step(unsigned){
 using namespace th075::sdl;
 if(!app||!app->battle)return 0;
 if(app->battle->simulation.replay.exhausted)return 1;
 app->graphics.renderer.defer=true;
 const bool ok=app->tick({},replayStartedAt+unsigned(++replayTick*1000.0/60));
 app->graphics.renderer.commit();app->graphics.renderer.defer=false;
 app->audio.pump();
 return ok;
}
}
