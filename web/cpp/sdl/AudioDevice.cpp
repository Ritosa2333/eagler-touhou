#define MA_NO_DEVICE_IO
#define MA_NO_RESOURCE_MANAGER
#define MA_NO_MP3
#define MA_NO_FLAC
#define MA_NO_ENCODING
#define MA_NO_THREADING
#if defined(_WIN32) && !defined(__EMSCRIPTEN__)
#include <cstdint>
// stb_vorbis changes this macro internally; Windows headers need its original value.
#pragma push_macro("__forceinline")
#endif
#include "../../../portable/sdl/third_party/stb_vorbis.h"
#if defined(_WIN32) && !defined(__EMSCRIPTEN__)
#pragma pop_macro("__forceinline")
#endif
#undef L
#undef C
#undef R
#define MINIAUDIO_IMPLEMENTATION
#include "../../../portable/sdl/third_party/miniaudio.h"
#include "AudioDevice.hpp"
#include "HostPaths.hpp"
#include "../game/MusicCatalog.hpp"
#include <cmath>
#include <algorithm>
#include <cstdio>
#include <cerrno>
#include <eagler/audio/WebSfx.hpp>
#ifndef __EMSCRIPTEN__
#include <eagler/audio/LauncherVolume.hpp>
#endif
#include <eagler/audio/SdlStreamLock.hpp>
namespace web_sfx = eagler::audio::web_sfx;
namespace th11::sdl {
using MixerLock=eagler::audio::SdlStreamLock;
namespace {
u32 word(const u8* p){u32 v;std::memcpy(&v,p,4);return v;}
u16 short_word(const u8* p){u16 v;std::memcpy(&v,p,2);return v;}
float volume(i32 db){return std::pow(10.f,float(db)/2000.f);}
}
struct AudioDevice::Impl {
    struct Voice {
        ma_decoder decoder{};ma_sound sound{};
        float level=1;
        void set_level(float value,float gain){
            level=value;
            ma_sound_set_volume(&sound,level*gain);
        }
#ifndef __EMSCRIPTEN__
        std::unique_ptr<void,decltype(&SDL_free)> encoded{nullptr,SDL_free};
#endif
        bool decoded=false,attached=false;
        ~Voice(){web_sfx::erase(&sound);if(attached)ma_sound_uninit(&sound);if(decoded)ma_decoder_uninit(&decoder);}
    };
    float music_gain=1,effects_gain=1;
    ma_engine engine{};SDL_AudioStream* stream=nullptr;bool engine_ready=false,ready=false,suspended=false,refill=true,music_paused=false;
    std::array<std::unique_ptr<Voice>,56> sounds;std::array<std::vector<u8>,46> samples;std::unique_ptr<Voice> music;
    std::vector<u8> formats;i32 track=-1,pending_track=-1,fade=0,fade_total=0;ma_uint64 pending_frames=0;bool music_retry=false;mutable u32 stats[9]{};
#ifndef __EMSCRIPTEN__
    u32 pcm_chunks=0,pcm_frames=0,pcm_error=0;bool pending_enabled=true;std::string pcm_error_text;
    bool publish_error(std::string& error)const{
        if(!pcm_error)return true;
        if(error.empty())error=pcm_error_text.empty()?"Unable to supply native th11 audio":pcm_error_text;
        return false;
    }
    bool mix(float* pcm,u32 frames){
        if(pending_track>=0&&pending_enabled&&!music_paused)pending_frames+=frames;
        ma_uint64 read=0;if(!ready||!pcm||ma_engine_read_pcm_frames(&engine,pcm,frames,&read)!=MA_SUCCESS||read!=frames)return false;
        for(u32 n=0;n<frames*2;++n)pcm[n]=std::clamp(pcm[n],-1.f,1.f);return true;
    }
    static void SDLCALL fill(void* userdata,SDL_AudioStream* stream,int additional,int){
        auto& mixer=*static_cast<Impl*>(userdata);if(mixer.suspended||mixer.pcm_error)return;
        i32 remaining=additional/8+(additional%8!=0);
        while(remaining>0){
            const i32 frames=std::min(remaining,1024);float pcm[2048]{};
            if(!mixer.mix(pcm,frames)){mixer.pcm_error=1;mixer.pcm_error_text="Unable to mix native th11 audio";return;}
            if(!SDL_PutAudioStreamData(stream,pcm,frames*8)){mixer.pcm_error=2;mixer.pcm_error_text=SDL_GetError();return;}
            ++mixer.pcm_chunks;mixer.pcm_frames+=frames;remaining-=frames;
        }
    }
#endif
    ~Impl(){
#ifndef __EMSCRIPTEN__
        if(stream)SDL_DestroyAudioStream(stream);
#endif
        music.reset();for(auto& sound:sounds)sound.reset();
#ifdef __EMSCRIPTEN__
        if(stream)SDL_DestroyAudioStream(stream);
#endif
        if(engine_ready)ma_engine_uninit(&engine);
    }
    bool attach(Voice& v){if(ma_sound_init_from_data_source(&engine,&v.decoder,MA_SOUND_FLAG_NO_SPATIALIZATION,nullptr,&v.sound)!=MA_SUCCESS)return false;v.attached=true;return true;}
    Voice* voice(u32 n){return n&&n<=sounds.size()?sounds[n-1].get():nullptr;}
};
AudioDevice::AudioDevice():impl(std::make_unique<Impl>()){
#ifndef __EMSCRIPTEN__
    const auto volume=eagler::audio::LauncherVolume::Read();
    impl->music_gain=volume.music;
    impl->effects_gain=volume.effects;
#endif
}
AudioDevice::~AudioDevice()=default;
void AudioDevice::close(){effects.reset();impl=std::make_unique<Impl>();}
bool AudioDevice::initialize(GameResources& resources){
    if(impl->ready)return true;if(impl->engine_ready)impl=std::make_unique<Impl>();auto& a=*impl;auto engine=ma_engine_config_init();engine.noDevice=MA_TRUE;engine.channels=2;engine.sampleRate=44100;engine.defaultVolumeSmoothTimeInPCMFrames=0;
    if(ma_engine_init(&engine,&a.engine)!=MA_SUCCESS){error="Unable to initialize audio mixer";return false;}a.engine_ready=true;
    // The SDL Emscripten backend doubles this request to a 2048-frame callback.
    SDL_SetHint(SDL_HINT_AUDIO_DEVICE_SAMPLE_FRAMES,"1024");const SDL_AudioSpec spec{SDL_AUDIO_F32,2,44100};
    if(SDL_InitSubSystem(SDL_INIT_AUDIO))a.stream=SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK,&spec,nullptr,nullptr);
    if(!a.stream){error=SDL_GetError();return false;}
    for(u32 n=0;n<a.samples.size();++n)if(!resources.read(sound_samples[n],a.samples[n])){error=std::string("Missing sound: ")+sound_samples[n];return false;}
    for(u32 n=0;n<a.sounds.size();++n){auto voice=std::make_unique<Impl::Voice>();const auto& bytes=a.samples[sound_definitions[n].sample];auto config=ma_decoder_config_init(ma_format_f32,2,44100);
        if(ma_decoder_init_memory(bytes.data(),bytes.size(),&config,&voice->decoder)!=MA_SUCCESS){error="Invalid TH11 WAV sample";return false;}voice->decoded=true;
        if(!a.attach(*voice)){error="Unable to attach sound voice";return false;}
        voice->set_level(1,a.effects_gain);
        ma_uint64 frames=0,read=0;
        if(ma_decoder_get_length_in_pcm_frames(&voice->decoder,&frames)==MA_SUCCESS&&frames&&frames<=UINT32_MAX/8){
            std::vector<float> pcm(size_t(frames)*2);
            if(ma_decoder_read_pcm_frames(&voice->decoder,pcm.data(),frames,&read)==MA_SUCCESS&&read==frames)
                web_sfx::upload(&voice->sound,pcm.data(),unsigned(frames),2,44100);
            ma_decoder_seek_to_pcm_frame(&voice->decoder,0);
        }
        effects.buffers[n]=n+1;a.sounds[n]=std::move(voice);
    }
    if(!resources.read("thbgm.fmt",a.formats)){error="Missing TH11 music layout";return false;}
#ifndef __EMSCRIPTEN__
    a.pending_enabled=music_enabled;
    if(!SDL_SetAudioStreamGetCallback(a.stream,Impl::fill,&a)){error=SDL_GetError();return false;}
    a.ready=true;if(!SDL_ResumeAudioStreamDevice(a.stream)){a.ready=false;error=SDL_GetError();return false;}
#else
    SDL_ResumeAudioStreamDevice(a.stream);a.ready=true;
#endif
    error.clear();return true;
}
bool AudioDevice::music(i32 track){
#ifndef __EMSCRIPTEN__
    return music(track,false);
}
bool AudioDevice::music(i32 track,bool restore_pending){
#endif
    auto& a=*impl;if(!a.ready)return false;if(track<0){const MixerLock lock(a.stream);a.pending_track=-1;a.music_retry=false;if(a.music)ma_sound_stop(&a.music->sound);a.track=-1;return true;}
    const char* stem=nullptr;for(const auto& t:music_tracks)if(t.cue==track){stem=t.file;break;}if(!stem){error="Unknown TH11 music cue";return false;}
    const auto filename=std::string(stem)+".wav";const u8* format=nullptr;
    for(u32 n=0;n+52<=a.formats.size();n+=52)if(std::strncmp(reinterpret_cast<const char*>(a.formats.data()+n),filename.c_str(),16)==0){format=a.formats.data()+n;break;}
    if(!format){error="Music layout entry not found";return false;}
    {const MixerLock lock(a.stream);if(a.track==track&&a.music){a.fade=0;a.music_paused=false;ma_sound_seek_to_pcm_frame(&a.music->sound,0);a.music->set_level(music_enabled?volume(SoundEffects::adjusted_volume(0,music_volume,true)):0.f,a.music_gain);ma_sound_start(&a.music->sound);return true;}}
    auto next=std::make_unique<Impl::Voice>();const auto path=sdl_host_path((std::string("/music/")+stem+".ogg").c_str());const u32 rate=word(format+36),align=short_word(format+44),channels=short_word(format+34),total=word(format+28),intro=word(format+24);
    if(!align||!rate||!channels||intro>=total){error="Invalid music loop";return false;}
    // Match TH08/TH10's progressive OGG contract: missing music is silence,
    // not a fatal game error. Only the resource-write notification retries it.
#ifdef __EMSCRIPTEN__
    auto* file=std::fopen(path.c_str(),"rb");
    const bool missing=!file&&errno==ENOENT;
    if(file)std::fclose(file);
#else
    const bool missing=!SDL_GetPathInfo(path.c_str(),nullptr);
#endif
    if(missing){
        const MixerLock lock(a.stream);
#ifndef __EMSCRIPTEN__
        const auto cursor=a.pending_frames;const auto fade=a.fade,total=a.fade_total;const bool paused=a.music_paused;
#endif
        a.music.reset();a.track=track;a.pending_track=track;a.pending_frames=0;
        a.music_retry=false;a.fade=0;a.music_paused=false;
#ifndef __EMSCRIPTEN__
        if(restore_pending){a.pending_frames=cursor;a.fade=fade;a.fade_total=total;a.music_paused=paused;}
        a.pending_enabled=music_enabled;
#endif
        error.clear();return true;
    }
    auto config=ma_decoder_config_init(ma_format_f32,channels,rate);
#ifdef __EMSCRIPTEN__
    const auto decoded=ma_decoder_init_file(path.c_str(),&config,&next->decoder);
#else
    // The wide VFS fallback uses Vorbis push mode, which has no length or
    // looping support. SDL opens the UTF-8 path and the memory backend can seek.
    size_t bytes=0;
    next->encoded.reset(SDL_LoadFile(path.c_str(),&bytes));
    const auto decoded=next->encoded&&bytes<=32u*1024u*1024u?
        ma_decoder_init_memory(next->encoded.get(),bytes,&config,&next->decoder):MA_INVALID_FILE;
#endif
    if(decoded!=MA_SUCCESS){error="Unable to decode "+path;return false;}next->decoded=true;
    ma_uint64 length=0;if(ma_decoder_get_length_in_pcm_frames(&next->decoder,&length)!=MA_SUCCESS||length!=total/align){error="Music PCM frame count differs from original: "+path;return false;}
    ma_data_source_set_loop_point_in_pcm_frames(&next->decoder,intro/align,total/align);
    const MixerLock lock(a.stream);
#ifndef __EMSCRIPTEN__
    const auto cursor=a.pending_frames;const auto fade=a.fade,total_fade=a.fade_total;const bool paused=a.music_paused;
#endif
    if(!a.attach(*next)){error="Unable to attach music voice";return false;}ma_sound_set_looping(&next->sound,MA_TRUE);next->set_level(music_enabled?volume(SoundEffects::adjusted_volume(0,music_volume,true)):0.f,a.music_gain);
    a.music=std::move(next);a.track=track;a.pending_track=-1;a.music_retry=false;a.fade=0;a.music_paused=false;ma_sound_start(&a.music->sound);
#ifndef __EMSCRIPTEN__
    if(restore_pending){
        const ma_uint64 source_cursor=cursor*rate/44100,intro_frame=intro/align,end=total/align;
        const auto frame=source_cursor<end?source_cursor:intro_frame+(source_cursor-intro_frame)%(end-intro_frame);
        if(ma_sound_seek_to_pcm_frame(&a.music->sound,frame)!=MA_SUCCESS){error="Unable to restore pending music position";return false;}
        a.pending_frames=cursor;a.fade=fade;a.fade_total=total_fade;pause_music(paused);refresh_volume();
    }
    a.pending_enabled=music_enabled;
#endif
    return true;
}
bool AudioDevice::music_file(const char* name){std::string file=name?name:"";const auto slash=file.find_last_of("/\\");if(slash!=std::string::npos)file.erase(0,slash+1);const auto dot=file.find_last_of('.');if(dot!=std::string::npos)file.erase(dot);for(const auto& track:music_tracks)if(file==track.file)return music(track.cue);error="Unknown music filename: "+file;return false;}
void AudioDevice::fade_music(i32 frames){auto& a=*impl;const MixerLock lock(a.stream);a.fade=a.fade_total=std::max(0,frames);if(!frames){a.pending_track=-1;a.music_retry=false;if(a.music)ma_sound_stop(&a.music->sound);}}
void AudioDevice::pause_music(bool paused){auto& a=*impl;const MixerLock lock(a.stream);if(a.music_paused==paused)return;a.music_paused=paused;if(!a.music)return;if(paused)ma_sound_stop(&a.music->sound);else ma_sound_start(&a.music->sound);}
void AudioDevice::refresh_volume(){auto& a=*impl;const MixerLock lock(a.stream);
#ifndef __EMSCRIPTEN__
 a.pending_enabled=music_enabled;
#endif
 if(a.music)a.music->set_level(music_enabled?volume(SoundEffects::adjusted_volume(a.fade?a.fade*5000/a.fade_total-5000:0,music_volume,true)):0.f,a.music_gain);}
