#pragma once
#include <array>
namespace desktop {
double NowMs() noexcept;
void* GetGLProcAddress(const char*) noexcept;
void ReportError(const char*) noexcept;
void Viewport(int& x,int& y,int& w,int& h);
void ToggleFullscreen();
bool LoadMusic(const unsigned char*,int);
void MusicAction(int,double);
void SetLevels(int,int);
void Sound(int);
int Measure();
std::array<int,8> Notes();
void Focus(bool);
}
