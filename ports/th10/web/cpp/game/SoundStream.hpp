#pragma once
#include "SoundBuffer.hpp"
namespace th10 {
struct SoundBufferDescription {u32 size,flags,bytes,reserved;const void* format;u8 algorithm[16];};
struct SoundStream : SoundBuffer {
    SoundBufferDescription description;
    void** device;
    u32 previous_play_cursor,played_bytes,write_cursor,silent,chunk_bytes;
    i32 update(bool loop,SoundBufferEnvironment& environment);
    i32 reset(SoundBufferEnvironment& environment);
};
#if UINTPTR_MAX == UINT32_MAX
static_assert(sizeof(SoundStream)==0x70);
#endif
struct NotifiedSoundStream : SoundStream {u32 notification_event,notification_busy;};
#if UINTPTR_MAX == UINT32_MAX
static_assert(sizeof(NotifiedSoundStream)==0x78);
#endif
}
