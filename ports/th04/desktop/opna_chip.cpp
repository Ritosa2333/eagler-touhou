// BSD 3-Clause License
//
// Copyright (c) 2021, Aaron Giles
// All rights reserved.
//
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions are met:
//
// 1. Redistributions of source code must retain the above copyright notice, this
//    list of conditions and the following disclaimer.
//
// 2. Redistributions in binary form must reproduce the above copyright notice,
//    this list of conditions and the following disclaimer in the documentation
//    and/or other materials provided with the distribution.
//
// 3. Neither the name of the copyright holder nor the names of its
//    contributors may be used to endorse or promote products derived from
//    this software without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
// AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
// IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
// DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
// FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
// DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
// SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
// CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
// OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
// OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

#include "opna_chip.hpp"

#include <algorithm>

namespace th04 {
namespace {

constexpr std::uint16_t kLogSine[] = {
    0x859, 0x6c3, 0x607, 0x58b, 0x52e, 0x4e4, 0x4a6, 0x471, 0x443, 0x41a, 0x3f5, 0x3d3, 0x3b5,
    0x398, 0x37e, 0x365, 0x34e, 0x339, 0x324, 0x311, 0x2ff, 0x2ed, 0x2dc, 0x2cd, 0x2bd, 0x2af,
    0x2a0, 0x293, 0x286, 0x279, 0x26d, 0x261, 0x256, 0x24b, 0x240, 0x236, 0x22c, 0x222, 0x218,
    0x20f, 0x206, 0x1fd, 0x1f5, 0x1ec, 0x1e4, 0x1dc, 0x1d4, 0x1cd, 0x1c5, 0x1be, 0x1b7, 0x1b0,
    0x1a9, 0x1a2, 0x19b, 0x195, 0x18f, 0x188, 0x182, 0x17c, 0x177, 0x171, 0x16b, 0x166, 0x160,
    0x15b, 0x155, 0x150, 0x14b, 0x146, 0x141, 0x13c, 0x137, 0x133, 0x12e, 0x129, 0x125, 0x121,
    0x11c, 0x118, 0x114, 0x10f, 0x10b, 0x107, 0x103, 0x0ff, 0x0fb, 0x0f8, 0x0f4, 0x0f0, 0x0ec,
    0x0e9, 0x0e5, 0x0e2, 0x0de, 0x0db, 0x0d7, 0x0d4, 0x0d1, 0x0cd, 0x0ca, 0x0c7, 0x0c4, 0x0c1,
    0x0be, 0x0bb, 0x0b8, 0x0b5, 0x0b2, 0x0af, 0x0ac, 0x0a9, 0x0a7, 0x0a4, 0x0a1, 0x09f, 0x09c,
    0x099, 0x097, 0x094, 0x092, 0x08f, 0x08d, 0x08a, 0x088, 0x086, 0x083, 0x081, 0x07f, 0x07d,
    0x07a, 0x078, 0x076, 0x074, 0x072, 0x070, 0x06e, 0x06c, 0x06a, 0x068, 0x066, 0x064, 0x062,
    0x060, 0x05e, 0x05c, 0x05b, 0x059, 0x057, 0x055, 0x053, 0x052, 0x050, 0x04e, 0x04d, 0x04b,
    0x04a, 0x048, 0x046, 0x045, 0x043, 0x042, 0x040, 0x03f, 0x03e, 0x03c, 0x03b, 0x039, 0x038,
    0x037, 0x035, 0x034, 0x033, 0x031, 0x030, 0x02f, 0x02e, 0x02d, 0x02b, 0x02a, 0x029, 0x028,
    0x027, 0x026, 0x025, 0x024, 0x023, 0x022, 0x021, 0x020, 0x01f, 0x01e, 0x01d, 0x01c, 0x01b,
    0x01a, 0x019, 0x018, 0x017, 0x017, 0x016, 0x015, 0x014, 0x014, 0x013, 0x012, 0x011, 0x011,
    0x010, 0x00f, 0x00f, 0x00e, 0x00d, 0x00d, 0x00c, 0x00c, 0x00b, 0x00a, 0x00a, 0x009, 0x009,
    0x008, 0x008, 0x007, 0x007, 0x007, 0x006, 0x006, 0x005, 0x005, 0x005, 0x004, 0x004, 0x004,
    0x003, 0x003, 0x003, 0x002, 0x002, 0x002, 0x002, 0x001, 0x001, 0x001, 0x001, 0x001, 0x001,
    0x001, 0x000, 0x000, 0x000, 0x000, 0x000, 0x000, 0x000, 0x000,
};

constexpr std::uint16_t kPower[] = {
    0x3fa, 0x3f5, 0x3ef, 0x3ea, 0x3e4, 0x3df, 0x3da, 0x3d4, 0x3cf, 0x3c9, 0x3c4, 0x3bf, 0x3b9,
    0x3b4, 0x3ae, 0x3a9, 0x3a4, 0x39f, 0x399, 0x394, 0x38f, 0x38a, 0x384, 0x37f, 0x37a, 0x375,
    0x370, 0x36a, 0x365, 0x360, 0x35b, 0x356, 0x351, 0x34c, 0x347, 0x342, 0x33d, 0x338, 0x333,
    0x32e, 0x329, 0x324, 0x31f, 0x31a, 0x315, 0x310, 0x30b, 0x306, 0x302, 0x2fd, 0x2f8, 0x2f3,
    0x2ee, 0x2e9, 0x2e5, 0x2e0, 0x2db, 0x2d6, 0x2d2, 0x2cd, 0x2c8, 0x2c4, 0x2bf, 0x2ba, 0x2b5,
    0x2b1, 0x2ac, 0x2a8, 0x2a3, 0x29e, 0x29a, 0x295, 0x291, 0x28c, 0x288, 0x283, 0x27f, 0x27a,
    0x276, 0x271, 0x26d, 0x268, 0x264, 0x25f, 0x25b, 0x257, 0x252, 0x24e, 0x249, 0x245, 0x241,
    0x23c, 0x238, 0x234, 0x230, 0x22b, 0x227, 0x223, 0x21e, 0x21a, 0x216, 0x212, 0x20e, 0x209,
    0x205, 0x201, 0x1fd, 0x1f9, 0x1f5, 0x1f0, 0x1ec, 0x1e8, 0x1e4, 0x1e0, 0x1dc, 0x1d8, 0x1d4,
    0x1d0, 0x1cc, 0x1c8, 0x1c4, 0x1c0, 0x1bc, 0x1b8, 0x1b4, 0x1b0, 0x1ac, 0x1a8, 0x1a4, 0x1a0,
    0x19c, 0x199, 0x195, 0x191, 0x18d, 0x189, 0x185, 0x181, 0x17e, 0x17a, 0x176, 0x172, 0x16f,
    0x16b, 0x167, 0x163, 0x160, 0x15c, 0x158, 0x154, 0x151, 0x14d, 0x149, 0x146, 0x142, 0x13e,
    0x13b, 0x137, 0x134, 0x130, 0x12c, 0x129, 0x125, 0x122, 0x11e, 0x11b, 0x117, 0x114, 0x110,
    0x10c, 0x109, 0x106, 0x102, 0x0ff, 0x0fb, 0x0f8, 0x0f4, 0x0f1, 0x0ed, 0x0ea, 0x0e7, 0x0e3,
    0x0e0, 0x0dc, 0x0d9, 0x0d6, 0x0d2, 0x0cf, 0x0cc, 0x0c8, 0x0c5, 0x0c2, 0x0be, 0x0bb, 0x0b8,
    0x0b5, 0x0b1, 0x0ae, 0x0ab, 0x0a8, 0x0a4, 0x0a1, 0x09e, 0x09b, 0x098, 0x094, 0x091, 0x08e,
    0x08b, 0x088, 0x085, 0x082, 0x07e, 0x07b, 0x078, 0x075, 0x072, 0x06f, 0x06c, 0x069, 0x066,
    0x063, 0x060, 0x05d, 0x05a, 0x057, 0x054, 0x051, 0x04e, 0x04b, 0x048, 0x045, 0x042, 0x03f,
    0x03c, 0x039, 0x036, 0x033, 0x030, 0x02d, 0x02a, 0x028, 0x025, 0x022, 0x01f, 0x01c, 0x019,
    0x016, 0x014, 0x011, 0x00e, 0x00b, 0x008, 0x006, 0x003, 0x000,
};

constexpr std::uint32_t kEgIncrement[64] = {
    0x00000000, 0x00000000, 0x10101010, 0x10101010, 0x10101010, 0x10101010, 0x11101110, 0x11101110,
    0x10101010, 0x10111010, 0x11101110, 0x11111110, 0x10101010, 0x10111010, 0x11101110, 0x11111110,
    0x10101010, 0x10111010, 0x11101110, 0x11111110, 0x10101010, 0x10111010, 0x11101110, 0x11111110,
    0x10101010, 0x10111010, 0x11101110, 0x11111110, 0x10101010, 0x10111010, 0x11101110, 0x11111110,
    0x10101010, 0x10111010, 0x11101110, 0x11111110, 0x10101010, 0x10111010, 0x11101110, 0x11111110,
    0x10101010, 0x10111010, 0x11101110, 0x11111110, 0x10101010, 0x10111010, 0x11101110, 0x11111110,
    0x11111111, 0x21112111, 0x21212121, 0x22212221, 0x22222222, 0x42224222, 0x42424242, 0x44424442,
    0x44444444, 0x84448444, 0x84848484, 0x88848884, 0x88888888, 0x88888888, 0x88888888, 0x88888888,
};

constexpr unsigned kLfoPeriod[8] = {109, 78, 72, 68, 63, 45, 9, 6};
constexpr std::uint8_t kPmShifts[8][8] = {
    {0x77, 0x77, 0x77, 0x77, 0x77, 0x77, 0x77, 0x77},
    {0x77, 0x77, 0x77, 0x77, 0x72, 0x72, 0x72, 0x72},
    {0x77, 0x77, 0x77, 0x72, 0x72, 0x72, 0x17, 0x17},
    {0x77, 0x77, 0x72, 0x72, 0x17, 0x17, 0x12, 0x12},
    {0x77, 0x77, 0x72, 0x17, 0x17, 0x17, 0x12, 0x07},
    {0x77, 0x77, 0x17, 0x12, 0x07, 0x07, 0x02, 0x01},
    {0x77, 0x77, 0x17, 0x12, 0x07, 0x07, 0x02, 0x01},
    {0x77, 0x77, 0x17, 0x12, 0x07, 0x07, 0x02, 0x01},
};
constexpr std::uint8_t kDetune[32][4] = {
    {0,0,1,2}, {0,0,1,2}, {0,0,1,2}, {0,0,1,2}, {0,1,2,2}, {0,1,2,3}, {0,1,2,3}, {0,1,2,3},
    {0,1,2,4}, {0,1,3,4}, {0,1,3,4}, {0,1,3,5}, {0,2,4,5}, {0,2,4,6}, {0,2,4,6}, {0,2,5,7},
    {0,2,5,8}, {0,3,6,8}, {0,3,6,9}, {0,3,7,10}, {0,4,8,11}, {0,4,8,12}, {0,4,9,13}, {0,5,10,14},
    {0,5,11,16}, {0,6,12,17}, {0,6,13,19}, {0,7,14,20}, {0,8,16,22}, {0,8,16,22}, {0,8,16,22}, {0,8,16,22},
};
// Packed operator inputs and carrier flags, indexed by B0.ALG.
constexpr unsigned kAlgorithms[8] = {0x035, 0x03a, 0x064, 0x071, 0x131, 0x313, 0x301, 0x380};
constexpr std::array<unsigned, 4> kOperatorOffset{{0, 8, 4, 12}};
constexpr unsigned kQuiet = 0x380;
constexpr int kSsgLevel[32] = {
    0, 32, 78, 141, 178, 222, 262, 306, 369, 441, 509, 585, 701, 836, 965, 1112, 1334, 1595, 1853,
    2146, 2576, 3081, 3576, 4135, 5000, 6006, 7023, 8155, 9963, 11976, 14132, 16382,
};

// Only attenuation 0..94 is reachable with the two unmodified level registers.
constexpr unsigned kRhythmVolume[] = {
    0xffff, 0xeabf, 0xd743, 0xc566, 0xb503, 0xa5fd, 0x9836, 0x8b94, 0x7fff,
    0x755f, 0x6ba1, 0x62b2, 0x5a81, 0x52fe, 0x4c1a, 0x45c9, 0x3fff, 0x3aaf, 0x35d0, 0x3158, 0x2d40,
    0x297e, 0x260c, 0x22e4, 0x1fff, 0x1d57, 0x1ae7, 0x18ab, 0x169f, 0x14be, 0x1305, 0x1171, 0xfff,
    0xeab, 0xd73, 0xc55, 0xb4f, 0xa5e, 0x982, 0x8b8, 0x7ff, 0x755, 0x6b9, 0x62a, 0x5a7, 0x52e,
    0x4c0, 0x45b, 0x3ff, 0x3aa, 0x35c, 0x314, 0x2d3, 0x296, 0x25f, 0x22d, 0x1ff, 0x1d4, 0x1ad,
    0x189, 0x169, 0x14a, 0x12f, 0x116, 0xff, 0xe9, 0xd6, 0xc4, 0xb4, 0xa4, 0x97, 0x8a, 0x7f, 0x74,
    0x6a, 0x61, 0x59, 0x51, 0x4b, 0x44, 0x3f, 0x39, 0x34, 0x30, 0x2c, 0x28, 0x25, 0x21, 0x1f, 0x1c,
    0x19, 0x17, 0x15, 0x13, 0x12,
};
static_assert(sizeof(kLogSine) / sizeof(kLogSine[0]) == 256);
static_assert(sizeof(kPower) / sizeof(kPower[0]) == 256);
static_assert(sizeof(kRhythmVolume) / sizeof(kRhythmVolume[0]) == 95);
constexpr unsigned kRomBounds[7] = {0x0000, 0x01c0, 0x0440, 0x1b80, 0x1d00, 0x1f80, 0x2000};
constexpr int kAdpcmSteps[49] = {
    16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107,
    118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544,
    598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552,
};
constexpr int kAdpcmIndex[8] = {-1, -1, -1, -1, 2, 5, 7, 9};

// C++17 leaves signed right shifts implementation-defined. Yamaha arithmetic
// takes the floor, including negative operator outputs and envelope deltas.
constexpr int asr(int value, unsigned bits) noexcept {
    return value >= 0 ? value >> bits : -1 - ((-1 - value) >> bits);
}

unsigned effective_rate(unsigned raw, unsigned ksr) noexcept {
    return raw == 0 ? 0 : std::min(63u, raw + ksr);
}

constexpr int exponential(unsigned attenuation) noexcept {
    return ((kPower[attenuation & 0xff] | 0x400) << 2) >> (attenuation >> 8);
}

constexpr std::uint32_t opn_phase_step(unsigned pitch, int dt, unsigned ml, unsigned pm, int raw_pm) noexcept {
    unsigned fnum = (pitch & 0x7ff) << 1;
    if (raw_pm != 0 && pm != 0) {
        const unsigned shifts = kPmShifts[pm][raw_pm < 0 ? -raw_pm : raw_pm];
        const unsigned upper = (pitch >> 4) & 0x7f;
        unsigned adj = (upper >> (shifts & 15)) + (upper >> (shifts >> 4));
        if (pm > 5) { adj <<= pm - 5; }
        fnum = (raw_pm < 0 ? fnum - (adj >> 2) : fnum + (adj >> 2)) & 0xfff;
    }
    const unsigned block = (pitch >> 11) & 7;
    return (((((fnum << block) >> 2) + static_cast<unsigned>(dt)) & 0x1ffff) * ml) >> 1;
}

static_assert(exponential(0) == 0x1fe8 && exponential(0x3ff) == 0x0200);
static_assert(opn_phase_step(0x3456, -3, 3, 5, -7) == 0xcdc3);
static_assert(opn_phase_step(0x3456, -3, 3, 5,  0) == 0xd01b);
static_assert(opn_phase_step(0x3456, -3, 3, 5,  7) == 0xd273);

unsigned channel_offset(unsigned channel) noexcept {
    return (channel / 3) * 0x100 + channel % 3;
}

} // namespace

void OpnaChip::Envelope::attack(bool restart) noexcept {
    if (state == Eg::Attack) { return; }
    state = Eg::Attack;
    if (ssg_enabled && !restart) { inverted = (ssg_mode & 4) != 0; }
    if (rates[0] >= 62) { attenuation = 0; }
}

void OpnaChip::Envelope::key(bool on) noexcept {
    if (keyed == on) { return; }
    keyed = on;
    if (on) {
        attack(false);
    } else if (state != Eg::Release) {
        state = Eg::Release;
        if (ssg_enabled && inverted) {
            attenuation = (0x200u - attenuation) & 0x3ff;
            inverted = false;
        }
    }
}

void OpnaChip::Envelope::clock(std::uint32_t counter) noexcept {
    if (!ssg_enabled) {
        inverted = false;
    } else if ((attenuation & 0x200) != 0) {
        if ((ssg_mode & 1) != 0) {
            inverted = ((ssg_mode ^ (ssg_mode << 1)) & 4) != 0;
            if (state != Eg::Attack) { attenuation = inverted ? 0x200 : 0x3ff; }
        } else {
            inverted ^= (ssg_mode & 2) != 0;
            if (state == Eg::Decay || state == Eg::Sustain) { attack(true); }
        }
        if (state == Eg::Release) { attenuation = 0x3ff; }
    }
    if ((counter & 3) != 0) { return; }
    if (state == Eg::Attack && attenuation == 0) { state = Eg::Decay; }
    if (state == Eg::Decay && attenuation >= sustain) { state = Eg::Sustain; }

    const auto rate = rates[static_cast<unsigned>(state)];
    const auto shift = rate >> 2;
    counter = (counter >> 2) << shift;
    if ((counter & 0x7ff) != 0) { return; }
    const unsigned index = (counter >> std::max(11u, shift)) & 7;
    const unsigned inc = (kEgIncrement[rate] >> (index * 4)) & 15;
    if (state == Eg::Attack) {
        if (rate < 62) { attenuation -= ((attenuation + 1) * inc + 15) >> 4; }
    } else if (!ssg_enabled || attenuation < 0x200) {
        attenuation = std::min(0x3ffu, attenuation + (ssg_enabled ? 4 * inc : inc));
    }
}

void OpnaChip::Operator::clock(std::uint32_t counter, int raw_pm) noexcept {
    envelope.clock(counter);
    const auto step = (pm != 0 && raw_pm != 0)
        ? opn_phase_step(block_freq, detune, multiple, pm, raw_pm) : phase_step;
    phase = (phase + step) & 0xfffff;
}

int OpnaChip::Operator::volume(int modulation, unsigned am_offset) const noexcept {
    if (envelope.attenuation > kQuiet) { return 0; }
    const unsigned angle = (phase >> 10) + static_cast<unsigned>(modulation);
    const unsigned index = ((angle & 0x100) != 0 ? ~angle : angle) & 0xff;
    unsigned env = envelope.attenuation;
    if (envelope.inverted) { env = (0x200u - env) & 0x3ff; }
    const unsigned atten = kLogSine[index] + (std::min(0x3ffu, env + total_level + (am ? am_offset : 0)) << 2);
    const int level = exponential(atten);
    return (angle & 0x200) != 0 ? -level : level;
}

int OpnaChip::FmChannel::render(unsigned am_offset) noexcept {
    int out[8]{};
    const int fb = feedback != 0 ? asr(feedback0 + feedback1, 10 - feedback) : 0;
    feedback_in = out[1] = operators[0].volume(fb, am_offset);
    const unsigned route = kAlgorithms[algorithm];
    // The modulator's signed output is divided by two in the 10-bit lookup
    // phase domain (not a floating-point depth applied to a normalized sine).
    out[2] = operators[1].volume(asr(out[route & 1], 1), am_offset);
    out[5] = out[1] + out[2];
    out[3] = operators[2].volume(asr(out[(route >> 1) & 7], 1), am_offset);
    out[6] = out[1] + out[3];
    out[7] = out[2] + out[3];
    int sample = asr(operators[3].volume(asr(out[(route >> 4) & 7], 1), am_offset), 1);
    for (unsigned i = 1; i <= 3; ++i) {
        if ((route & (1u << (6 + i))) != 0) {
            sample = std::clamp(sample + asr(out[i], 1), -32768, 32767);
        }
    }
    return sample;
}

int OpnaChip::Ssg::clock() noexcept {
    for (unsigned i = 0; i < 3; ++i) {
        const unsigned period = regs[i * 2] | ((regs[i * 2 + 1] & 15u) << 8);
        if (++tone_count[i] >= period) { tone_count[i] = 0; tone_state[i] ^= 1; }
    }
    ++noise_count;
    if ((noise_count >> 1) >= (regs[6] & 31u) && noise_count != 1) {
        noise_state = (noise_state | (((noise_state ^ (noise_state >> 3)) & 1u) << 17)) >> 1;
        noise_count = 0;
    }
    if (++envelope_count >= (regs[11] | (unsigned{regs[12]} << 8))) {
        ++envelope_state;
        envelope_count = 0;
    }

    const unsigned shape = regs[13];
    const unsigned cont = (shape >> 3) & 1, alt = (shape >> 1) & 1;
    unsigned attack = (shape >> 2) & 1;
    unsigned envelope;
    if (((shape & 1) != 0 || cont == 0) && envelope_state >= 32) {
        envelope_state = 32;
        envelope = ((attack ^ alt) & cont) * 31;
    } else {
        attack ^= alt & (envelope_state >> 5);
        envelope = (envelope_state & 31) ^ (attack != 0 ? 0u : 31u);
    }

    int mix = 0;
    for (unsigned i = 0; i < 3; ++i) {
        const auto mixer = regs[7];
        if (((tone_state[i] | (mixer >> i)) & (noise_state | (mixer >> (i + 3))) & 1) == 0) { continue; }
        const unsigned reg = regs[8 + i];
        const unsigned amplitude = reg & 15;
        mix += kSsgLevel[(reg & 16) != 0 ? envelope : amplitude == 0 ? 0 : 2 * amplitude + 1];
    }
    return mix;
}

OpnaChip::OpnaChip() noexcept { reset(); }

void OpnaChip::reset() noexcept {
    regs_ = {};
    for (unsigned i = 0; i < 6; ++i) { regs_[0xb4 + channel_offset(i)] = 0xc0; }
    fm_ = {};
    ssg_ = {};
    for (auto& voice : rhythm_) {
        voice.pos = voice.nibble = 0;
        voice.accumulator = voice.index = 0;
        voice.playing = false;
        voice.reg = rom_present_ ? 0xdf : 0;
    }
    rhythm_level_ = rom_present_ ? 63 : 0;
    held_fm_ = previous_ = current_ = {};
    held_ssg_ = 0;
    resample_phase_ = resample_rate_ = env_counter_ = lfo_counter_ = 0;
    prepare_count_ = fm_hold_ = ssg_hold_ = 0;
    prescale_ = 6;
    irq_enable_ = 0x1f;
    dirty_ = true;
}

void OpnaChip::write_low(std::uint8_t reg, std::uint8_t val) noexcept {
    if (reg < 0x10) {
        ssg_.regs[reg] = val;
        if (reg == 0x0d) { ssg_.envelope_state = 0; }
    } else if (reg < 0x20) {
        write_rhythm(reg, val);
    } else if (reg == 0x29) {
        irq_enable_ = val;
    } else if (reg == 0x2d || reg == 0x2e || reg == 0x2f) {
        const unsigned next = reg == 0x2d ? 6 : reg == 0x2f ? 2 : prescale_ == 6 ? 3 : prescale_;
        if (next != prescale_) { prescale_ = next; fm_hold_ = ssg_hold_ = 0; }
    } else {
        write_fm(reg, val);
    }
}

void OpnaChip::write_high(std::uint8_t reg, std::uint8_t val) noexcept {
    if (reg > 0x10) { write_fm(0x100u + reg, val); }
}

void OpnaChip::write_fm(unsigned address, std::uint8_t value) noexcept {
    if ((address & 0xf0) == 0xa0) {
        if ((address & 3) == 3) { return; }
        const unsigned latch = (address & 0x100) | 0xb8 | ((address >> 3) & 1);
        if ((address & 4) != 0) {
            regs_[latch] = value | 0x80;
        } else if ((regs_[latch] & 0x80) != 0) {
            dirty_ |= regs_[address] != value || regs_[address | 4] != (regs_[latch] & 0x3f);
            regs_[address] = value;
            regs_[address | 4] = regs_[latch] & 0x3f;
            regs_[latch] = 0;
        }
        return;
    }
    if ((address & 0xf8) == 0xb8) { return; }
    dirty_ |= regs_[address] != value;
    regs_[address] = value;
    if (address != 0x28 || (value & 3) == 3) { return; }
    auto& channel = fm_[(value & 3) + ((value & 4) != 0 ? 3 : 0)];
    for (unsigned i = 0; i < 4; ++i) {
        auto& op = channel.operators[i];
        const bool on = (value & (0x10u << i)) != 0;
        // Retain a key-off edge when PMD writes off and on between chip clocks.
        op.pending_off |= op.key_live && !on;
        dirty_ |= op.key_live != on;
        op.key_live = on;
    }
}

void OpnaChip::prepare_fm() noexcept {
    for (unsigned i = 0; i < fm_.size(); ++i) {
        auto& c = fm_[i];
        const unsigned offset = channel_offset(i);
        const unsigned alg = regs_[0xb0 + offset], pan = regs_[0xb4 + offset];
        c.algorithm = alg & 7;
        c.feedback = (alg >> 3) & 7;
        c.pan = pan >> 6;
        c.am = (pan >> 4) & 3;
        c.active = false;
        for (unsigned j = 0; j < 4; ++j) {
            auto& op = c.operators[j];
            const unsigned slot = offset + kOperatorOffset[j];
            unsigned f = 0xa0 + offset;
            if (i == 2 && j < 3 && (regs_[0x27] & 0xc0) != 0) {
                constexpr unsigned kSpecial[3] = {0xa9, 0xaa, 0xa8};
                f = kSpecial[j];
            }
            op.block_freq = (unsigned{regs_[f + 4]} << 8) | regs_[f];
            const unsigned keycode = (((op.block_freq >> 10) & 15) << 1)
                | ((0xfe80u >> ((op.block_freq >> 7) & 15)) & 1);
            const unsigned dt_ml = regs_[0x30 + slot], ks_ar = regs_[0x50 + slot];
            const unsigned am_dr = regs_[0x60 + slot], sl_rr = regs_[0x80 + slot];
            const unsigned dt = (dt_ml >> 4) & 7;
            op.detune = kDetune[keycode][dt & 3] * ((dt & 4) != 0 ? -1 : 1);
            op.multiple = std::max(1u, (dt_ml & 15) * 2);
            op.pm = pan & 7;
            op.phase_step = opn_phase_step(op.block_freq, op.detune, op.multiple, op.pm, 0);
            op.total_level = (regs_[0x40 + slot] & 127u) << 3;
            op.am = (am_dr & 0x80) != 0;
            auto& eg = op.envelope;
            const unsigned ksr = keycode >> ((ks_ar >> 6) ^ 3);
            eg.rates = {{effective_rate((ks_ar & 31) * 2, ksr), effective_rate((am_dr & 31) * 2, ksr),
                         effective_rate((regs_[0x70 + slot] & 31) * 2, ksr), effective_rate((sl_rr & 15) * 4 + 2, ksr)}};
            const auto sl = sl_rr >> 4;
            eg.sustain = (sl | ((sl + 1) & 16)) << 5;
            eg.ssg_enabled = (regs_[0x90 + slot] & 8) != 0;
            eg.ssg_mode = regs_[0x90 + slot] & 7;
            if (op.pending_off) { eg.key(false); op.pending_off = false; }
            if (op.key_live && !eg.keyed) { op.phase = 0; }
            eg.key(op.key_live);
            c.active |= eg.state != Eg::Release || eg.attenuation < kQuiet;
        }
    }
    dirty_ = false;
    prepare_count_ = 0;
}

void OpnaChip::clock_fm() noexcept {
    if (dirty_ || prepare_count_ >= 4096) { prepare_fm(); }
    else { ++prepare_count_; }
    if ((++env_counter_ & 3) == 3) { ++env_counter_; }

    unsigned am = 63;
    int pm = 0;
    if ((regs_[0x22] & 8) == 0) {
        lfo_counter_ = 0;
    } else {
        const unsigned subcount = lfo_counter_++ & 255;
        if (subcount >= kLfoPeriod[regs_[0x22] & 7]) { lfo_counter_ += 0x101 - subcount; }
        am = (lfo_counter_ >> 8) & 63;
        if ((lfo_counter_ & 0x4000) == 0) { am ^= 63; }
        pm = (lfo_counter_ >> 10) & 7;
        if ((lfo_counter_ & 0x2000) != 0) { pm ^= 7; }
        if ((lfo_counter_ & 0x4000) != 0) { pm = -pm; }
    }

    Stereo mix{};
    for (unsigned i = 0; i < fm_.size(); ++i) {
        auto& c = fm_[i];
        c.feedback0 = c.feedback1;
        c.feedback1 = c.feedback_in;
        for (auto& op : c.operators) { op.clock(env_counter_, pm); }
        if (!c.active || (i >= 3 && (irq_enable_ & 0x80) == 0)) { continue; }
        const int sample = c.render((am << 1) >> ((1u << (c.am ^ 3)) - 1));
        if ((c.pan & 2) != 0) { mix[0] += sample; }
        if ((c.pan & 1) != 0) { mix[1] += sample; }
    }
    if (rom_present_) {
        if ((env_counter_ & 3) == 0) { clock_rhythm_rom(); }
        mix_rhythm_rom(mix);
    }
    for (unsigned side = 0; side < 2; ++side) { held_fm_[side] = std::clamp(2 * mix[side], -32768, 32767); }
}

bool OpnaChip::set_rhythm_rom(const std::uint8_t* bytes, std::size_t size) noexcept {
    if (bytes == nullptr || size == 0) {
        rom_present_ = false;
    } else {
        if (size != rhythm_rom_.size()) { return false; }
        std::copy_n(bytes, size, rhythm_rom_.begin());
        rom_present_ = true;
    }
    rhythm_level_ = rom_present_ ? 63 : 0;
    for (auto& drum : rhythm_) { drum.playing = false; drum.reg = rom_present_ ? 0xdf : 0; }
    return true;
}

bool OpnaChip::set_rhythm_sample(std::size_t voice, std::uint32_t rate,
                                 const std::int16_t* samples, std::size_t count) {
    if (voice >= rhythm_.size() || rate == 0 || samples == nullptr || count == 0 || count >= 0x100000) {
        return false;
    }
    auto& drum = rhythm_[voice];
    drum.pcm.assign(samples, samples + count);
    drum.step = std::max<std::uint64_t>(1, std::uint64_t{rate} * 1024 * clocks_per_sample / clock_hz);
    drum.playing = false;
    return true;
}

void OpnaChip::write_rhythm(unsigned reg, std::uint8_t value) noexcept {
    if (reg == 0x10) {
        for (unsigned i = 0; i < rhythm_.size(); ++i) {
            if ((value & (1u << i)) == 0) { continue; }
            auto& drum = rhythm_[i];
            drum.playing = (value & 0x80) == 0 && (rom_present_ || !drum.pcm.empty());
            drum.nibble = kRomBounds[i] * 2;
            drum.accumulator = drum.index = 0;
            drum.pos = 0;
        }
    } else if (reg == 0x11) {
        rhythm_level_ = (value ^ 63u) & 63;
    } else if (reg >= 0x18 && reg <= 0x1d) {
        rhythm_[reg - 0x18].reg = value;
    }
}

void OpnaChip::clock_rhythm_rom() noexcept {
    // The two short high-numbered ROM voices run on alternate ADPCM-A ticks.
    const unsigned voices = (env_counter_ & 4) != 0 ? 4 : 6;
    for (unsigned i = 0; i < voices; ++i) {
        auto& drum = rhythm_[i];
        if (!drum.playing) { continue; }
        if (drum.nibble >= kRomBounds[i + 1] * 2) {
            drum.playing = false;
            drum.accumulator = 0;
            continue;
        }
        const unsigned byte = rhythm_rom_[drum.nibble / 2];
        const unsigned data = ((drum.nibble++ & 1) != 0 ? byte : byte >> 4) & 15;
        const int delta = static_cast<int>(2 * (data & 7) + 1) * kAdpcmSteps[drum.index] / 8;
        drum.accumulator = (drum.accumulator + ((data & 8) != 0 ? -delta : delta) + 4096) & 0xfff;
        drum.index = std::clamp(drum.index + kAdpcmIndex[data & 7], 0, 48);
    }
}

void OpnaChip::mix_rhythm_rom(Stereo& mix) const noexcept {
    for (const auto& drum : rhythm_) {
        const unsigned level = rhythm_level_ + ((drum.reg ^ 31) & 31);
        if (!drum.playing || level >= 63) { continue; }
        const int accum = drum.accumulator >= 2048 ? drum.accumulator - 4096 : drum.accumulator;
        const int sample = asr(accum * 16 * (15 - static_cast<int>(level & 7)), 5 + (level >> 3)) & ~3;
        if ((drum.reg & 0x80) != 0) { mix[0] += sample; }
        if ((drum.reg & 0x40) != 0) { mix[1] += sample; }
    }
}

void OpnaChip::mix_rhythm_pcm(Stereo& mix) noexcept {
    for (auto& drum : rhythm_) {
        if (!drum.playing) { continue; }
        const auto index = drum.pos >> 10;
        if (index >= drum.pcm.size()) { drum.playing = false; continue; }
        const unsigned level = rhythm_level_ + ((drum.reg ^ 31) & 31);
        const int sample = asr(drum.pcm[static_cast<std::size_t>(index)] * static_cast<int>(kRhythmVolume[level] >> 4), 12);
        drum.pos += drum.step;
        if ((drum.reg & 0x80) != 0) { mix[0] += sample; }
        if ((drum.reg & 0x40) != 0) { mix[1] += sample; }
    }
}

void OpnaChip::generate_stereo(std::int32_t& out_l, std::int32_t& out_r) noexcept {
    // The reference runs a clock/8 stream. Integrate each held output for the
    // same number of master-clock slices without generating 18 stereo frames.
    constexpr unsigned slices = clocks_per_sample / 8;
    Stereo mix{};
    for (unsigned left = slices; left != 0;) {
        if (fm_hold_ == 0) { clock_fm(); fm_hold_ = 3 * prescale_; }
        const unsigned weight = std::min(left, fm_hold_);
        for (unsigned side = 0; side < 2; ++side) { mix[side] += held_fm_[side] * static_cast<int>(weight); }
        fm_hold_ -= weight;
        left -= weight;
    }
    int psg = 0;
    const unsigned hold = prescale_ == 6 ? 4 : prescale_ == 3 ? 2 : 1;
    for (unsigned left = slices; left != 0;) {
        if (ssg_hold_ == 0) { held_ssg_ = ssg_.clock(); ssg_hold_ = hold; }
        const unsigned weight = std::min(left, ssg_hold_);
        psg += held_ssg_ * static_cast<int>(weight);
        ssg_hold_ -= weight;
        left -= weight;
    }
    const auto mono = static_cast<int>((static_cast<std::int64_t>(psg) * 2 / (3 * slices))
        * psg_gain_num_ / psg_gain_den_);
    for (auto& sample : mix) { sample = sample / static_cast<int>(slices) + mono; }
    if (!rom_present_) { mix_rhythm_pcm(mix); }
    out_l = mix[0];
    out_r = mix[1];
}

void OpnaChip::render_resampled(std::uint32_t rate, float& out_l, float& out_r) noexcept {
    if (rate == 0) { out_l = out_r = 0; return; }
    if (resample_rate_ != rate) {
        resample_rate_ = rate;
        resample_phase_ = 0;
        generate_stereo(current_[0], current_[1]);
        previous_ = current_;
    }
    const auto denominator = std::uint64_t{clocks_per_sample} * rate;
    while (resample_phase_ >= denominator) {
        previous_ = current_;
        generate_stereo(current_[0], current_[1]);
        resample_phase_ -= denominator;
    }
    const auto t = static_cast<float>(resample_phase_) / static_cast<float>(denominator);
    out_l = (previous_[0] + t * (current_[0] - previous_[0])) / 32768.0f;
    out_r = (previous_[1] + t * (current_[1] - previous_[1])) / 32768.0f;
    resample_phase_ += clock_hz;
}

bool OpnaChip::has_active_voices() const noexcept {
    for (unsigned i = 0; i < fm_.size(); ++i) {
        if (i >= 3 && (irq_enable_ & 0x80) == 0) { break; }
        for (const auto& op : fm_[i].operators) {
            if (op.key_live || op.envelope.attenuation < kQuiet) { return true; }
        }
    }
    for (const auto& drum : rhythm_) { if (drum.playing) { return true; } }
    return (ssg_.regs[8] & 31) != 0 || (ssg_.regs[9] & 31) != 0 || (ssg_.regs[10] & 31) != 0;
}

void OpnaChip::set_psg_gain(std::uint16_t numerator, std::uint16_t denominator) noexcept {
    psg_gain_den_ = std::max<unsigned>(1, denominator);
    psg_gain_num_ = std::min<unsigned>(numerator, psg_gain_den_);
}

} // namespace th04
