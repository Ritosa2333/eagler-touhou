#include "game/ArchiveStreams.hpp"
#include "game/Player.hpp"
#include "game/ScoreData.hpp"
#include "game/TextFormat.hpp"
#include <cassert>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <memory>
#include <vector>

using namespace th10;

int main(int argc,char** argv){
    FILE* trace=argc>1?std::fopen(argv[1],"wb"):nullptr;
    assert(argc<=1||trace);
    const auto row=[&](const char* kind,u32 index,const char* value){if(trace)std::fprintf(trace,"%s,%u,%s\n",kind,index,value);};
    char output[512];
    const char text[]="Replay player";
    const double fraction=12.5;u32 parts[2];std::memcpy(parts,&fraction,8);
    const TextArgument args[]={reinterpret_cast<uintptr_t>(text),~TextArgument{0},~TextArgument{0},parts[0],parts[1],0x89abcdefu,0x12345678u};
    assert(format_text(output,sizeof(output),"%s | %ld | %u | %.2f | %I64X",args,7)==58);
    assert(std::strcmp(output,"Replay player | -1 | 4294967295 | 12.50 | 1234567889ABCDEF")==0);
    row("text",0,output);
    const u32 words[]={0xffffffffu,parts[0],parts[1]};
    assert(format_text_words(output,sizeof(output),"%ld %.2f",words,3)==8);
    assert(std::strcmp(output,"-1 12.50")==0);row("text",1,output);
    assert(format_text(output,5,"%s",args,1)==13&&std::strcmp(output,"Repl")==0);
    assert(format_text(output,sizeof(output),"%u",nullptr,0)==-1);
    assert(format_text(output,sizeof(output),"%n",nullptr,0)==-1);
    if(sizeof(void*)>4)assert(reinterpret_cast<uintptr_t>(text)>UINT32_MAX);

    u8 bytes[16];for(u32 i=0;i<16;++i)bytes[i]=static_cast<u8>(i);
    ArchiveMemoryStream stream{};stream.initialize(false);stream.bytes=stream.cursor=bytes;stream.length=16;
    assert(stream.seek(8,0)&&stream.position()==8);
    assert(stream.seek(-3,1)&&stream.position()==5);
    u8 read[16]{};assert(stream.read(read,3)==3&&read[0]==5&&read[2]==7);
    assert(stream.seek(-2,2)&&stream.position()==14);
    assert(stream.read(read,16)==2&&read[0]==14&&read[1]==15);
    assert(stream.read(read,1)==0);
    assert(!stream.seek(-1,0)&&!stream.seek(16,0)&&!stream.seek(1,2));
    assert(stream.seek(0,2)&&stream.position()==16);
    row("stream",0,"8 5 8 14 16");
    auto score=std::make_unique<ScoreData>();
    const auto* settings=reinterpret_cast<const u8*>(&score->settings);
    const auto extra=score->settings.extra_unlocks()-settings,music=score->settings.music_unlocks()-settings;
    assert(extra==0x1c&&music==0x26);
    std::snprintf(output,sizeof(output),"%td %td",extra,music);row("settings",0,output);

    const u32 initialize[]={101,102,103},update[]={201,202,203},draw[]={301,302,303},hit[]={401,402,403};
    for(int file=2;file<argc;++file){
        std::ifstream input(argv[file],std::ios::binary);assert(input);
        std::vector<u8> data{std::istreambuf_iterator<char>(input),std::istreambuf_iterator<char>()};
        assert(data.size()>=sizeof(PlayerProfile));
        auto* profile=reinterpret_cast<PlayerProfile*>(data.data());
        assert(profile->pattern_count<=10);
        profile->resolve({initialize,update,draw,hit});
        u32 count=0;
        for(u32 pattern=0;pattern<profile->pattern_count;++pattern){
            auto* shot=profile->definitions(pattern);
            assert(reinterpret_cast<u8*>(shot)>=data.data()+0x160);
            for(;shot->fire_interval>=0;++shot){
                assert(reinterpret_cast<u8*>(shot+1)<=data.data()+data.size());
                u32 encoded[sizeof(*shot)/4];std::memcpy(encoded,shot,sizeof(*shot));
                if(trace){std::fprintf(trace,"shot,%d,%u,%u",file-2,pattern,count);for(u32 word:encoded)std::fprintf(trace,",%08x",word);std::fputc('\n',trace);}++count;
            }
        }
        u32 diagonal[2];std::memcpy(diagonal,&profile->fast_diagonal,8);
        if(trace)std::fprintf(trace,"profile,%d,%u,%u,%08x,%08x\n",file-2,profile->pattern_count,count,diagonal[0],diagonal[1]);
    }
    if(trace)std::fclose(trace);
    std::puts("Runtime string addresses, memory seeks, score settings and shot profiles passed");
}
