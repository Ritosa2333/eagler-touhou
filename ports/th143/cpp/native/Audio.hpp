#pragma once
#include "Resources.hpp"
#include "../core/Runtime.hpp"
#include <eagler/audio/DirectSoundGain.hpp>
#include <eagler/audio/SdlPlayback.hpp>
#include <eagler/io/SdlCallbackLaunch.hpp>
#define STB_VORBIS_HEADER_ONLY
#include <eagler/audio/StbVorbis.hpp>
#include <array>
#include <algorithm>
#include <map>
#include <cmath>
#include <cstring>

namespace th143 {
// The SDL stream consumes stereo floats. Keep title-specific voice state
// on the game thread; the audio device never calls into the JS resource VM.
class Audio {
    struct Voice {
        const std::vector<float>* samples=nullptr;
        size_t position=0;
        int volume=0,pan=0;
        float gains[2]{};
        bool loop=false,active=false,resume=false;
    };
    std::array<Voice,88> voices;
    std::map<std::string,std::vector<float>> waves;
    SDL_AudioStream* stream=nullptr;
    SDL_IOStream* music=nullptr;
    Bytes ogg;
    std::unique_ptr<stb_vorbis,decltype(&stb_vorbis_close)> decoder{nullptr,stb_vorbis_close};
    int serial=0;
    Json tracks;
    int64_t cursor=0,start=0,end=0;

    void play(const int* event) {
        const int kind=event[0],id=event[1];
        if(kind>=3) {
            for(auto& voice:voices) {
                if(kind==3) { voice.resume=voice.active; voice.active=false; }
                if(kind==4&&voice.resume) { voice.active=true; voice.resume=false; }
            }
            return;
        }
        if(unsigned(id)>=voices.size()) return;
        auto& voice=voices[id];
        voice.active=kind==1;
        if(!voice.active) return;
        voice.position=0;
        if(event[2]>=-10000&&event[2]<=10000) voice.pan=event[2];
        const float t=1-event[3]/100.f;
        const int gain=event[3]?int((1-t*t*t)*(voice.volume+5000))-5000:-10000;
        voice.gains[0]=eagler::audio::DirectSoundGain(gain-std::max(0,voice.pan));
        voice.gains[1]=eagler::audio::DirectSoundGain(gain+std::min(0,voice.pan));
    }

