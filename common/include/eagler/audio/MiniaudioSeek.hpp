#pragma once

namespace eagler::audio {

// Include after the port's miniaudio.h. The caller owns the mixer or holds
// its stream lock. A seek moves the data source on the next mix, but that
// mix still drains the voice's read-ahead before reading the new position.
inline ma_result SeekVoice(ma_sound* sound, ma_uint64 frame) {
    const auto result = ma_sound_seek_to_pcm_frame(sound, frame);
    if (result == MA_SUCCESS) {
        // This version has no public flush for the per-sound input cache.
        sound->processingCacheFramesRemaining = 0;
        ma_resampler_reset(&sound->engineNode.resampler);
    }
    return result;
}

} // namespace eagler::audio
