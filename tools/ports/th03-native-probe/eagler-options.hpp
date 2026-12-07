#pragma once

#include "th03/app/classic/persistence/classic_config.hpp"

namespace th03::eagler_options {
inline bool room_preview = false;
inline bool rapid_fire = true;
inline bool focus_movement = true;
inline bool smooth_motion = false;
inline bool reduced_flash = false;
inline app::ClassicMusicSource music_source = app::ClassicMusicSource::frontend;

inline void apply(const app::ClassicConfigOptions &options) noexcept
{
	rapid_fire = options.rapid_fire;
	focus_movement = options.focus_movement;
	smooth_motion = options.smooth_motion;
	reduced_flash = options.reduced_flash;
	music_source = options.music_source;
}
}
