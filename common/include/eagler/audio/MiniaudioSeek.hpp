#pragma once

#include <cmath>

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

// Save the next position to mix, not the decoder's read-ahead. At unity
// speed and equal sample rates the node clock counts the input frames we
// have used, including any completed loops. If a seek is still pending,
// SeekVoice left no cached frames and the source reports its target.
inline ma_result VoicePosition(const ma_sound* sound, ma_uint32 rate, double& seconds) {
    if (!rate) return MA_INVALID_ARGS;
    ma_uint64 frame = 0;
    const auto result = ma_sound_get_cursor_in_pcm_frames(sound, &frame);
    if (result != MA_SUCCESS) return result;
    if (sound->processingCacheFramesRemaining && ma_sound_get_pitch(sound) == 1.f &&
        rate == ma_engine_get_sample_rate(ma_sound_get_engine(sound))) {
        frame = ma_sound_get_time_in_pcm_frames(sound);
        if (ma_sound_is_looping(sound)) {
            ma_uint64 begin, end;
            ma_data_source_get_loop_point_in_pcm_frames(ma_sound_get_data_source(sound), &begin, &end);
            if (begin < end && frame >= end) frame = begin + (frame - begin) % (end - begin);
        }
    }
    seconds = double(frame) / rate;
    // Restoring truncates seconds * rate. Avoid losing a frame to division.
    if (seconds * rate < double(frame)) seconds = std::nextafter(seconds, seconds + 1.);
    return MA_SUCCESS;
}

} // namespace eagler::audio
