#pragma once
#include "Platform.hpp"
#include <array>
namespace th5w {
class CPMDPlayer {
public:
 static bool Initialize(HWND){return true;}
 static bool LoadPMDData(unsigned char*,int,const char* stem);
 static bool AkyuAvailable();
 static bool UnloadPMDData(){web::MusicAction(0);return true;}
 static std::array<int,8> PianoNotes(){
  std::array<int,8> notes; notes.fill(255);
#ifdef __EMSCRIPTEN__
  EM_ASM({const notes=Module.eaglerAudio?.piano?.();for(let i=0;i<8;i++)HEAP32[($0>>2)+i]=notes?.[i]??255;},notes.data());
#endif
  return notes;
 }
 static int Measure(){
#ifdef __EMSCRIPTEN__
  return EM_ASM_INT({return Module.eaglerAudio?.measure?.() ?? -1;});
#else
  return th04_desktop::AudioMeasure();
#endif
 }
 static void Play(){web::MusicAction(1);}
 static void Pause(){web::MusicAction(2);}
 static void Resume(){web::MusicAction(3);}
 static void Finalize(){web::MusicAction(0);}
 static void SetFrequency(int hz){web::MusicAction(4,hz/44100.);}
 static void SetVolume(float volume){web::MusicAction(5,volume/100.);}
 static void FadeOut(int speed){web::MusicAction(6,double(speed));}
 static void SetEffectVolume(int percent){web::MusicAction(8,percent/100.);}
 static void OnDeactivate(){
#ifdef __EMSCRIPTEN__
  EM_ASM({Module.eaglerAudio?.focus(false);});
#else
  web::MusicAction(2);
#endif
 }
 static void OnActivate(){
#ifdef __EMSCRIPTEN__
  EM_ASM({Module.eaglerAudio?.focus(true);});
#else
  web::MusicAction(3);
#endif
 }
 static void SetPlayThreadPriority(int){}
 static bool FillSoftwareBuffer(int){return true;}
};
class CSoundEffect {
public:
 bool Initialize(HWND){return true;}
 void PlaySound(int index){web::PlaySound(index);}
};
}
