#pragma once
#include "ReplayExtension.hpp"

namespace ReplayExtension
{
void DebugResetMultiplayerPlaybackAudit();
void DebugExpectMultiplayerPlaybackFrame(i32 stage, i32 frame,
                                         const eagler::input::FrameInput *inputs,
                                         std::size_t count);
int DebugAuditMultiplayerPlaybackFrame(i32 stage, i32 frame,
                                       const eagler::input::FrameInput *inputs,
                                       std::size_t count);
u32 DebugExpectedMultiplayerPlaybackFrames();
u32 DebugComparedMultiplayerPlaybackFrames();
bool DebugMultiplayerPlaybackMismatch();
u32 DebugExpectedMultiplayerPlaybackCoverage();
}
