// Exercise the real SDL replay codec without SDL, a window or retail assets.
#include "Archive.hpp"
#include "Replay.hpp"
#ifdef TH12_MULTIPLAYER
#include "multiplayer/ReplayArchive.hpp"
#endif
#include <cassert>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iterator>

namespace th12host::host {
FILE* open_file(const std::string& path,const char* mode){return std::fopen(path.c_str(),mode);}
bool exists(const std::string& path){return std::filesystem::exists(path);}
std::vector<std::string> list_files(const std::string& folder){
    std::vector<std::string> names;
    for(const auto& entry:std::filesystem::directory_iterator(folder))names.push_back(entry.path().filename().string());
    return names;
}
bool read_file(const std::string& path,std::vector<u8>& data,u64 limit){
    std::ifstream file(path,std::ios::binary|std::ios::ate);if(!file)return false;
    const auto size=file.tellg();if(size<0||u64(size)>limit)return false;
    data.resize(size_t(size));file.seekg(0);return bool(file.read(reinterpret_cast<char*>(data.data()),size));
}
}
namespace {
using namespace th12host;
#ifdef TH12_MULTIPLAYER
void multiplayer(){
    th12::multiplayer::SessionSetup setup;
    setup.session_id=123;setup.build={1,2,3,4};setup.difficulty=3;
    setup.player_count=3;setup.local_player=2;setup.selections={0,2,5};
    th12::multiplayer::ReplayArchive archive;
    assert(archive.Begin(setup,1770000000));
    const Netplay::FrameInput seats[]{Netplay::FrameInput(1),Netplay::FrameInput(2),Netplay::FrameInput(4)};
    for(unsigned frame=0;frame<5;++frame)assert(archive.Append(frame,frame<3?1:2,seats,3));
    for(bool completed:{false,true}){
        std::vector<u8> file;
        assert(archive.Encode(file,"SEAT3",1234,completed));
        Replay replay;std::string error;
        assert(parse_replay(file,replay,error));
        assert(replay.info.character==2&&replay.info.shot==1&&replay.info.difficulty==3);
        assert(replay.info.name=="SEAT3"&&replay.info.timestamp==1770000000&&replay.info.score_stored==1234);
        assert(replay.info.final_stage==(completed?8:2));
        assert(replay.stages.size()==2&&replay.stages[0].number==1&&replay.stages[0].frames==3);
        assert(replay.stages[1].number==2&&replay.stages[1].frames==2);
        file.pop_back();
        assert(!parse_replay(file,replay,error));
    }
    std::puts("multiplayer archive passed");
}
#else
void inputs(){
    ReplayRecorder recorder(0,1,2,false,{});
    recorder.begin_stage(1,0x3456,{});
    unsigned held,pressed,released;
    while(std::scanf("%u %u %u",&held,&pressed,&released)==3)recorder.push(held,pressed,released,60);
    const auto file=recorder.encode("INPUTS",1770000000,0,0,1,0);
    std::ofstream output("recording.rpy",std::ios::binary);
    output.write(reinterpret_cast<const char*>(file.data()),file.size());
    output.close();assert(output.good());
    Replay replay;std::string error;
    assert(parse_replay(file,replay,error));
    for(unsigned frame=0;const auto input=replay.input(1,frame);++frame)
        std::printf("%u %u %u\n",unsigned(input->held),unsigned(input->pressed),unsigned(input->released));
}
void word(std::vector<u8>& bytes,size_t offset,u32 value){std::memcpy(bytes.data()+offset,&value,4);}
std::vector<u8> packed(const std::vector<u8>& raw){
    const auto plain=lzss_literals(raw);std::vector<u8> first(plain.size()),second(plain.size()),file(36);
    resource_encrypt(plain.data(),first.data(),u32(plain.size()),{0x7d,0x3a,0x40,0xffffffffu});
    resource_encrypt(first.data(),second.data(),u32(first.size()),{0x5e,0xe1,0x800,0xffffffffu});
    word(file,0,0x72323174);file[4]=4;word(file,28,u32(second.size()));word(file,32,u32(raw.size()));
    file.insert(file.end(),second.begin(),second.end());return file;
}
void bounds(){
    for(size_t size=112;size<272;++size){
        std::vector<u8> raw(size);word(raw,88,1);
        Replay replay;std::string error;
        assert(!parse_replay(packed(raw),replay,error));
        assert(error=="truncated stage header");
    }
    // A complete first stage followed by only part of a second header.
    std::vector<u8> raw(112+160+7+159);word(raw,88,2);raw[112]=1;
    word(raw,116,1);word(raw,120,7);
    Replay replay;std::string error;
    assert(!parse_replay(packed(raw),replay,error));assert(error=="truncated stage header");
    // A legal stream with 31 playable frames and its end marker still decodes.
    ReplayRecorder recorder(0,1,2,false,{});ReplayInitial initial;initial.power=100;
    recorder.begin_stage(1,0x3456,initial);
    for(u32 i=0;i<31;++i)recorder.push(i?0x81:0,i==1?0x81:0,0,i==30?59:60);
    assert(parse_replay(recorder.encode("REPLAY",1770000000,1234,0,1,0),replay,error));
    assert(replay.stages.size()==1&&replay.stage(1)->frames==32&&replay.stage(1)->fps_count==2);
    assert(replay.input(1,31)->end());assert(!replay.input(1,32));
    ReplayRecorder assisted(0,1,2,true,{});
    assisted.begin_stage(4,123,initial);
    const std::array<i32,3> on{511,3,0x3e800000},off{0,0,0x3f000000};
    assisted.tools(on);assisted.push(1,1,0,60);
    assisted.tools(on);assisted.push(1,0,0,60);
    assisted.tools(off);assisted.push(0,0,1,60);
    assisted.finish_stage(true);assisted.begin_stage(5,456,initial);assisted.push(0,0,0,60);
    assert(parse_replay(assisted.encode("TOOLS",1770000000,0,0,5,100),replay,error));
    assert(replay.extension.tools.at(4).size()==2);
    assert(replay.extension.tool_state(4,0)==on&&replay.extension.tool_state(4,1)==on);
    assert(replay.extension.tool_state(4,2)==off&&replay.extension.tool_state(5,0)==off);
    auto invalid=replay.extension;invalid.tools[4][0].state[0]=512;
    std::vector<u8> trailer;append_replay_extension(trailer,invalid);
    ReplayExtension rejected;assert(!read_replay_extension(trailer,0,{{4,4},{5,2}},rejected,error));
    std::puts("truncated headers rejected; valid recording round-trip passed; sparse THPrac changes and bounds passed");
}
void fps(){
    Replay replay;ReplayStage stage;stage.number=1;stage.frames=91;stage.fps_count=4;
    replay.stages.push_back(stage);replay.data={60,59,58,57};
    for(u32 cursor=0;cursor<=91;++cursor)std::printf("%d\n",replay.recorded_fps(1,cursor));
    assert(replay.recorded_fps(2,0)==-1);
    assert(replay.recorded_fps(1,92)==-1);
}
#endif
}
int main(int argc,char** argv){
    if(argc!=2)return 2;
    const std::string mode(argv[1]);
#ifdef TH12_MULTIPLAYER
    if(mode!="multiplayer")return 2;
    multiplayer();
#else
    if(mode=="bounds")bounds();
    else if(mode=="fps")fps();
    else if(mode=="inputs")inputs();
    else return 2;
#endif
}
