#pragma once
struct SDL_Window;
namespace playerfront {
enum Pass { Base, Player, Focus, Cover };
inline Pass pass=Base;
inline bool requested=false, active=false;
inline unsigned focusID=0;
inline float px=0,py=0;
void begin(bool play);
void position(float x,float y);
void group(Pass);
void paint(SDL_Window* window,bool flipped);
void shutdown();
bool capture(unsigned width,unsigned height,unsigned parent);
void restore(unsigned parent,unsigned src,unsigned dst);
}
