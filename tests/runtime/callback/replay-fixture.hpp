#pragma once

#include "ReplayExtension.hpp"
#include "Touch.hpp"
#include <algorithm>
#include <array>
#include <cstdlib>

// These tests supply an already decoded replay. Reopening it would skip the
// recorded stage we want the production demo callback to restore.
namespace Touch
{
bool WasUsedThisRun() { return false; }
bool UsedTouchToBomb() { return false; }
bool UsedCheatMovementThisRun() { return false; }
void SetReplayUsageState(bool, bool, bool) {}
void BeginReplayTouchFrame() {}
void ApplyReplayTouchEvent(i32, f32, f32, u32, u32, u32) {}
i32 GetReplayTouchPoints(ReplayTouchPoint *, i32) { return 0; }
}
namespace ReplayExtension
{
void ClearPlayback() { std::abort(); }
std::size_t BaseFileSize(const u8 *, std::size_t size) { return size; }
static bool multiplayer = false;
static std::array<eagler::input::FrameInput, 3> players{};
void CaptureTouchState(bool, bool, bool) {}
void RecordFrame(i32, i32) {}
void RecordMultiplayerFrame(i32, i32, const eagler::input::FrameInput *, std::size_t) {}
void SetPlaybackFrame(i32, i32) {}
bool GetPlaybackTouchState(bool *, bool *, bool *) { return false; }
const TouchEvent *GetPlaybackTouchEvents(std::size_t *count) { *count = 0; return nullptr; }
bool GetMultiplayerPlaybackFrame(i32, i32, eagler::input::FrameInput *out, std::size_t count)
{
    if (!multiplayer) return false;
    std::copy_n(players.begin(), std::min(count, players.size()), out);
    return true;
}
}
