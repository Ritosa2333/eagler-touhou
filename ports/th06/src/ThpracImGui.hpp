#pragma once

#ifdef TH_ENABLE_THPRAC

#include <cstdint>

#include <imgui.h>

union SDL_Event;

namespace ThpracImGui
{
enum class Locale
{
    ZhCN,
    EnUS,
    JaJP,
};

void Render(std::uint16_t buttons, bool updated, float delta);
void Shutdown();
double Interval();
bool ConsumeScreenshot();
bool RedrawWholeFrame();
void ProcessEvent(const SDL_Event &event);
void ProcessLogicalPointer(int type, float x, float y);
bool RouteTouchPointer(unsigned type, std::int64_t id, float x, float y, bool logical, float* gameDownX=nullptr, float* gameDownY=nullptr);
void CancelLogicalPointers();
}
#endif
