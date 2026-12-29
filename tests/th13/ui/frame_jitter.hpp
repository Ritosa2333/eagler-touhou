#pragma once

namespace th13test {
inline double jitter(unsigned i, double amplitude) {
    const unsigned h = (i * 2654435761u) >> 16;
    return ((h % 2001) / 1000. - 1.) * amplitude;
}
inline double callback_delta(unsigned i, double period, double amplitude) {
    return period + jitter(i + 1, amplitude) - jitter(i, amplitude);
}
}
