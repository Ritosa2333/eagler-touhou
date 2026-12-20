#pragma once
namespace th5w::web::graphics {
struct Offset { float x0=0, y0=0, x1=0, y1=0; };
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
void BeginMotion(bool enabled);
void EndMotion();
bool MotionPhase(int phase,bool redraw);
bool Recording();
void PlayfieldShake(int x,int y);
void BeginTerrain();
void EndTerrain(int left,int bottom,Offset scroll);
void PelletShadow(const float* rgb);
void Forget(const void* slot);
Offset Track(const void* slot,float x,float y,bool snapped=false);
Offset Follow(const void* slot);
class Motion {
    Offset saved;
public:
    explicit Motion(Offset value);
    Motion(const void* slot,float x,float y):Motion(Track(slot,x,y)) {}
    ~Motion();
};
#else
inline void PlayfieldShake(int,int){}
inline void Forget(const void*){}
inline Offset Track(const void*,float,float){return {};}
inline Offset Follow(const void*){return {};}
struct Motion { Motion(Offset){} Motion(const void*,float,float){} };
#endif
}