void AudioDevice::set_master_volume(float music,float effects){
    auto& a=*impl;
    const MixerLock lock(a.stream);
    a.music_gain=std::clamp(music,0.f,1.f);
    a.effects_gain=std::clamp(effects,0.f,1.f);
    if(a.music)a.music->set_level(a.music->level,a.music_gain);
    for(auto& sound:a.sounds)if(sound)sound->set_level(sound->level,a.effects_gain);
}
void AudioDevice::resource_changed(){const MixerLock lock(impl->stream);if(impl->pending_track>=0)impl->music_retry=true;}
bool AudioDevice::update(){
    auto& a=*impl;{const MixerLock lock(a.stream);
#ifndef __EMSCRIPTEN__
        if(!a.publish_error(error))return false;
#endif
        effects.process();}
    if(a.pending_track>=0&&a.music_retry){
#ifndef __EMSCRIPTEN__
        if(!music(a.pending_track,true))return false;
#else
        const auto track=a.pending_track;const auto cursor=a.pending_frames;const auto fade=a.fade,total=a.fade_total;const bool paused=a.music_paused;
        if(!music(track))return false;
        if(a.pending_track<0&&a.music){
            const char* stem=nullptr;for(const auto& t:music_tracks)if(t.cue==track){stem=t.file;break;}
            const auto name=std::string(stem)+".wav";const u8* f=nullptr;
            for(u32 n=0;n+52<=a.formats.size();n+=52)if(std::strncmp(reinterpret_cast<const char*>(a.formats.data()+n),name.c_str(),16)==0){f=a.formats.data()+n;break;}
            if(!f)return false;const auto align=short_word(f+44);const ma_uint64 intro=word(f+24)/align,end=word(f+28)/align;
            const auto source_cursor=cursor*word(f+36)/44100;const auto frame=source_cursor<end?source_cursor:intro+(source_cursor-intro)%(end-intro);
            ma_sound_seek_to_pcm_frame(&a.music->sound,frame);
        }
        a.pending_frames=cursor;a.fade=fade;a.fade_total=total;pause_music(paused);
#endif
    }
    const MixerLock lock(a.stream);
    if((a.music||a.pending_track>=0)&&a.fade&&!a.music_paused){--a.fade;if(!a.fade){if(a.music)ma_sound_stop(&a.music->sound);a.pending_track=-1;}}
    refresh_volume();return true;
}
bool AudioDevice::mix(float* pcm,u32 frames){
#ifndef __EMSCRIPTEN__
    const MixerLock lock(impl->stream);return impl->mix(pcm,frames);
#else
    if(impl->pending_track>=0&&music_enabled&&!impl->music_paused)impl->pending_frames+=frames;
    ma_uint64 read=0;if(!impl->ready||!pcm||ma_engine_read_pcm_frames(&impl->engine,pcm,frames,&read)!=MA_SUCCESS||read!=frames)return false;
    for(u32 n=0;n<frames*2;++n)pcm[n]=std::clamp(pcm[n],-1.f,1.f);return true;
#endif
}
void AudioDevice::pump(){
#ifndef __EMSCRIPTEN__
    const MixerLock lock(impl->stream);
    impl->publish_error(error);
#else

    auto& a=*impl;if(!a.ready||!a.stream||a.suspended)return;i32 queued=std::max(0,SDL_GetAudioStreamQueued(a.stream))/8;
    // Bound already-mixed audio ahead of a fresh SFX, including partial blocks.
    constexpr i32 low_water=2048,high_water=3072,chunk_frames=1024;
    if(!a.refill&&queued<low_water)a.refill=true;if(!a.refill)return;if(queued>=high_water){a.refill=false;return;}
    for(i32 n=0;n<3&&queued<high_water;++n){float pcm[chunk_frames*2]{};const i32 frames=std::min(chunk_frames,high_water-queued);if(!mix(pcm,frames)){a.stats[3]=1;return;}if(!SDL_PutAudioStreamData(a.stream,pcm,frames*8)){a.stats[3]=2;return;}++a.stats[1];a.stats[2]+=frames;queued+=frames;}if(queued>=high_water)a.refill=false;
#endif
}
void AudioDevice::suspend(bool paused){auto& a=*impl;{const MixerLock lock(a.stream);a.suspended=paused;}web_sfx::suspend(paused);if(a.stream){if(paused)SDL_PauseAudioStreamDevice(a.stream);else SDL_ResumeAudioStreamDevice(a.stream);}}
void AudioDevice::sound_stop(u32 n){const MixerLock lock(impl->stream);if(auto* v=impl->voice(n)){web_sfx::stop(&v->sound);ma_sound_stop(&v->sound);}}
void AudioDevice::sound_position(u32 n,u32 frame){const MixerLock lock(impl->stream);if(auto* v=impl->voice(n)){web_sfx::seek(&v->sound,frame,44100);ma_sound_seek_to_pcm_frame(&v->sound,frame);}}
void AudioDevice::sound_pan(u32 n,i32 value){const MixerLock lock(impl->stream);if(auto* v=impl->voice(n)){const float pan=value>=0?1.f-std::pow(10.f,-float(value)/2000.f):std::pow(10.f,float(value)/2000.f)-1.f;web_sfx::pan(&v->sound,pan);ma_sound_set_pan_mode(&v->sound,ma_pan_mode_balance);ma_sound_set_pan(&v->sound,pan);}}
void AudioDevice::sound_volume(u32 n,i32 value){const MixerLock lock(impl->stream);if(auto* v=impl->voice(n)){web_sfx::volume(&v->sound,volume(value));v->set_level(volume(value),impl->effects_gain);}}
void AudioDevice::sound_play(u32 n){const MixerLock lock(impl->stream);if(auto* v=impl->voice(n))if(!web_sfx::play(&v->sound))ma_sound_start(&v->sound);}
const u32* AudioDevice::statistics()const{auto& a=*impl;const MixerLock lock(a.stream);
#ifndef __EMSCRIPTEN__
 a.stats[1]=a.pcm_chunks;a.stats[2]=a.pcm_frames;a.stats[3]=a.pcm_error;
#endif
 a.stats[0]=a.ready;a.stats[4]=a.stream?std::max(0,SDL_GetAudioStreamQueued(a.stream))/8:0;a.stats[5]=u32(a.track);a.stats[6]=a.fade;a.stats[7]=a.music?u32(std::round(ma_sound_get_volume(&a.music->sound)*1000000.f)):0;a.stats[8]=a.music_paused;return a.stats;}
}
