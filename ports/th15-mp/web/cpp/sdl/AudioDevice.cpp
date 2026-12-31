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
#include <eagler/audio/MiniaudioSeek.hpp>
#include <cmath>
#include <algorithm>
#include <eagler/audio/WebSfx.hpp>
#include <eagler/audio/MusicFile.hpp>
#include <eagler/audio/SdlPlayback.hpp>
#include <eagler/audio/SdlStreamLock.hpp>
namespace web_sfx = eagler::audio::web_sfx;
namespace th15::sdl {
namespace {using MixerLock=eagler::audio::SdlStreamLock;float amplitude(i32 db){return std::pow(10.f,float(db)/2000.f);}std::string wave_name(const std::string& value){return value.size()>=4&&value.compare(value.size()-4,4,".wav")==0?value:value+".wav";}}
struct AudioDevice::Impl final:MusicCommandOutput {
 AudioDevice& owner;explicit Impl(AudioDevice& o):owner(o),commands(layout,*this){}
 struct Voice {
#ifndef __EMSCRIPTEN__
  std::unique_ptr<void,decltype(&SDL_free)> ogg{nullptr,SDL_free};
#endif
  ma_decoder decoder{};ma_sound sound{};bool decoded=false,attached=false;~Voice(){web_sfx::erase(&sound);if(attached)ma_sound_uninit(&sound);if(decoded)ma_decoder_uninit(&decoder);}};
 ma_engine engine{};SDL_AudioStream* stream=nullptr;bool engine_ready=false,ready=false,suspended=false,refill=true,music_paused=false;
#if TH15_MULTIPLAYER
 bool spectator_silent=false;
#endif
 std::array<std::unique_ptr<Voice>,77> sounds;std::array<std::vector<u8>,66> samples;std::vector<std::unique_ptr<Voice>> music_cache;MusicLayout layout;MusicCommands commands;i32 selected_track=0,track=-1,fade=0,fade_total=0;bool command_ready=true;mutable u32 stats[11]{};
#ifndef __EMSCRIPTEN__
 u32 pcm_chunks=0,pcm_frames=0,pcm_error=0;std::string pcm_error_text;
 bool mix(float* pcm,u32 frames){ma_uint64 read=0;if(!ready||!pcm||ma_engine_read_pcm_frames(&engine,pcm,frames,&read)!=MA_SUCCESS||read!=frames)return false;for(u32 n=0;n<frames*2;n++)pcm[n]=std::clamp(pcm[n],-1.f,1.f);return true;}
 static void SDLCALL fill(void* userdata,SDL_AudioStream* stream,int additional,int){
  auto& mixer=*static_cast<Impl*>(userdata);if(mixer.suspended||mixer.pcm_error)return;
  i32 remaining=additional/8+(additional%8!=0);
  while(remaining>0){
   const i32 frames=std::min(remaining,1024);float pcm[2048]{};
   if(!mixer.mix(pcm,frames)){mixer.pcm_error=1;mixer.pcm_error_text="Unable to mix native TH15 audio";return;}
   if(!SDL_PutAudioStreamData(stream,pcm,frames*8)){mixer.pcm_error=2;mixer.pcm_error_text=SDL_GetError();return;}
   ++mixer.pcm_chunks;mixer.pcm_frames+=frames;remaining-=frames;
  }
 }
#endif
 void close(){
#ifndef __EMSCRIPTEN__
  eagler::audio::ClosePlayback(stream);
#endif
  music_cache.clear();for(auto& voice:sounds)voice.reset();
#ifdef __EMSCRIPTEN__
  eagler::audio::ClosePlayback(stream);
#endif
  if(engine_ready)ma_engine_uninit(&engine);
  engine_ready=ready=false;
 }
 ~Impl(){close();}
 bool attach(Voice& v){if(ma_sound_init_from_data_source(&engine,&v.decoder,MA_SOUND_FLAG_NO_SPATIALIZATION,nullptr,&v.sound)!=MA_SUCCESS)return false;v.attached=true;return true;}
 Voice* voice(u32 id){return id<sounds.size()?sounds[id].get():nullptr;}
 Voice* current(){
  auto* playing=track>=0&&u32(track)<music_cache.size()?music_cache[track].get():nullptr;
  return playing&&playing->attached?playing:nullptr;
 }
 bool music_ready()const override{return owner.music_enabled&&ready&&command_ready;}bool music_busy()const override{return false;}bool music_has_intro()const override{auto* t=layout.track(u32(selected_track));return t&&t->loop_start!=0;}
 bool release_pending()const override{return false;}bool release_waiting()override{return false;}
 void preload_reset()override{owner.pause_music(true);}
 bool prepare_music(i32,const std::string& wave)override{return owner.prepare_music(wave);}
 bool cached_music(i32 slot)override{return slot>=0&&slot<i32(commands.prepared.size())&&owner.music_file(commands.prepared[slot],true);}
 void stop_music_stream(bool)override{owner.stop_music();}
 void rewind_music_stream()override{const MixerLock lock(stream);if(auto* v=current())eagler::audio::SeekVoice(&v->sound,0);}
 bool load_music(const std::string&,i32 index)override{selected_track=index;auto* t=layout.track(u32(index));return t&&owner.prepare_music(t->filename);}
 void select_music(i32 index)override{selected_track=index;}
 i32 fill_music(bool,bool)override{return selected_track>=0&&u32(selected_track)<music_cache.size()&&music_cache[selected_track]?0:-1;}
 void start_music_stream()override{owner.music(selected_track,true);}
 void signal_music_release()override{}void close_music_stream()override{owner.stop_music();command_ready=false;}
 void fade_music_stream(i32 frames)override{owner.fade_music(frames);}void pause_music_stream(bool value)override{owner.pause_music(value);}
 void refresh_music_volume()override{const MixerLock lock(stream);if(auto* v=current())ma_sound_set_volume(&v->sound,owner.music_enabled?amplitude(adjusted_music_volume(0,owner.music_volume)):0.f);}
 void switch_music_wave(i32 index)override{if(!ready||!command_ready)return;std::string wave;double position=0;if(owner.current_music(wave,position)&&owner.music(index))owner.seek_music(position);}
};
AudioDevice::AudioDevice():impl(std::make_unique<Impl>(*this)){}AudioDevice::~AudioDevice()=default;
void AudioDevice::close(){effects.reset();impl=std::make_unique<Impl>(*this);error.clear();}
bool AudioDevice::initialize(AssetSource& resources,bool device){
 if(impl->ready)return true;
 auto& a=*impl;
 struct Startup {Impl& mixer;~Startup(){if(!mixer.ready)mixer.close();}} startup{a};
 auto config=ma_engine_config_init();config.noDevice=MA_TRUE;config.channels=2;config.sampleRate=44100;config.defaultVolumeSmoothTimeInPCMFrames=0;
 if(ma_engine_init(&config,&a.engine)!=MA_SUCCESS){error="Unable to initialize audio mixer";return false;}a.engine_ready=true;
 // SDL Emscripten doubles this request to a 2048-frame output block.
 if(device){a.stream=eagler::audio::OpenStereoPlayback(44100);if(!a.stream){error=SDL_GetError();return false;}}
 for(u32 n=0;n<a.samples.size();n++)if(!resources.read(sound_samples[n],a.samples[n])){error=std::string("Missing original sound: ")+sound_samples[n];return false;}
 for(u32 id=0;id<a.sounds.size();id++){auto next=std::make_unique<Impl::Voice>();const auto& bytes=a.samples[effects.voices[id].definition->sample];auto decode=ma_decoder_config_init(ma_format_f32,2,44100);if(ma_decoder_init_memory(bytes.data(),bytes.size(),&decode,&next->decoder)!=MA_SUCCESS){error="Invalid TH15 WAV sample";return false;}next->decoded=true;if(!a.attach(*next)){error="Unable to attach sound voice";return false;}
  if(device){ma_uint64 frames=0,read=0;if(ma_decoder_get_length_in_pcm_frames(&next->decoder,&frames)==MA_SUCCESS&&frames&&frames<=UINT32_MAX/8){std::vector<float> pcm(size_t(frames)*2);if(ma_decoder_read_pcm_frames(&next->decoder,pcm.data(),frames,&read)==MA_SUCCESS&&read==frames)web_sfx::upload(&next->sound,pcm.data(),unsigned(frames),2,44100);ma_decoder_seek_to_pcm_frame(&next->decoder,0);}}
  a.sounds[id]=std::move(next);}
 std::vector<u8> format;if(!resources.read("thbgm.fmt",format)||!a.layout.open(format.data(),format.size())){error=a.layout.error.empty()?"Missing TH15 music layout":a.layout.error;return false;}a.music_cache.resize(a.layout.count());
#ifndef __EMSCRIPTEN__
 if(a.stream&&!SDL_SetAudioStreamGetCallback(a.stream,Impl::fill,&a)){error=SDL_GetError();return false;}
#endif
 a.ready=true;if(a.stream&&!SDL_ResumeAudioStreamDevice(a.stream)){a.ready=false;error=SDL_GetError();return false;}
 error.clear();return true;
}
bool AudioDevice::prepare_music(const std::string& value){
 // No-music launches intentionally install no OGG files; SFX remain independent.
 if(!music_enabled)return true;
 auto& a=*impl;if(!a.ready){error="Audio device not initialized";return false;}const i32 index=a.layout.original_index(wave_name(value));
 auto& cached=a.music_cache[index];
 // A silent slot keeps the command timing while a file is missing. Only
 // attached voices can satisfy another selection without checking the file.
 if(cached&&cached->attached)return true;
 const auto& track=*a.layout.track(index);auto next=std::make_unique<Impl::Voice>();std::string filename=track.filename;filename.resize(filename.size()-4);const auto path=music_directory+"/"+filename+".ogg";auto config=ma_decoder_config_init(ma_format_f32,track.channels,track.rate);
#ifdef __EMSCRIPTEN__
 if(eagler::audio::music_file_missing(path.c_str())){error.clear();return true;}
 const auto decoded=ma_decoder_init_file(path.c_str(),&config,&next->decoder);
#else
 size_t bytes=0;next->ogg.reset(SDL_LoadFile(path.c_str(),&bytes));
 if(!next->ogg&&eagler::audio::music_file_missing(path.c_str())){
  error.clear();
  if(cached)return true;
  SDL_Log("Music track unavailable: %s",path.c_str());
  const MixerLock lock(a.stream);
  cached=std::move(next);
  return true;
 }
 const auto decoded=next->ogg?ma_decoder_init_memory(next->ogg.get(),bytes,&config,&next->decoder):MA_DOES_NOT_EXIST;
#endif
 if(decoded!=MA_SUCCESS){error="Unable to decode "+path;return false;}next->decoded=true;ma_uint64 length=0;if(ma_decoder_get_length_in_pcm_frames(&next->decoder,&length)!=MA_SUCCESS||length!=track.frames()){error="Music PCM frame count differs from original: "+path;return false;}ma_data_source_set_loop_point_in_pcm_frames(&next->decoder,track.loop_frame(),track.frames());const MixerLock lock(a.stream);if(!a.attach(*next)){error="Unable to attach music voice";return false;}ma_sound_set_looping(&next->sound,MA_TRUE);cached=std::move(next);return true;
}
bool AudioDevice::music_file(const std::string& value,bool initial){if(!prepare_music(value))return false;return music(impl->layout.original_index(wave_name(value)),initial);}
bool AudioDevice::music(i32 index,bool initial){
 if(!music_enabled){stop_music();return true;}
 auto& a=*impl;if(!a.ready)return false;if(index<0){stop_music();return true;}const auto* track=a.layout.track(u32(index));if(!track){error="Music index outside TH15 table";return false;}if(!prepare_music(track->filename))return false;
 // Native 48b4eb -> 48c294 supplies an offset relative to this PCM track,
 // not a file offset or seconds. OGG decode keeps the same PCM frame layout.
 const u32 offset=initial&&initial_music_byte_offset?initial_music_byte_offset():0;
 if(!track->alignment||offset%track->alignment||offset>=track->loop_end){error="Practice music position outside original PCM layout";return false;}
 const MixerLock lock(a.stream);if(auto* previous=a.current())ma_sound_stop(&previous->sound);a.track=a.selected_track=index;a.fade=a.fade_total=0;a.music_paused=false;
 auto* voice=a.current();
 if(!voice){error.clear();return true;}
 if(eagler::audio::SeekVoice(&voice->sound,offset/track->alignment)!=MA_SUCCESS){error="Music initial PCM seek failed";return false;}refresh_volume();ma_sound_start(&voice->sound);return true;
}
void AudioDevice::stop_music(){auto& a=*impl;const MixerLock lock(a.stream);if(auto* voice=a.current()){ma_sound_stop(&voice->sound);eagler::audio::SeekVoice(&voice->sound,0);}a.track=-1;a.fade=a.fade_total=0;a.music_paused=false;}
void AudioDevice::fade_music(i32 frames){auto& a=*impl;const MixerLock lock(a.stream);a.fade=a.fade_total=std::max(0,frames);if(!frames)if(auto* voice=a.current())ma_sound_stop(&voice->sound);}
void AudioDevice::pause_music(bool value){auto& a=*impl;const MixerLock lock(a.stream);auto* voice=a.current();if(!voice||a.music_paused==value)return;a.music_paused=value;if(value)ma_sound_stop(&voice->sound);else ma_sound_start(&voice->sound);}
bool AudioDevice::seek_music(double seconds){if(!music_enabled)return true;auto& a=*impl;const MixerLock lock(a.stream);auto* voice=a.current();const auto* track=a.layout.track(u32(a.track));
 if(!track||!std::isfinite(seconds)||seconds<0||seconds>double(UINT64_MAX)/track->rate){error="Invalid music seek";return false;}
 if(!voice)return true;
 u64 frame=u64(seconds*track->rate);if(frame>=track->frames())frame=track->loop_frame()+(frame-track->loop_frame())%(track->frames()-track->loop_frame());return eagler::audio::SeekVoice(&voice->sound,frame)==MA_SUCCESS;}
bool AudioDevice::current_music(std::string& wave,double& seconds){auto& a=*impl;const MixerLock lock(a.stream);auto* voice=a.current();const auto* track=a.layout.track(u32(a.track));if(!voice||!track){wave.clear();seconds=0;return true;}if(eagler::audio::VoicePosition(&voice->sound,track->rate,seconds)!=MA_SUCCESS)return false;wave=track->filename;return true;}
void AudioDevice::set_volumes(i32 music,i32 sound){
 const MixerLock lock(impl->stream);
 music_volume=music;
 if(effects.master_volume!=sound){
  effects.master_volume=sound;
#ifndef __EMSCRIPTEN__
  // A held shot can outlive the slider drag. Use the same curve as start_voice.
  for(u32 id=0;id<effects.voices.size();++id){
   const auto* definition=effects.voices[id].definition;
   if(definition&&sound_available(id))sound_volume(id,SoundEffects::adjusted_volume(definition->volume,sound));
  }
#endif
 }
 refresh_volume();
}
void AudioDevice::refresh_volume(){auto& a=*impl;const MixerLock lock(a.stream);if(auto* voice=a.current()){const i32 base=a.fade_total?i32(i64(a.fade)*5000/a.fade_total)-5000:0;ma_sound_set_volume(&voice->sound,music_enabled?amplitude(adjusted_music_volume(base,music_volume)):0.f);}}
bool AudioDevice::queue_music(i32 code,i32 value,const std::string& text){if(!impl->commands.enqueue(code,value,text)){error=impl->commands.error;return false;}return true;}
bool AudioDevice::queue_music_track(i32 slot,const std::string& stem){if(!impl->commands.preload_track(slot,stem)){error=impl->commands.error;return false;}return true;}
void AudioDevice::clear_current_wave(){impl->commands.current_wave.clear();}
const MusicCommands& AudioDevice::music_commands()const{return impl->commands;}
bool AudioDevice::finish_music_requests(){auto& a=*impl;a.commands.music_mode=music_enabled?1:0;for(u32 n=0;n<1024&&a.commands.pending();n++)if(!a.commands.process()){if(error.empty())error=a.commands.error;return false;}if(a.commands.pending()){error="Music commands did not complete";return false;}const MixerLock lock(a.stream);effects.process();return true;}
void AudioDevice::update(){auto& a=*impl;a.commands.music_mode=music_enabled?1:0;if(!a.commands.process()&&error.empty())error=a.commands.error;const MixerLock lock(a.stream);effects.process();if(a.fade&&!a.music_paused){if(--a.fade==0)if(auto* voice=a.current())ma_sound_stop(&voice->sound);}refresh_volume();}
bool AudioDevice::mix(float* pcm,u32 frames){
#ifndef __EMSCRIPTEN__
 const MixerLock lock(impl->stream);return impl->mix(pcm,frames);
#else
 ma_uint64 read=0;if(!impl->ready||!pcm||ma_engine_read_pcm_frames(&impl->engine,pcm,frames,&read)!=MA_SUCCESS||read!=frames)return false;for(u32 n=0;n<frames*2;n++)pcm[n]=std::clamp(pcm[n],-1.f,1.f);return true;
#endif
}
void AudioDevice::pump(){
#ifdef __EMSCRIPTEN__
 auto& a=*impl;if(!a.ready||!a.stream||a.suspended)return;i32 queued=std::max(0,SDL_GetAudioStreamQueued(a.stream))/8;
 constexpr i32 low=2048,high=3072,chunk=1024;
 if(!a.refill&&queued<low)a.refill=true;if(!a.refill)return;if(queued>=high){a.refill=false;return;}
 for(i32 n=0;n<3&&queued<high;n++){float pcm[chunk*2]{};const i32 frames=std::min(chunk,high-queued);if(!mix(pcm,frames)){a.stats[3]=1;return;}if(!SDL_PutAudioStreamData(a.stream,pcm,frames*8)){a.stats[3]=2;return;}a.stats[1]++;a.stats[2]+=frames;queued+=frames;}if(queued>=high)a.refill=false;
#else
 const MixerLock lock(impl->stream);if(error.empty()&&impl->pcm_error)error=impl->pcm_error_text.empty()?"Unable to supply native TH15 audio":impl->pcm_error_text;
#endif
}
void AudioDevice::suspend(bool value) {
 auto& a = *impl;
 const auto setPaused = [&](bool paused) {
  const MixerLock lock(a.stream);
  a.suspended = paused;
 };
 if (a.suspended != value && !eagler::audio::SetPlaybackPaused(a.stream, value, setPaused)) {
  // ApplicationState treats error as fatal. A refused switch can be retried.
  const std::string reason = SDL_GetError();
  SDL_LogWarn(SDL_LOG_CATEGORY_AUDIO, "Cannot %s TH15 audio: %s", value ? "pause" : "resume", reason.c_str());
  return;
 }
 // The Web effects pause bit survives replacement of the mixer.
 web_sfx::suspend(value);
}
bool AudioDevice::sound_available(u32 id)const{return id<impl->sounds.size()&&impl->sounds[id]!=nullptr;}
bool AudioDevice::sound_playing(u32 id){const MixerLock lock(impl->stream);auto* voice=impl->voice(id);return voice&&(web_sfx::contains(&voice->sound)?web_sfx::playing(&voice->sound):ma_sound_is_playing(&voice->sound));}
void AudioDevice::sound_stop(u32 id){const MixerLock lock(impl->stream);if(auto* voice=impl->voice(id)){web_sfx::stop(&voice->sound);ma_sound_stop(&voice->sound);}}
void AudioDevice::sound_position(u32 id,u32 frame){const MixerLock lock(impl->stream);if(auto* voice=impl->voice(id)){web_sfx::seek(&voice->sound,frame,44100);eagler::audio::SeekVoice(&voice->sound,frame);}}
void AudioDevice::sound_pan(u32 id,i32 value){const MixerLock lock(impl->stream);if(auto* voice=impl->voice(id)){const float pan=value>=0?1.f-std::pow(10.f,-float(value)/2000.f):std::pow(10.f,float(value)/2000.f)-1.f;web_sfx::pan(&voice->sound,pan);ma_sound_set_pan_mode(&voice->sound,ma_pan_mode_balance);ma_sound_set_pan(&voice->sound,pan);}}
void AudioDevice::sound_volume(u32 id,i32 value){const MixerLock lock(impl->stream);if(auto* voice=impl->voice(id)){web_sfx::volume(&voice->sound,amplitude(value));ma_sound_set_volume(&voice->sound,amplitude(value));}}
void AudioDevice::sound_play(u32 id,u32 flags){const MixerLock lock(impl->stream);
#if TH15_MULTIPLAYER
 if(impl->spectator_silent)return;
#endif
 if(auto* voice=impl->voice(id)){ma_sound_set_looping(&voice->sound,(flags&1)?MA_TRUE:MA_FALSE);if(!web_sfx::play(&voice->sound,flags&1))ma_sound_start(&voice->sound);}}
#if TH15_MULTIPLAYER
void AudioDevice::spectator_silent(bool value){
 auto& a=*impl;const MixerLock lock(a.stream);if(a.spectator_silent==value)return;a.spectator_silent=value;
 if(value){for(u32 n=0;n<a.sounds.size();n++)sound_stop(n);if(a.stream)SDL_ClearAudioStream(a.stream);}
 // Music uses the SDL mixer while effects have an independent browser lane.
 // Suppress only this viewer's output during restore/seek/pause.
 if(a.engine_ready)ma_engine_set_volume(&a.engine,value?0.f:1.f);
}
#endif
const u32* AudioDevice::statistics()const{auto& a=*impl;const MixerLock lock(a.stream);
#ifndef __EMSCRIPTEN__
 a.stats[1]=a.pcm_chunks;a.stats[2]=a.pcm_frames;a.stats[3]=a.pcm_error;
#endif
 a.stats[0]=a.ready;a.stats[4]=a.stream?std::max(0,SDL_GetAudioStreamQueued(a.stream))/8:0;a.stats[5]=u32(a.track);a.stats[6]=a.fade;a.stats[7]=a.current()?u32(std::round(ma_sound_get_volume(&a.current()->sound)*1000000.f)):0;a.stats[8]=a.music_paused;ma_uint64 cursor=0;if(a.current())ma_sound_get_cursor_in_pcm_frames(&a.current()->sound,&cursor);a.stats[9]=u32(cursor);a.stats[10]=a.layout.count();return a.stats;}
}
