#pragma once

#include <cmath>

namespace eagler::audio {
// Title mixers express attenuation in hundredths of a decibel.
inline float DirectSoundGain(int level) {
    if (level <= -10000) return 0.f;
    return std::pow(10.f, float(level) / 2000.f);
}
}