    void openOgg(const Json& track) {
        const auto name=track.at("file").get<std::string>();
        if(name.empty()||name.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_")!=std::string::npos)
            throw std::runtime_error("Invalid TH143 track name");
        decoder.reset();
        ogg=readFile(eagler::io::callbackLaunch.music+name+".ogg",64*1024*1024);
        int error=0;
        decoder.reset(stb_vorbis_open_memory(ogg.data(),int(ogg.size()),&error,nullptr));
        if(!decoder) throw std::runtime_error("Cannot open TH143 Vorbis track "+name);
        auto info=stb_vorbis_get_info(decoder.get());
        if(info.sample_rate!=44100||info.channels!=2||end>stb_vorbis_stream_length_in_samples(decoder.get()))
            throw std::runtime_error("Invalid TH143 Vorbis track format");
    }

    void queueMusic(std::array<float,1024>& out) {
        const auto& s=*boot_state();
        if(tracks.empty()) return;
        if(serial!=s.audioSerial) {
            serial=s.audioSerial;
            decoder.reset();
            cursor=start=end=0;
            if(unsigned(s.track)<tracks.size()) {
                const auto& fmt=tracks.at(s.track).at("audio");
                if(fmt.at("sampleRate")!=44100||fmt.at("channels")!=2)
                    throw std::runtime_error("Unsupported TH143 soundtrack format");
                start=fmt.at("loopStart").get<int64_t>();
                end=fmt.at("loopEnd").get<int64_t>();
                if(start<0||start>=end) throw std::runtime_error("Invalid TH143 loop");
                if(music) {
                    cursor=fmt.at("start");
                    start=cursor+4*start;
                    end=cursor+4*end;
                    if(end>SDL_GetIOSize(music)||SDL_SeekIO(music,cursor,SDL_IO_SEEK_SET)<0)
                        throw std::runtime_error("Invalid TH143 soundtrack extent");
                } else openOgg(tracks.at(s.track));
            }
        }
        if(!end) return;
        if(decoder) {
            int written=0;
            while(written<int(out.size())) {
                if(cursor==end) {
                    if(!stb_vorbis_seek(decoder.get(),unsigned(start))) throw std::runtime_error("TH143 loop seek failed");
                    cursor=start;
                }
                int capacity=int(std::min<int64_t>((end-cursor)*2,out.size()-written));
                int frames=stb_vorbis_get_samples_float_interleaved(decoder.get(),2,out.data()+written,capacity);
                if(frames<=0) throw std::runtime_error("Incomplete TH143 Vorbis track");
                written+=frames*2;
                cursor+=frames;
            }
            for(auto& sample:out) sample*=s.bgm/100.f;
            return;
        }
        std::array<int16_t,1024> pcm{};
        size_t filled=0;
        while(filled<sizeof(pcm)) {
            if(cursor==end) {
                cursor=start;
                if(SDL_SeekIO(music,start,SDL_IO_SEEK_SET)<0) throw std::runtime_error(SDL_GetError());
            }
            const auto n=std::min<size_t>(end-cursor,sizeof(pcm)-filled);
            if(SDL_ReadIO(music,reinterpret_cast<uint8_t*>(pcm.data())+filled,n)!=n)
                throw std::runtime_error("Incomplete TH143 soundtrack");
            cursor+=n;
            filled+=n;
        }
        for(size_t i=0;i<out.size();i++) out[i]=pcm[i]*(s.bgm/3276800.f);
    }
public:
    ~Audio() {
        eagler::audio::ClosePlayback(stream);
        if(music) SDL_CloseIO(music);
    }
    void open(Resources& resources,const Json& metadata) {
        stream=eagler::audio::OpenStereoPlayback(44100);
        if(!stream) { SDL_Log("TH143 audio unavailable: %s",SDL_GetError()); return; }
        auto& launch=eagler::io::callbackLaunch;
        if(!launch.noMusic&&!launch.music.empty()) {
            music=SDL_IOFromFile(launch.Resource("thbgm.dat").c_str(),"rb");
            tracks=metadata.at("music");
        }
        for(auto& row:metadata.at("sounds")) {
            const auto filename=row.at("file").get<std::string>();
            auto& samples=waves[filename];
            if(samples.empty()) {
                auto wav=resources.binary("file",filename);
                SDL_AudioSpec spec{},dest{SDL_AUDIO_F32,2,44100};
                Uint8 *source=nullptr,*converted=nullptr;
                Uint32 size=0;
                int count=0;
                if(!SDL_LoadWAV_IO(SDL_IOFromConstMem(wav.data(),wav.size()),true,&spec,&source,&size))
                    throw std::runtime_error("Invalid TH143 sound "+filename);
                bool ok=SDL_ConvertAudioSamples(&spec,source,int(size),&dest,&converted,&count);
                SDL_free(source);
                if(!ok||count<8) { SDL_free(converted); throw std::runtime_error(SDL_GetError()); }
                samples.resize(count/sizeof(float));
                std::memcpy(samples.data(),converted,samples.size()*sizeof(float));
                SDL_free(converted);
            }
            auto& voice=voices.at(row.at("id").get<size_t>());
            voice.samples=&samples;
            voice.loop=(row.at("playFlags").get<int>()&1)!=0;
            voice.volume=row.at("volumeHundredthDb");
        }
        SDL_ResumeAudioStreamDevice(stream);
    }
    void suspend(bool paused) {
        if(stream) {
            if(paused) SDL_PauseAudioStreamDevice(stream);
            else SDL_ResumeAudioStreamDevice(stream);
        }
    }
    void tick() {
        if(stream) for(int i=0;i<boot_sound_count();i++) play(boot_sound_buffer()+4*i);
        boot_sound_consume();
        if(!stream) return;
        for(int n=0;n<4&&SDL_GetAudioStreamQueued(stream)<12288;n++) {
            std::array<float,1024> out{};
            queueMusic(out);
            for(auto& v:voices) if(v.active&&v.samples) {
                for(size_t i=0;i<out.size();i++) {
                    if(v.position==v.samples->size()) {
                        if(!v.loop) { v.active=false; break; }
                        v.position=0;
                    }
                    out[i]+=(*v.samples)[v.position++]*v.gains[i%2];
                }
            }
            if(!SDL_PutAudioStreamData(stream,out.data(),sizeof(out))) break;
        }
    }
};
}
