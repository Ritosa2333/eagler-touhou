#include "pmd_synth.hpp"
#include "efs_beeper.hpp"
#include <algorithm>
#include <optional>

// An AudioWorklet owns one instance. All calls, including loads, are serialized
// on its rendering thread. No SDL or DOM and no allocation in the mix path.
namespace {
std::optional<th04::PmdSynth> synth;
std::optional<th04::EfsBeeper> beeper;
std::uint8_t input[65536];
std::int16_t output[2 * 128];
}

extern "C" {
std::uint8_t* opna_init(int hz) {
    synth.emplace(hz);
    beeper.emplace(hz);
    return input;
}

int opna_load(int bank, unsigned length) {
    if (!length || length > sizeof(input)) return 0;
    if (bank == 2) return beeper->load(input, length);
    return bank == 1 ? synth->load_efc(input, length) : synth->load_pmd(input, length);
}

void opna_command(int command, float value) {
    switch (command) {
    case 0: synth->stop_bgm(); break;
    case 1:
    case 3: synth->set_paused(false); break;
    case 2: synth->set_paused(true); break;
    case 5: synth->set_bgm_volume(std::clamp(value, 0.0f, 1.0f)); break;
    case 6:
        if (value > 0 && value <= 255) synth->start_fadeout(4.7f / value);
        break;
    case 9:
        synth->play_se_id(0);
        if (value >= 1 && value <= 15) beeper->play(static_cast<int>(value));
        break;
    case 7:
        beeper->stop();
        if (value >= 1 && value <= 15) synth->play_se_id(static_cast<int>(value));
        break;
    case 8: synth->set_se_volume(value); beeper->volume(value); break;
    }
}

int opna_measure() { return synth->measure(); }
std::int16_t* opna_render(unsigned frames) {
    frames = std::min(frames, 128u);
    synth->render_stereo_i16(output, frames);
    beeper->mix(output, frames);
    return output;
}
}
