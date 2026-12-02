#pragma once
#include "RuntimePaths.hpp"

namespace th11::sdl {
// Prefer the published Ogg tracks. Old installations may still have FLAC files
// mounted under their previous package revision.
class Th14MusicFile {
#ifndef __EMSCRIPTEN__
    // Native streams decode owned compressed bytes. File reads happen when
    // a track is prepared, before the mixer consumes its PCM frames.
    std::unique_ptr<void, decltype(&SDL_free)> bytes{nullptr, SDL_free};
#endif

    ma_result open(const std::string& path, const ma_decoder_config& config, ma_decoder& decoder) {
#ifndef __EMSCRIPTEN__
        std::size_t size = 0;
        bytes.reset(SDL_LoadFile(path.c_str(), &size));
        if (!bytes) return SDL_GetPathInfo(path.c_str(), nullptr) ? MA_IO_ERROR : MA_DOES_NOT_EXIST;
        return ma_decoder_init_memory(bytes.get(), size, &config, &decoder);
#else
        return ma_decoder_init_file(path.c_str(), &config, &decoder);
#endif
    }
public:
    ma_result open_track(std::string& path, const ma_decoder_config& config, ma_decoder& decoder) {
        const auto result = open(path, config, decoder);
        if (result != MA_DOES_NOT_EXIST) return result;
        auto legacy = path.substr(0, path.size() - 4) + ".flac";
        const auto fallback = open(legacy, config, decoder);
        if (fallback == MA_SUCCESS) path = std::move(legacy);
        return fallback;
    }
};

// Reconstruct the retail PCM address space from the decoded tracks.
// Original loop points and Continue offsets remain in retail sample frames.
struct Th14MusicStream {
    ma_data_source_base base{};
    ma_decoder* primary;
    const std::vector<u8>& formats;
    const u8* current;
#ifndef __EMSCRIPTEN__
    struct PreparedTrack {
        ma_decoder decoder{};
        Th14MusicFile file;
        bool ready=false;
        ~PreparedTrack(){if(ready)ma_decoder_uninit(&decoder);}
    };
    // Keep decoder ownership out of read(). A later control-side seek or
    // track change retires these compressed sources.
    std::vector<std::unique_ptr<PreparedTrack>> prepared_tracks;
    bool initialized=false,exceptional=false;
#else
    ma_decoder preceding{};
    Th14MusicFile preceding_file;
    bool initialized=false,preceding_ready=false,exceptional=false;
#endif
    i32 selected=-1;
    u32 physical=0,remaining=0;

