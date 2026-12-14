#define MA_NO_DEVICE_IO
#define MA_NO_RESOURCE_MANAGER
#define MA_NO_THREADING
#define MA_NO_MP3
#define MA_NO_FLAC
#define MA_NO_ENCODING
#define MINIAUDIO_IMPLEMENTATION
#include <SDL3/SDL.h>
#include <algorithm>
#include <array>
#include <cstring>
#include <cstdio>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>
#include "third_party/miniaudio.h"
#include "game/Types.hpp"

namespace {
unsigned file_reads=0;
int missing_track=-1;
std::array<std::vector<unsigned char>,3> waves;

void check(bool ok,const char* message){
    if(!ok)throw std::runtime_error(message);
}
void put16(std::vector<unsigned char>& b,unsigned at,unsigned value){
    b[at]=static_cast<unsigned char>(value);b[at+1]=static_cast<unsigned char>(value>>8);
}
void put32(std::vector<unsigned char>& b,unsigned at,unsigned value){
    for(unsigned n=0;n<4;++n)b[at+n]=static_cast<unsigned char>(value>>(n*8));
}
void* read_track(const char* name,size_t* size){
    ++file_reads;
    for(unsigned n=0;n<waves.size();++n){
        if(std::string(name).find("track"+std::to_string(n)+".ogg")==std::string::npos)continue;
        if(missing_track==int(n))return nullptr;
        *size=waves[n].size();void* out=SDL_malloc(*size);
        if(out)std::memcpy(out,waves[n].data(),*size);
        return out;
    }
    return nullptr;
}
}
#define SDL_LoadFile read_track
#include "sdl/Th14MusicStream.hpp"
#undef SDL_LoadFile

int main(){
    try{
        using namespace th11;
        std::vector<u8> formats(3*52);
        for(unsigned n=0;n<3;++n){
            auto& wav=waves[n];wav.resize(44+128);
            std::memcpy(wav.data(),"RIFF",4);put32(wav,4,unsigned(wav.size())-8);
            std::memcpy(wav.data()+8,"WAVEfmt ",8);put32(wav,16,16);
            put16(wav,20,1);put16(wav,22,2);put32(wav,24,44100);put32(wav,28,44100*4);
            put16(wav,32,4);put16(wav,34,16);std::memcpy(wav.data()+36,"data",4);put32(wav,40,128);
            for(unsigned frame=0;frame<32;++frame)for(unsigned ch=0;ch<2;++ch)
                put16(wav,44+frame*4+ch*2,1000+n*100+frame);
            const auto base=n*52;
            const auto name="track"+std::to_string(n)+".wav";
            std::memcpy(formats.data()+base,name.c_str(),name.size()+1);
            put32(formats,base+16,n*128);put32(formats,base+24,64);put32(formats,base+28,128);
            put16(formats,base+34,2);put32(formats,base+36,44100);put16(formats,base+44,4);put16(formats,base+46,16);
        }
        for(const unsigned current:{2u,0u}){
            ma_decoder primary{};
            const auto config=ma_decoder_config_init(ma_format_f32,2,44100);
            check(ma_decoder_init_memory(waves[current].data(),waves[current].size(),&config,&primary)==MA_SUCCESS,"primary decoder");
            {
                sdl::Th14MusicStream stream(primary,formats,formats.data()+current*52);
                check(stream.initialized,"restore stream");
                missing_track=current==0?2:1;
                check(stream.prepare_subframe()!=MA_SUCCESS,"missing source was admitted");
                missing_track=-1;
                check(stream.prepare_subframe()==MA_SUCCESS,"restore preparation");
                const unsigned prepared_reads=file_reads;
                check(prepared_reads>0,"source was not prepared");
                const auto prepared_count=std::count_if(stream.prepared_tracks.begin(),stream.prepared_tracks.end(),[](const auto& track){return bool(track);});
                check(prepared_count==(current==0?2:1),"restore source coverage differs");
                std::array<float,98> pcm{};
                ma_uint64 count=0;
                check(sdl::Th14MusicStream::read(&stream.base,pcm.data(),49,&count)==MA_SUCCESS&&count==49,"read complete restore span");
                const unsigned frames_in_first_track=current==0?32:17;
                const unsigned first_sample=current==0?1100:1115;
                for(unsigned frame=0;frame<49;++frame){
                    const unsigned sample=frame<frames_in_first_track
                        ?first_sample+frame:1200+frame-frames_in_first_track;
                    const float expected=float(sample)/32768.f;
                    check(pcm[frame*2]==expected&&pcm[frame*2+1]==expected,"restore PCM differs");
                }
                check(file_reads==prepared_reads,"file opened while mixing");
                std::array<float,2> loop{};
                count=0;
                check(sdl::Th14MusicStream::read(&stream.base,loop.data(),1,&count)==MA_SUCCESS&&count==1,"resume loop");
                check(loop[0]==float(current==0?1016:1216)/32768.f&&loop[1]==loop[0],"loop offset differs");
                check(file_reads==prepared_reads,"file opened at loop boundary");
                check(ma_data_source_seek_to_pcm_frame(&stream.base,0)==MA_SUCCESS,"normal seek");
                check(stream.prepared_tracks.empty(),"seek retained prepared sources");
            }
            ma_decoder_uninit(&primary);
        }
        return 0;
    }catch(const std::exception& e){
        std::fprintf(stderr,"%s\n",e.what());
        return 1;
    }
}
