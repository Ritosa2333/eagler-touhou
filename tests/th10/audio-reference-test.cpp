#include "platform/Audio.hpp"
#include "platform/AudioData.hpp"
#include <SDL3/SDL.h>
#include <algorithm>
#include <array>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <map>
#include <memory>
#include <vector>

using namespace th10;
using th10::browser::Audio;
extern "C" {
Audio* audio_create(th10::browser::FileSystem*);
void audio_destroy(Audio*);
i32 audio_call(u32,u32,const std::uintptr_t*);
u32 sdl_audio_render(float*,u32);
u32 sdl_audio_event(u32,u32);
void sdl_audio_shutdown();
void sdl_audio_pause(u32);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
void sdl_audio_replay_seek_output(u32);
u32 sdl_audio_replay_seek_tick();
#endif
#ifdef AUDIO_BASELINE32
u32 sdl_audio_stats();
#else
const u32* sdl_audio_stats();
#endif
}
namespace th10 {std::string sdl_host_path(const char* path){return path;}}
namespace {
const u32* stats(){
#ifdef AUDIO_BASELINE32
    return reinterpret_cast<const u32*>(std::uintptr_t(sdl_audio_stats()));
#else
    return sdl_audio_stats();
#endif
}
struct Files final:th10::browser::FileHost {
    std::map<u32,std::FILE*> opened;u32 next=1;
    ~Files(){assert(opened.empty());}
    u32 open(const char* name,bool write)override{
        assert(!write);auto* file=std::fopen(name,"rb");if(!file)return ~0u;
        const auto id=next++;opened[id]=file;return id;
    }
    void close(u32 id)override{const auto it=opened.find(id);assert(it!=opened.end());std::fclose(it->second);opened.erase(it);}
    u32 size(u32 id)override{auto* f=opened.at(id);const auto pos=std::ftell(f);std::fseek(f,0,SEEK_END);const auto n=std::ftell(f);std::fseek(f,pos,SEEK_SET);return u32(n);}
    u32 seek(u32 id,i32 offset,u32 origin)override{auto* f=opened.at(id);return std::fseek(f,offset,origin==0?SEEK_SET:origin==1?SEEK_CUR:SEEK_END)?~0u:u32(std::ftell(f));}
    u32 read(u32 id,u8* out,u32 n)override{return u32(std::fread(out,1,n,opened.at(id)));}
    u32 write(u32,const u8*,u32)override{assert(false);return 0;}
    u32 list(const char*,const char*,u32,char*,u32)override{return 0;}
};
struct Resources final:SoundResourceEnvironment {
    struct Block {std::unique_ptr<u8[]> bytes;u32 size;};
    Audio& owner;std::map<void*,Block> blocks;
    explicit Resources(Audio& a):owner(a){audio=&a.buffers;buffer_vtable=1;stream_vtable=2;}
    ~Resources(){check();assert(blocks.empty());}
    void check()const{for(const auto& pair:blocks){const auto& b=pair.second;
        assert(std::all_of(b.bytes.get(),b.bytes.get()+16,[](u8 v){return v==0xcd;}));
        assert(std::all_of(b.bytes.get()+16+b.size,b.bytes.get()+32+b.size,[](u8 v){return v==0xcd;}));}}
    void* allocate(u32 n)override{Block b{std::make_unique<u8[]>(std::size_t(n)+32),n};std::memset(b.bytes.get(),0xcd,n+32);auto* p=b.bytes.get()+16;std::memset(p,0,n);blocks.emplace(p,std::move(b));return p;}
    void free(void* p)override{if(p){check();assert(blocks.erase(p)==1);}}
    void release(void* p)override{owner.sounds.release(p);}
    i32 create_buffer(void* device,const SoundBufferDescription& desc,void** out)override{return owner.sounds.create_buffer(device,desc,out);}
    i32 query_notifications(void* buffer,void** out)override{return owner.sounds.query_notifications(buffer,out);}
    i32 set_notifications(void* buffer,u32 count,const SoundNotification* positions)override{return owner.sounds.set_notifications(buffer,count,positions);}
};
struct Wave {std::vector<u8> bytes;MusicFormat format{};};
Wave load(const char* path){
    Wave wave;u32 rate=44100,channels=1,bits=16;
    if(path&&std::strcmp(path,"-")){
        SDL_AudioSpec spec{};u8* bytes=nullptr;u32 length=0;
        assert(SDL_LoadWAV(path,&spec,&bytes,&length));
        assert(spec.format==SDL_AUDIO_S16LE||spec.format==SDL_AUDIO_U8);
        wave.bytes.assign(bytes,bytes+length);SDL_free(bytes);
        rate=u32(spec.freq);channels=u32(spec.channels);bits=SDL_AUDIO_BITSIZE(spec.format);
    }else{
        wave.bytes.resize(4096);for(u32 i=0;i<2048;++i){const std::int16_t sample=i%32<16?16000:-16000;std::memcpy(wave.bytes.data()+2*i,&sample,2);}
    }
    auto& f=wave.format;f.encoding=1;f.channels=u16(channels);f.sample_rate=rate;
    f.bits_per_sample=u16(bits);f.alignment=u16(channels*bits/8);f.bytes_per_second=rate*f.alignment;
    f.data_bytes=i32(wave.bytes.size());f.loop_start=(f.data_bytes/3/f.alignment)*f.alignment;return wave;
}
struct Hash {
    u32 value=2166136261u;
    void add(u32 n){for(unsigned i=0;i<4;++i){value^=u8(n>>(8*i));value*=16777619u;}}
};
u32 pcm_hash(const std::vector<float>& pcm){Hash hash;for(auto f:pcm){assert(std::isfinite(f));hash.add(u32(i32(std::lround(std::clamp(f,-1.f,1.f)*32767.f))));}return hash.value;}
u32 id(void* handle){const auto n=reinterpret_cast<std::uintptr_t>(handle);assert(n<=UINT32_MAX);return u32(n);}
std::uintptr_t address(const void* p){return reinterpret_cast<std::uintptr_t>(p);}
u32 query(void* handle,u32 operation){u32 value=~0u;const std::uintptr_t args[]={address(&value)};assert(audio_call(id(handle),operation,args)==0);return value;}
void record(Audio& owner,void* buffer,std::ostream* trace,const char* phase,u32 step,u32 signal,i32 refill,const std::vector<float>& pcm){
    u32 play=0,write=0,status=0;assert(owner.buffers.current_position(buffer,&play,&write)==0);assert(owner.buffers.status(buffer,&status)==0);
    if(trace)*trace<<phase<<','<<step<<",256,"<<status<<','<<play<<','<<write<<','<<signal<<','<<refill<<','<<pcm_hash(pcm)<<'\n';
}
void exercise(Audio& owner,Wave& wave,std::ostream* trace){
    Resources resources(owner);SoundResources sounds{resources};
    void* device=owner.manager.device;const bool owns_device=!device;
    if(owns_device)assert(owner.devices.create_device(&device)==0&&device);
    // Deterministic reference rendering owns the mixer while the device rests.
    sdl_audio_pause(1);
    const auto bytes=u32(wave.bytes.size());auto* format=&wave.format.encoding;
    SoundBufferDescription desc{};desc.size=sizeof(desc);desc.flags=0x80c8;desc.bytes=bytes;desc.format=format;
    void* buffers[3]{reinterpret_cast<void*>(~std::uintptr_t{}),nullptr,nullptr};
    assert(resources.create_buffer(device,desc,buffers)==0&&id(buffers[0]));
    struct GuardedLock {u64 before=0x13579bdf2468ace0;SoundLock value{};u64 after=0xfedcba9876543210;} area;
    assert(owner.buffers.lock(buffers[0],0,bytes,area.value,true)==0);
    assert(area.before==0x13579bdf2468ace0&&area.after==0xfedcba9876543210);
    assert(area.value.first&&area.value.first_bytes==bytes&&!area.value.second_bytes);
    if(sizeof(void*)>4)assert(address(area.value.first)>UINT32_MAX&&address(&desc)>UINT32_MAX);
    std::memcpy(area.value.first,wave.bytes.data(),bytes);assert(owner.buffers.unlock(buffers[0],area.value)==0);
    for(unsigned i=1;i<3;++i){owner.devices.duplicate_buffer(device,buffers[0],buffers+i);assert(buffers[i]&&buffers[i]!=buffers[0]);}
    void* queried=reinterpret_cast<void*>(~std::uintptr_t{});assert(owner.buffers.query(buffers[0],&queried)==0&&queried==buffers[0]);resources.release(queried);
    const u32 alignment=wave.format.alignment,offset=bytes-2*alignment;
    assert(owner.buffers.lock(buffers[0],offset,4*alignment,area.value,true)==0);
    assert(area.value.first_bytes==2*alignment&&area.value.second_bytes==2*alignment);
    assert(!std::memcmp(area.value.first,wave.bytes.data()+offset,2*alignment));
    assert(!std::memcmp(area.value.second,wave.bytes.data(),2*alignment));
    assert(owner.buffers.unlock(buffers[0],area.value)==0);
    auto* reader=static_cast<WaveReader*>(resources.allocate(sizeof(WaveReader)));reader->initialize();assert(reader->open_memory(wave.bytes.data(),bytes,&wave.format,1)==0);
    SoundBuffer source{};sounds.initialize(source,buffers,3,bytes,reader);resources.check();
    assert(source.buffer_count==3&&source.buffers[2]==buffers[2]);
    assert(owner.buffers.volume(buffers[0],-600)==0);owner.controls.effect_pan(buffers[0],-1000);
    assert(i32(query(buffers[0],19))==-600&&i32(query(buffers[0],20))==-1000);
    assert(owner.buffers.play(buffers[0],0,1)==0);
    std::vector<float> pcm(512);u32 nonzero=0;
    for(u32 step=0;step<12;++step){assert(sdl_audio_render(pcm.data(),256)==256);
        nonzero+=std::any_of(pcm.begin(),pcm.end(),[](float v){return v!=0;});
        owner.advance(5);record(owner,buffers[0],trace,"source",step,0,0,pcm);
    }
    assert(nonzero);assert(owner.buffers.stop(buffers[0])==0);sounds.release(source);resources.check();
    const auto event=sdl_audio_event(0,0);NotifiedSoundStream* stream=nullptr;void* driver=device;
    assert(sounds.create_memory_stream(&stream,&driver,0x10100,wave.bytes.data(),bytes,&wave.format,browser::sound_algorithm,16,256*alignment,event)==0);
    resources.check();assert(stream&&stream->buffer_count==1);assert(stream->play(0,1,owner.buffers)==0);
    const auto render_stream=[&](const char* phase,u32 count){
        for(u32 step=0;step<count;++step){assert(sdl_audio_render(pcm.data(),256)==256);const auto signal=sdl_audio_event(1,event);
            assert(signal==0||signal==0x102);assert(stream->buffers&&stream->wave);
            // Match the worker's notification-driven refill and unsafe-write guard.
            const auto refill=signal==0?stream->update(true,owner.buffers):i32(0x102);
            assert(refill==0||refill==0x102||u32(refill)==0x800401f0u);
            record(owner,stream->buffer(0),trace,phase,step,signal,refill,pcm);resources.check();
        }
    };
    render_stream("stream",20);
    assert(stream->stop_all(owner.buffers)==0);assert(sounds.recreate_notifications(*stream)==0);resources.check();
    assert(owner.buffers.refill(*stream,stream->buffer(0),false)==0);assert(stream->play(0,1,owner.buffers)==0);
    render_stream("recreated",4);
    assert(stream->stop_all(owner.buffers)==0);sounds.release(*stream);resources.free(stream);sdl_audio_event(2,event);
    if(owns_device)resources.release(device);
}
void exercise_empty_device(Audio& owner){
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    sdl_audio_replay_seek_output(1);
#endif
    void* device=nullptr;assert(owner.devices.create_device(&device)==0&&device);
    assert(stats()[0]&&stats()[8]==0);
    const auto before=stats()[4];
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    assert(stats()[9]);
    sdl_audio_pause(1);sdl_audio_replay_seek_output(0);
    SDL_Delay(80);assert(stats()[9]&&stats()[4]==before);
#endif
    sdl_audio_pause(0);
    const auto deadline=SDL_GetTicks()+2000;
    while(stats()[4]==before&&SDL_GetTicks()<deadline)SDL_Delay(5);
    sdl_audio_pause(1);
    assert(stats()[4]>before&&stats()[8]==0);
    std::printf("empty_device_frames=%u errors=0\n",stats()[4]-before);
    std::vector<float> silence(4096,1.f);assert(sdl_audio_render(silence.data(),2048)==2048);
    assert(std::all_of(silence.begin(),silence.end(),[](float v){return v==0;}));
    owner.sounds.release(device);
}
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
void exercise_seek(Audio& owner,Wave& wave){
    void* device=nullptr;assert(owner.devices.create_device(&device)==0);sdl_audio_pause(1);
    SoundBufferDescription desc{};desc.size=sizeof(desc);desc.flags=0x80c8;
    desc.bytes=u32(wave.bytes.size());desc.format=&wave.format.encoding;
    void* voices[3]{};
    for(auto& voice:voices){
        assert(owner.sounds.create_buffer(device,desc,&voice)==0);SoundLock area{};
        assert(owner.buffers.lock(voice,0,desc.bytes,area,true)==0);
        std::memcpy(area.first,wave.bytes.data(),desc.bytes);assert(owner.buffers.unlock(voice,area)==0);
    }
    const auto frames=u32(wave.bytes.size()/wave.format.alignment)*44100/wave.format.sample_rate+2048;
    std::vector<float> pcm(frames*2);
    auto mix=[&](){assert(sdl_audio_render(pcm.data(),frames)==frames);};
    auto silent=[&](){mix();return std::all_of(pcm.begin(),pcm.end(),[](float v){return v==0;});};
    assert(owner.buffers.play(voices[0],0,0)==0);sdl_audio_replay_seek_output(1);
    u32 status=~0u;assert(owner.buffers.status(voices[0],&status)==0&&status==0);assert(silent());
    assert(owner.buffers.play(voices[1],0,0)==0);
    assert(owner.buffers.status(voices[1],&status)==0&&status==0);
    assert(sdl_audio_replay_seek_tick()==1);sdl_audio_replay_seek_output(0);assert(silent());
    assert(owner.buffers.play(voices[1],0,0)==0);assert(!silent());
    assert(owner.buffers.play(voices[2],0,0)==0);assert(!silent());
    for(auto voice:voices)owner.sounds.release(voice);
    // Notification-backed music follows the existing stream while seeking.
    void* music=nullptr;assert(owner.sounds.create_buffer(device,desc,&music)==0);SoundLock area{};
    assert(owner.buffers.lock(music,0,desc.bytes,area,true)==0);
    std::memcpy(area.first,wave.bytes.data(),desc.bytes);assert(owner.buffers.unlock(music,area)==0);
    const auto event=sdl_audio_event(0,0);SoundNotification note{desc.bytes-1,event};
    assert(owner.sounds.set_notifications(music,1,&note)==0);assert(owner.buffers.play(music,0,1)==0);
    sdl_audio_replay_seek_output(1);assert(sdl_audio_replay_seek_tick()==1);
    assert(owner.buffers.status(music,&status)==0&&status==5);assert(!silent());
    sdl_audio_replay_seek_output(0);assert(owner.buffers.status(music,&status)==0&&status==5);
    assert(!silent());owner.sounds.release(music);sdl_audio_event(2,event);owner.sounds.release(device);
    std::puts("seek_existing_sfx=silent skipped_sfx=silent live_sfx=pcm music=preserved");
}
#endif
void exercise_device(Audio& owner,Wave& wave){
    void* device=nullptr;assert(owner.devices.create_device(&device)==0&&device);
    sdl_audio_pause(1);
    const auto bytes=u32(wave.bytes.size());SoundBufferDescription desc{};
    desc.size=sizeof(desc);desc.flags=0x80c8;desc.bytes=bytes;desc.format=&wave.format.encoding;
    void* source=nullptr;assert(owner.sounds.create_buffer(device,desc,&source)==0);
    SoundLock area{};assert(owner.buffers.lock(source,0,bytes,area,true)==0);
    std::memcpy(area.first,wave.bytes.data(),bytes);assert(owner.buffers.unlock(source,area)==0);
    void* copy=nullptr;owner.devices.duplicate_buffer(device,source,&copy);assert(copy);
    assert(owner.buffers.play(copy,0,1)==0);
    // A caller can spend time decoding into Lock's memory without blocking
    // device consumption or changing the duplicated voice before Unlock.
    assert(owner.buffers.lock(source,0,bytes,area,true)==0);
    std::memset(area.first,wave.format.bits_per_sample==8?128:0,area.first_bytes);
    const auto before=stats()[4],clock=stats()[11];sdl_audio_pause(0);SDL_Delay(250);
    sdl_audio_pause(1);const auto held_frames=stats()[4]-before;
    assert(held_frames>=8192&&stats()[11]==clock&&stats()[8]==0);
    std::vector<float> pcm(8192);assert(sdl_audio_render(pcm.data(),4096)==4096);
    assert(std::any_of(pcm.begin(),pcm.end(),[](float v){return v!=0;}));
    assert(owner.buffers.unlock(source,area)==0);
    assert(sdl_audio_render(pcm.data(),4096)==4096);
    // miniaudio maps unsigned 8-bit midpoint 128 to 1/255 in float PCM.
    const float silence=wave.format.bits_per_sample==8?1.f/255.f:0.f;
    assert(std::all_of(pcm.end()-512,pcm.end(),[silence](float v){return std::abs(v-silence)<1e-6f;}));
    owner.sounds.release(copy);owner.sounds.release(source);

    // Real music uses sixteen quarter-second notifications in a four-second
    // ring. More than one notification must survive a delayed game callback.
    const u32 quarter=wave.format.bytes_per_second/4;
    const u32 chunk=quarter-quarter%wave.format.alignment,ring_bytes=chunk*16;
    desc.bytes=ring_bytes;void* ring=nullptr;assert(owner.sounds.create_buffer(device,desc,&ring)==0);
    const auto event=sdl_audio_event(0,0);SoundNotification notes[16]{};
    for(u32 n=0;n<16;++n)notes[n]={chunk*(n+1)-1,event};
    assert(owner.sounds.set_notifications(ring,16,notes)==0);
    assert(owner.buffers.play(ring,0,1)==0);
    const auto ring_before=stats()[4];sdl_audio_pause(0);SDL_Delay(600);sdl_audio_pause(1);
    const auto delayed_frames=stats()[4]-ring_before;
    assert(delayed_frames>=22050&&stats()[11]==clock&&stats()[8]==0);
    u32 notifications=0;while(sdl_audio_event(1,event)==0)++notifications;
    assert(notifications>=2&&notifications<=3);
    const auto paused=stats()[4];SDL_Delay(50);assert(stats()[4]==paused);
    sdl_audio_pause(0);SDL_Delay(100);sdl_audio_pause(1);assert(stats()[4]>paused);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    const auto seeking_frames=stats()[4];sdl_audio_replay_seek_output(1);sdl_audio_pause(0);
    SDL_Delay(50);assert(stats()[9]&&stats()[4]==seeking_frames);
    assert(sdl_audio_replay_seek_tick()==1);sdl_audio_replay_seek_output(0);
    SDL_Delay(100);sdl_audio_pause(1);assert(stats()[4]>seeking_frames);
    const auto caller_paused=stats()[4];sdl_audio_replay_seek_output(1);sdl_audio_replay_seek_output(0);
    SDL_Delay(50);assert(stats()[9]&&stats()[4]==caller_paused);
#endif
    owner.sounds.release(ring);sdl_audio_event(2,event);owner.sounds.release(device);
    std::printf("device_stall_250ms_frames=%u device_stall_600ms_frames=%u notifications=%u pause_resume=passed\n",held_frames,delayed_frames,notifications);
}
}
int main(int argc,char** argv){
    arithmetic_mode(Precision::Single,Rounding::NearestEven);
    auto wave=load(argc>1?argv[1]:nullptr);
    std::ofstream trace;if(argc>2){trace.open(argv[2],std::ios::binary);assert(trace);trace<<"phase,step,frames,status,play,write,event,refill,pcm_hash\n";}
    {
        Files io;browser::FileSystem files(io);
        if(argc>3){assert(files.attach_archive(argv[3]));assert(address(files.resources.entries)%alignof(ArchiveEntry)==0);if(sizeof(void*)>4)assert(address(files.resources.entries)>UINT32_MAX);}
        Audio* audio=audio_create(&files);assert(audio);
        assert(SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER,"missing-test-driver",SDL_HINT_OVERRIDE));
        void* failedDevice=nullptr;
        assert(audio->devices.create_device(&failedDevice)<0&&!failedDevice);
        assert(!stats()[0]&&stats()[8]&&!SDL_WasInit(SDL_INIT_AUDIO));
        assert(SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER,"dummy",SDL_HINT_OVERRIDE));
        exercise_empty_device(*audio);
        if(argc>3)assert(audio->initialize(0)==0);
        exercise(*audio,wave,trace?&trace:nullptr);exercise_device(*audio,wave);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        exercise_seek(*audio,wave);
#endif
        audio_destroy(audio);
        assert(stats()[1]==0&&stats()[2]==0&&stats()[8]==0);
    }
    sdl_audio_shutdown();
    assert(!SDL_WasInit(SDL_INIT_AUDIO));
    // A second audio owner must survive both shutdown and repeated cleanup.
    assert(SDL_InitSubSystem(SDL_INIT_AUDIO));
    {Files io;browser::FileSystem files(io);Audio* audio=audio_create(&files);assert(audio);exercise_empty_device(*audio);
        exercise_device(*audio,wave);audio_destroy(audio);assert(stats()[1]==0&&stats()[2]==0&&stats()[8]==0);}
    sdl_audio_shutdown();sdl_audio_shutdown();
    assert(SDL_WasInit(SDL_INIT_AUDIO));
    SDL_QuitSubSystem(SDL_INIT_AUDIO);
    assert(!SDL_WasInit(SDL_INIT_AUDIO));
    SDL_Quit();if(trace){trace.close();assert(trace);}
    std::printf("pointer_width=%u input_bytes=%u source_and_stream=passed objects=0 events=0 errors=0\n",unsigned(sizeof(void*)),unsigned(wave.bytes.size()));
}