    static u32 word(const u8* p){u32 v;std::memcpy(&v,p,4);return v;}
    static u16 half(const u8* p){u16 v;std::memcpy(&v,p,2);return v;}
    u32 align()const{return half(current+44);}
    void close_preceding(){
#ifndef __EMSCRIPTEN__
        prepared_tracks.clear();
#else
        if(preceding_ready)ma_decoder_uninit(&preceding);
        preceding_ready=false;
#endif
        selected=-1;
    }
    u32 subframe_relative()const{
        u32 value=0u-align();if(value>=word(current+28))value+=word(current+24)-word(current+28);return value;
    }
    u32 subframe_address()const{
        const u32 address=word(current+16)+subframe_relative();
        if(address<=0x7fffffffu)return address;
        // Continue44aef0 queues the saved filename and waits for46e5e0.
        // Its481a60 reset clears reader9c;480cf0 fills the new4s buffer.
        // The final signed SetFilePointer fails, retaining that fresh cursor.
        const u32 bytes=word(current+36)*align()*4,total=word(current+28),intro=word(current+24);
        const u32 cursor=bytes<=total?bytes:intro+(bytes-total-1)%(total-intro)+1;
        return word(current+16)+cursor;
    }
    bool restore_supported()const{
        const u32 address=subframe_address();
        for(size_t n=0;n+52<=formats.size();n+=52){const auto* p=formats.data()+n;if(address>=word(p+16)&&u64(address)<u64(word(p+16))+word(p+28))return true;}
        return false;
    }
    void begin_subframe(){
        close_preceding();exceptional=true;physical=subframe_address();remaining=word(current+28)-subframe_relative();
    }
#ifndef __EMSCRIPTEN__
    const u8* entry_at(u32 address)const{
        for(size_t n=0;n+52<=formats.size();n+=52){
            const auto* entry=formats.data()+n;
            if(address>=word(entry+16)&&u64(address)<u64(word(entry+16))+word(entry+28))return entry;
        }
        return nullptr;
    }
    ma_result prepare_subframe(){
        begin_subframe();
        prepared_tracks.resize(formats.size()/52);
        u32 address=physical,bytes=remaining;
        while(bytes){
            const auto* entry=entry_at(address);
            if(!entry||half(entry+44)!=align()||half(entry+34)!=half(current+34)||
               word(entry+36)!=word(current+36))return MA_INVALID_DATA;
            const auto index=size_t(entry-formats.data())/52;
            if(entry!=current&&!prepared_tracks[index]){
                auto track=std::make_unique<PreparedTrack>();
                const auto end=std::find(entry,entry+16,u8(0));
                std::string name(reinterpret_cast<const char*>(entry),size_t(end-entry));
                const auto dot=name.find_last_of('.');
                if(dot==std::string::npos)return MA_INVALID_DATA;
                name.resize(dot);auto path=runtime::asset_path("music/"+name+".ogg");
                const auto config=ma_decoder_config_init(ma_format_f32,half(entry+34),word(entry+36));
                const auto result=track->file.open_track(path,config,track->decoder);
                if(result!=MA_SUCCESS)return result;
                track->ready=true;prepared_tracks[index]=std::move(track);
            }
            const u32 take=std::min(bytes,word(entry+28)-(address-word(entry+16)));
            if(!take||take%align())return MA_INVALID_DATA;
            bytes-=take;address+=take;
        }
        return MA_SUCCESS;
    }
#endif
    ma_result resume_loop(){
#ifdef __EMSCRIPTEN__
        close_preceding();
#endif
        exceptional=false;
        return ma_data_source_seek_to_pcm_frame(primary,word(current+24)/align());
    }
    ma_result select(ma_decoder*& decoder,u32& available){
#ifndef __EMSCRIPTEN__
        const auto* entry=entry_at(physical);
        if(!entry)return MA_INVALID_DATA;
        const auto index=size_t(entry-formats.data())/52;
        decoder=primary;
        if(entry!=current){
            if(index>=prepared_tracks.size()||!prepared_tracks[index])return MA_INVALID_DATA;
            decoder=&prepared_tracks[index]->decoder;
        }
        if(selected!=i32(index)){
            const auto result=ma_data_source_seek_to_pcm_frame(decoder,(physical-word(entry+16))/align());
            if(result!=MA_SUCCESS)return result;
            selected=i32(index);
        }
        available=(word(entry+28)-(physical-word(entry+16)))/align();
        return MA_SUCCESS;
#else
        for(size_t n=0;n+52<=formats.size();n+=52){const auto* p=formats.data()+n;
            const u32 offset=word(p+16),total=word(p+28);
            if(physical<offset||u64(physical)>=u64(offset)+total)continue;
            if(half(p+44)!=align()||half(p+34)!=half(current+34)||word(p+36)!=word(current+36))return MA_INVALID_DATA;
            if(selected!=i32(n/52)){
                close_preceding();
                if(p==current)decoder=primary;
                else{
                    const auto end=std::find(p,p+16,u8(0));std::string name(reinterpret_cast<const char*>(p),size_t(end-p));
                    const auto dot=name.find_last_of('.');if(dot==std::string::npos)return MA_INVALID_DATA;
                    name.resize(dot);auto path=runtime::asset_path("music/"+name+".ogg");
                    auto config=ma_decoder_config_init(ma_format_f32,half(p+34),word(p+36));
                    const auto result=preceding_file.open_track(path,config,preceding);if(result!=MA_SUCCESS)return result;
                    preceding_ready=true;decoder=&preceding;
                }
                const auto result=ma_data_source_seek_to_pcm_frame(decoder,(physical-offset)/align());if(result!=MA_SUCCESS)return result;
                selected=i32(n/52);
            }else decoder=p==current?primary:&preceding;
            available=(total-(physical-offset))/align();return MA_SUCCESS;
        }
        return MA_INVALID_DATA;
#endif
    }
    static ma_result read(ma_data_source* source,void* output,ma_uint64 count,ma_uint64* done){
        auto& s=*reinterpret_cast<Th14MusicStream*>(source);*done=0;
        while(*done<count){
            auto* out=static_cast<float*>(output)+*done*half(s.current+34);
            if(!s.exceptional){ma_uint64 got=0;const auto result=ma_data_source_read_pcm_frames(s.primary,out,count-*done,&got);*done+=got;return result;}
            if(!s.remaining){const auto result=s.resume_loop();if(result!=MA_SUCCESS)return result;continue;}
            ma_decoder* decoder=nullptr;u32 available=0;const auto result=s.select(decoder,available);if(result!=MA_SUCCESS)return result;
            const auto take=std::min({count-*done,ma_uint64(available),ma_uint64(s.remaining/s.align())});if(!take)return MA_INVALID_DATA;
            ma_uint64 got=0;const auto decoded=ma_data_source_read_pcm_frames(decoder,out,take,&got);
            s.physical+=u32(got)*s.align();s.remaining-=u32(got)*s.align();*done+=got;
            if(got!=take)return decoded==MA_SUCCESS?MA_INVALID_DATA:decoded;
        }
        return MA_SUCCESS;
    }
    static ma_result seek(ma_data_source* source,ma_uint64 frame){
        auto& s=*reinterpret_cast<Th14MusicStream*>(source);
        const auto result=ma_data_source_seek_to_pcm_frame(s.primary,frame);
        if(result==MA_SUCCESS){s.exceptional=false;s.close_preceding();}return result;
    }
    static ma_result format(ma_data_source* source,ma_format* f,ma_uint32* c,ma_uint32* r,ma_channel* map,size_t capacity){return ma_data_source_get_data_format(reinterpret_cast<Th14MusicStream*>(source)->primary,f,c,r,map,capacity);}
    static ma_result cursor(ma_data_source* source,ma_uint64* frame){auto& s=*reinterpret_cast<Th14MusicStream*>(source);if(!s.exceptional)return ma_data_source_get_cursor_in_pcm_frames(s.primary,frame);*frame=u32(s.physical-word(s.current+16))/s.align();return MA_SUCCESS;}
    static ma_result length(ma_data_source* source,ma_uint64* frames){return ma_data_source_get_length_in_pcm_frames(reinterpret_cast<Th14MusicStream*>(source)->primary,frames);}
    static ma_result looping(ma_data_source* source,ma_bool32 enabled){return ma_data_source_set_looping(reinterpret_cast<Th14MusicStream*>(source)->primary,enabled);}
    Th14MusicStream(ma_decoder& decoder,const std::vector<u8>& layouts,const u8* entry):primary(&decoder),formats(layouts),current(entry){
        static const ma_data_source_vtable vtable{read,seek,format,cursor,length,looping,MA_DATA_SOURCE_SELF_MANAGED_RANGE_AND_LOOP_POINT};
        auto config=ma_data_source_config_init();config.vtable=&vtable;initialized=ma_data_source_init(&config,&base)==MA_SUCCESS;
    }
    ~Th14MusicStream(){close_preceding();if(initialized)ma_data_source_uninit(&base);}
};
}
