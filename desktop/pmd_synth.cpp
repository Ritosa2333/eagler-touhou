// SPDX-License-Identifier: AGPL-3.0-only
// PMD register sequencing and SSG percussion data adapted from pmd-core.
#include "pmd_synth.hpp"

#include <algorithm>
#include <cmath>
#include <initializer_list>
#include <new>
#include <utility>

namespace th04 {
namespace {

constexpr int kClock = OpnaChip::clock_hz;
constexpr int kTimerAClocks = OpnaChip::clocks_per_sample * 1024;
constexpr int kTimerBPrescale = OpnaChip::clocks_per_sample * 16;
constexpr int kTempoConstant = 0x112c;
constexpr double kTau = 6.2831853071795864769;
constexpr std::size_t kActionLimit = 4096;

// PMD driver operands, indexed by opcode - 0xb0. FC/C0 have selector-dependent
// sizes; DA has a shorter form on rhythm/P86. Unsupported effects still use
// their full driver command widths. Below B1 there is no known width.
constexpr std::array<int, 80> kOperands{{
    -1, 1, 1, 1, 16, 2, 1, 1, 2, 1, 1, 1, 1, 2, 1, 4, // Bx
     1, 0, 1, 2,  1, 1, 6, 3, 3, 1, 1, 1, 1, 5, 6, 1, // Cx
     1, 1, 1, 1,  1, 2, 2, 1, 1, 1, 3, 1, 1, 1, 1, 1, // Dx
     1, 1, 1, 1,  1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, // Ex
     4, 1, 4, 0,  0, 1, 0, 2, 4, 2, 2, 0, 1, 1, 1, 1, // Fx
}};
constexpr std::array<std::size_t, 11> kPartOrder{{6, 7, 8, 3, 4, 5, 0, 1, 2, 10, 9}};
constexpr std::array<int, 12> kFmPitch{{618, 655, 694, 735, 779, 825, 874, 926, 981, 1040, 1102, 1167}};
constexpr std::array<int, 12> kSsgPitch{{3816, 3602, 3400, 3209, 3029, 2859, 2698, 2547, 2404, 2269, 2142, 2022}};
constexpr std::array<int, 4> kSlotOffset{{0, 8, 4, 12}};
constexpr std::array<int, 8> kCarriers{{8, 8, 8, 8, 10, 14, 14, 15}};
// Grouped by register, with each group stored in PMD file order (1,3,2,4).
constexpr std::uint8_t kFallbackPatch[25] = {
    2, 3, 1, 1, 27, 36, 5, 12, 31, 31, 30, 31, 17, 16, 10, 11, 4, 4, 2, 2, 0x8a, 0x79, 0x3a, 0x4a, 0x1c,
};

// PMD rhythm-pattern bits select SSG-C effects, not the OPNA rhythm kit.
struct PercussionSegment { int count, tone, noise, mixer, volume, envelope, tone_step, noise_step; };
constexpr PercussionSegment kPercussion[11][2] = {
    {{1, 1500, 31, 54, 15, 0, 127, 0}, {8, 1700, 0, 62, 16, 1200, 127, 0}},
    {{14, 400, 7, 54, 16, 3000, 93, -14}},
    {{2, 700, 0, 54, 15, 0, 100, 0}, {14, 900, 0, 54, 16, 2500, 100, 0}},
    {{2, 500, 5, 54, 15, 0, 60, 0}, {14, 620, 0, 54, 16, 2500, 60, 0}},
    {{2, 300, 0, 54, 15, 0, 50, 0}, {14, 400, 0, 54, 16, 2500, 50, 0}},
    {{2, 55, 0, 62, 16, 300, 100, 0}},
    {{16, 0, 15, 55, 16, 3000, 0, -15}},
    {{6, 39, 0, 54, 16, 500, 0, 0}},
    {{32, 39, 0, 54, 16, 5000, 0, 0}},
    {{31, 40, 31, 54, 16, 5000, 0, -15}},
    {{31, 30, 0, 54, 16, 5000, 0, 0}},
};

// FM command subset used by MIKO.EFC (plus the paired volume-up and detune).
int efc_operands(int opcode) noexcept {
    if (opcode < 0x80) { return 1; } // Note length.
    switch (opcode) {
    case 0xff: case 0xfd: case 0xf5: case 0xf1: return 1;
    case 0xfa: case 0xf9: return 2;
    case 0xda: return 3;
    case 0xf8: case 0xf2: return 4;
    case 0xfb: case 0xf4: case 0xf3: return 0;
    default: return -1;
    }
}

int signed_byte(int value) noexcept { return value < 128 ? value : value - 256; }

int word(const std::uint8_t* bytes) noexcept {
    return bytes[0] | (static_cast<int>(bytes[1]) << 8);
}

int signed_word(const std::uint8_t* bytes) noexcept {
    const int value = word(bytes);
    return value < 32768 ? value : value - 65536;
}

bool has_bytes(std::size_t size, std::size_t offset, std::size_t count) noexcept {
    return offset <= size && count <= size - offset;
}

float unit_volume(float value) noexcept {
    return value > 0 ? std::min(value, 1.0f) : 0.0f;
}

void fm_register(OpnaChip& chip, std::size_t channel, int reg, int value) noexcept {
    const auto address = static_cast<std::uint8_t>(reg + channel % 3);
    if (channel < 3) { chip.write_low(address, static_cast<std::uint8_t>(value)); }
    else { chip.write_high(address, static_cast<std::uint8_t>(value)); }
}

void fm_key_register(OpnaChip& chip, std::size_t channel, int slots) noexcept {
    chip.write_low(0x28, static_cast<std::uint8_t>((slots << 4) | (channel % 3) | (channel >= 3 ? 4 : 0)));
}

std::int16_t linear_pcm(float sample) noexcept {
    // One shared chip, with 20% linear output headroom. No normal-level coloration.
    constexpr float kOutputGain = 0.8f;
    return static_cast<std::int16_t>(std::lround(
        std::clamp(sample * (32767.0f * kOutputGain), -32767.0f, 32767.0f)));
}

int gain_attenuation(float gain) noexcept {
    return gain > 0 ? std::clamp(static_cast<int>(std::lround(-20.0f * std::log10(gain) / 0.75f)), 0, 127) : 127;
}

// Address-to-channel decoding also covers raw-register PMD commands and FM3's
// special per-operator frequencies. Global registers deliberately return -1.
int fm_register_channel(unsigned address) noexcept {
    const unsigned reg = address & 255;
    const int bank = (address & 0x100) != 0 ? 3 : 0;
    if (reg >= 0x30 && reg <= 0x9f && (reg & 3) != 3) { return bank + (reg & 3); }
    if ((reg >= 0xa0 && reg <= 0xa6 && (reg & 3) != 3)
        || (reg >= 0xb0 && reg <= 0xb6 && (reg & 3) != 3)) { return bank + (reg & 3); }
    if (bank == 0 && reg >= 0xa8 && reg <= 0xae && (reg & 3) != 3) { return 2; }
    return -1;
}

int note_key(int note, int shift) noexcept {
    const int key = (note & 15) + shift;
    const int octave_delta = key >= 0 ? key / 12 : (key - 11) / 12;
    return std::clamp((note >> 4) + octave_delta, 0, 7) * 12 + (key - octave_delta * 12);
}

int note_pitch(bool fm, int key) noexcept {
    if (fm) {
        return kFmPitch[key % 12];
    }
    const int block = key / 12;
    return (kSsgPitch[key % 12] + ((1 << block) >> 1)) >> block;
}

int fm_pitch(int block, int fnum) noexcept {
    constexpr int c = kFmPitch[0];
    while (fnum >= 2 * c && block < 7) { ++block; fnum -= c; }
    while (fnum < c && block > 0) { --block; fnum += c; }
    return (block << 11) | std::clamp(fnum, 8, 2047);
}

int portamento_offset(int distance, int length, int remaining) noexcept {
    if (length <= 0) { return 0; }
    const int elapsed = length - remaining;
    return distance / length * elapsed + std::clamp(distance % length, -elapsed, elapsed);
}

int volume_limit(bool fm, bool pcm) noexcept { return fm ? 127 : pcm ? 255 : 15; }

bool p86_name(const std::uint8_t* data, std::size_t size, std::size_t offset) noexcept {
    // Companion name in the memo table; no filename is passed to load_pmd.
    std::size_t end = offset;
    while (end < size && data[end] != 0) {
        ++end;
    }
    return end - offset >= 4 && data[end - 4] == '.' && (data[end - 3] | 32) == 'p'
        && data[end - 2] == '8' && data[end - 1] == '6';
}

} // namespace

PmdSynth::PmdSynth(int sample_rate) noexcept
    : sample_rate_(sample_rate > 0 ? std::clamp(sample_rate, 1000, 768000) : 44100) {
    chip_.set_psg_gain(1, 4); // PMD's SSG-to-FM mix ratio.
    chip_.write_low(0x29, 0x83); // FM6 must also work with BGM off.

    // 为无外部 YM2608 节奏 ROM 的环境合成 6 路高冲击力复古 PCM 鼓组 (0:BD 1:SD 2:TOP 3:HH 4:TOM 5:RIM)
    try {
    constexpr std::uint32_t kDrumRate = 22050;
    std::uint32_t rng = 0x2608A197u;
    auto next_noise = [&rng]() -> float {
        rng = rng * 1664525u + 1013904223u;
        return static_cast<float>(static_cast<std::int32_t>(rng >> 8)) / 8388608.0f - 1.0f;
    };
    auto load_drum = [&](std::size_t voice, std::size_t len, auto gen) {
        std::vector<std::int16_t> buf(len);
        for (std::size_t i = 0; i < len; ++i) {
            const float t = static_cast<float>(i) / static_cast<float>(kDrumRate);
            const float u = static_cast<float>(i) / static_cast<float>(len);
            const float s = std::clamp(static_cast<float>(gen(t, u)), -1.0f, 1.0f);
            buf[i] = static_cast<std::int16_t>(s * 24000.0f);
        }
        (void)chip_.set_rhythm_sample(voice, kDrumRate, buf.data(), buf.size());
    };
    load_drum(0, 3600, [&](float t, float u) {
        const float env = std::exp(-u * 6.5f);
        const float freq = 48.0f + 135.0f * std::exp(-t * 42.0f);
        return (std::sin(kTau * freq * t) + 0.25f * next_noise() * std::exp(-t * 140.0f)) * env;
    });
    load_drum(1, 3200, [&](float t, float u) {
        const float body = std::sin(kTau * (185.0f + 90.0f * std::exp(-t * 35.0f)) * t) * std::exp(-u * 8.0f);
        const float snap = next_noise() * std::exp(-u * 5.2f);
        return 0.55f * body + 0.75f * snap;
    });
    load_drum(2, 9000, [&](float t, float u) {
        const float metallic = std::sin(kTau * 540.0f * t) * std::sin(kTau * 811.0f * t);
        return (0.78f * next_noise() + 0.22f * metallic) * std::exp(-u * 4.5f) * 0.7f;
    });
    load_drum(3, 1400, [&](float t, float u) {
        const float metallic = std::sin(kTau * 680.0f * t) * std::sin(kTau * 1023.0f * t);
        return (0.82f * next_noise() + 0.18f * metallic) * std::exp(-u * 7.5f) * 0.65f;
    });
    load_drum(4, 3800, [&](float t, float u) {
        const float freq = 95.0f + 120.0f * std::exp(-t * 28.0f);
        return std::sin(kTau * freq * t) * std::exp(-u * 5.5f) * 0.9f;
    });
    load_drum(5, 1100, [&](float t, float u) {
        const float click = std::sin(kTau * 920.0f * t) * 0.6f + next_noise() * 0.5f;
        return click * std::exp(-u * 10.0f);
    });
    } catch (...) {}
}

bool PmdSynth::load_pmd(const std::uint8_t* data, std::size_t size, std::string* error) {
    const auto fail = [error](const char* reason) {
        if (error != nullptr) {
            *error = reason;
        }
        return false;
    };
    if (data == nullptr || size < 3) {
        return fail("Truncated PMD header");
    }
    if (size > 65536) {
        return fail("PMD main file exceeds 64 KiB");
    }
    if (data[0] > 0x0f && data[0] != 0xff) {
        return fail("Invalid PMD format byte");
    }
    const auto* mml = data + 1;
    const std::size_t mml_size = size - 1;
    // M26 and M86 share the main layout. Older 0x18 headers omit the @ table.
    const int first_offset = word(mml);
    if (first_offset != 0 && first_offset != 0x18 && first_offset != 0x1a) {
        return fail("Invalid PMD header layout");
    }
    const std::size_t header = first_offset == 0x18 ? 0x18 : 0x1a;
    if (mml_size < header) {
        return fail("Truncated PMD offset table");
    }
    std::array<std::size_t, 13> offsets{};
    for (std::size_t i = 0; i < header / 2; ++i) {
        const auto offset = static_cast<std::size_t>(word(mml + i * 2));
        const bool part = i < tracks_.size();
        if (offset != 0 && (offset < header || offset > mml_size || (part && offset == mml_size))) {
            return fail("PMD offset outside the main data");
        }
        offsets[i] = offset;
    }

    const std::size_t program = offsets[12];
    std::size_t program_end = mml_size;
    bool p86 = false;
    if (program != 0) {
        for (const auto offset : offsets) {
            if (offset > program) {
                program_end = std::min(program_end, offset);
            }
        }
        if (program >= header + 4) {
            const int marker = mml[program - 2];
            if (marker == 0x40 || (marker >= 0x41 && mml[program - 1] == 0xfe)) {
                const auto memo = static_cast<std::size_t>(word(mml + program - 4));
                const std::size_t companion = memo + (marker >= 0x42 ? 2 : 0) + (marker >= 0x48 ? 2 : 0);
                if (has_bytes(mml_size, companion, 2) && memo >= header) {
                    const auto name = static_cast<std::size_t>(word(mml + companion));
                    p86 = name >= header && name < mml_size && p86_name(mml, mml_size, name);
                    if (memo > program) {
                        program_end = std::min(program_end, memo);
                    }
                }
            }
        }
    }

    try {
        // Do not discard the current song until validation and allocation succeed.
        std::vector<std::uint8_t> copy(mml, mml + mml_size);
        song_.swap(copy);
    } catch (const std::bad_alloc&) {
        return fail("Not enough memory for PMD main data");
    }

    header_size_ = header;
    rhythm_table_ = offsets[11];
    programs_.fill(0);
    first_program_ = 0;
    if (program != 0) {
        // Each record is @ number + 25 OPNA bytes, in register (1,3,2,4) order.
        for (std::size_t pos = program; has_bytes(program_end, pos, 26); pos += 26) {
            if (first_program_ == 0) {
                first_program_ = pos;
            }
            auto& slot = programs_[song_[pos]];
            if (slot == 0) {
                slot = pos;
            }
        }
    }

    se_slot_ = {};
    se_rendering_ = false;
    bgm_regs_ = {};
    bgm_reg_valid_ = {};
    wait_for_note_ = {};
    bgm_attenuation_ = 0;
    tracks_ = {};
    fm_ = {};
    ssg_ = {};
    percussion_ = {};
    rhythm_regs_.fill(0xcf);
    chip_.reset();
    write_low(0x29, 0x83); // Enable the upper three FM channels.
    write_low(0x07, 0xbf);
    write_low(0x10, 0xff);
    write_low(0x11, 0x30);
    write_low(0x26, 200);
    write_low(0x27, 0x3f);
    for (std::size_t i = 0; i < tracks_.size(); ++i) {
        auto& track = tracks_[i];
        track.position = offsets[i] != 0 && song_[offsets[i]] != 0x80 ? offsets[i] : 0;
        track.kind = i < 6 ? PartKind::Fm : i < 9 ? PartKind::Ssg : i == 10 ? PartKind::Rhythm
                                                              : p86 ? PartKind::P86 : PartKind::Adpcm;
        track.volume = i < 6 ? 108 : i < 9 ? 8 : i == 10 ? 15 : 128;
        if (i < fm_.size() && first_program_ == 0) { write_patch(i, kFallbackPatch); }
    }
    // Empty upper parts denote a 3-FM song. With no FM parts populated at
    // all, retain the OPNA/FM6 default (including SE-only playback).
    const bool lower_fm = tracks_[0].position || tracks_[1].position || tracks_[2].position;
    const bool upper_fm = tracks_[3].position || tracks_[4].position || tracks_[5].position;
    se_channel_ = lower_fm && !upper_fm ? 2 : 5;
    measure_ = measure_tick_ = 0;
    measure_length_ = 96;
    timer_b_ = 200;
    quarter_ = 79;
    timer_a_ticks_ = tail_frames_ = 0;
    const int startup_delta = sample_rate_ == 55467 ? 12 : 11;
    until_tick_ = std::int64_t{sample_rate_} * OpnaChip::clocks_per_sample * (16 * (256 - timer_b_) - startup_delta);
    until_timer_a_ = std::int64_t{sample_rate_} * kTimerAClocks;
    noise_period_ = fm_down_ = ssg_down_ = rhythm_down_ = 0;
    rhythm_volume_ = 60;
    sequence_seed_ = 0;
    fade_left_ = fade_total_ = 0;
    paused_ = false;
    sequencing_ = loaded_ = true;
    refresh_bgm_gain();
    if (error != nullptr) {
        error->clear();
    }
    return true;
}

bool PmdSynth::load_efc(const std::uint8_t* data, std::size_t size, std::string* error) {
    const auto fail = [error](const char* reason) {
        if (error != nullptr) { *error = reason; }
        return false;
    };
    decltype(se_offsets_) offsets{};
    const std::size_t header = 2 * offsets.size();
    if (data == nullptr || size < header || size > 65536) {
        return fail("Invalid EFC bank size");
    }
    for (std::size_t i = 0; i < offsets.size(); ++i) {
        offsets[i] = static_cast<std::size_t>(word(data + 2 * i));
        if (offsets[i] < header || offsets[i] >= size) { return fail("Invalid EFC stream offset"); }
    }

    // PMD .EFC header: 127 stream offsets (0..126) + slot 127 = FM voice table offset (0x0258 in MIKO.EFC).
    constexpr std::size_t kStreamCount = 127;
    const std::size_t voice_table_offset = offsets[kStreamCount];

    std::array<std::size_t, kStreamCount> starts{};
    std::copy_n(offsets.begin(), kStreamCount, starts.begin());
    std::sort(starts.begin(), starts.end());
    const auto end = std::unique(starts.begin(), starts.end());
    std::size_t voice_table = voice_table_offset;
    std::array<bool, 256> used_voices{};
    for (auto it = starts.begin(); it != end; ++it) {
        std::size_t pc = *it;
        const std::size_t limit = it + 1 == end ? voice_table_offset : *(it + 1);
        if (pc >= voice_table_offset) { return fail("Invalid EFC stream offset"); }
        std::array<std::size_t, kSeLoopDepth> loop_stack{};
        std::size_t depth = 0;
        bool terminated = false, has_voice = false;
        while (pc < limit) {
            const int op = data[pc++];
            if (op == 0x80) { terminated = true; break; }
            const int count = efc_operands(op);
            if (count < 0) { return fail("Unsupported EFC opcode"); }
            if (!has_bytes(limit, pc, static_cast<std::size_t>(count))) {
                return fail("Truncated EFC command");
            }
            const auto* arg = data + pc;
            if (op < 0x80) {
                const int key = op & 15;
                if (arg[0] == 0 || (key != 15 && (key > 12 || !has_voice))) {
                    return fail("Invalid EFC note");
                }
            } else if (op == 0xda) {
                if (!has_voice || arg[0] >= 0x80 || arg[1] >= 0x80
                    || (arg[0] & 15) >= 12 || (arg[1] & 15) >= 12 || arg[2] == 0) {
                    return fail("Invalid EFC portamento");
                }
            } else if (op == 0xff) {
                used_voices[arg[0]] = true;
                has_voice = true;
            } else if (op == 0xf9) {
                if (depth == loop_stack.size()) { return fail("EFC loops nested too deeply"); }
                loop_stack[depth++] = pc;
            } else if (op == 0xf8) {
                // F9 points at this count byte; F8 points at F9's first operand.
                // Both are absolute EFC offsets, unlike PMD's main file layout.
                if (depth == 0 || arg[0] == 0) { return fail("Invalid EFC loop count or nesting"); }
                const std::size_t start = loop_stack[--depth];
                if (static_cast<std::size_t>(word(data + start)) != pc
                    || static_cast<std::size_t>(word(arg + 2)) != start) {
                    return fail("Invalid EFC loop offsets");
                }
            }
            pc += static_cast<std::size_t>(count);
        }
        if (!terminated || depth != 0) { return fail("Unterminated EFC stream or loop"); }
        voice_table = std::max(voice_table, pc);
    }

    decltype(se_programs_) programs{};
    for (std::size_t pc = voice_table; pc < size; pc += 26) {
        // Retail MAIN uses 00 FF FF; ED/OP uses the exact two-byte 00 FF
        // tail. Only recognize terminators at the tail, never inside a record.
        const std::size_t tail = size - pc;
        if ((tail == 2 || tail == 3) && data[pc] == 0 && data[pc + 1] == 0xff
            && (tail == 2 || data[pc + 2] == 0xff)) { break; }
        if (!has_bytes(size, pc, 26)) { return fail("Truncated EFC voice record"); }
        auto& patch = programs[data[pc]];
        if (patch == 0) { patch = pc + 1; }
    }
    for (std::size_t id = 0; id < used_voices.size(); ++id) {
        if (used_voices[id] && programs[id] == 0) { return fail("EFC stream refers to a missing voice"); }
    }

    try {
        std::vector<std::uint8_t> copy(data, data + size);
        efc_.swap(copy);
    } catch (const std::bad_alloc&) {
        return fail("Not enough memory for EFC bank");
    }
    se_offsets_ = offsets;
    se_programs_ = programs;
    stop_se();
    if (error != nullptr) { error->clear(); }
    return true;
}

bool PmdSynth::is_efc_loaded() const noexcept { return !efc_.empty(); }

void PmdSynth::adopt_bgm(PmdSynth& prepared) noexcept {
    if (&prepared == this || !prepared.loaded_ || prepared.sample_rate_ != sample_rate_) { return; }
    // Do not copy the EFC bank, user gains, or any of its pointers. Replacing
    // the hardware/song explicitly ends the old effect just as load_pmd does.
    se_slot_ = {};
    se_rendering_ = false;
    using std::swap;
    swap(chip_, prepared.chip_);
    song_.swap(prepared.song_);
    swap(bgm_regs_, prepared.bgm_regs_);
    swap(bgm_reg_valid_, prepared.bgm_reg_valid_);
    swap(wait_for_note_, prepared.wait_for_note_);
    swap(se_channel_, prepared.se_channel_);
    swap(header_size_, prepared.header_size_);
    swap(rhythm_table_, prepared.rhythm_table_);
    swap(programs_, prepared.programs_);
    swap(first_program_, prepared.first_program_);
    swap(tracks_, prepared.tracks_);
    swap(fm_, prepared.fm_);
    swap(ssg_, prepared.ssg_);
    swap(rhythm_regs_, prepared.rhythm_regs_);
    swap(percussion_, prepared.percussion_);
    swap(until_tick_, prepared.until_tick_);
    swap(until_timer_a_, prepared.until_timer_a_);
    swap(timer_b_, prepared.timer_b_);
    swap(quarter_, prepared.quarter_);
    swap(timer_a_ticks_, prepared.timer_a_ticks_);
    swap(tail_frames_, prepared.tail_frames_);
    swap(measure_, prepared.measure_);
    swap(measure_tick_, prepared.measure_tick_);
    swap(measure_length_, prepared.measure_length_);
    swap(noise_period_, prepared.noise_period_);
    swap(ssg_mixer_, prepared.ssg_mixer_);
    swap(rhythm_volume_, prepared.rhythm_volume_);
    swap(fm_mode_, prepared.fm_mode_);
    swap(fm_down_, prepared.fm_down_);
    swap(ssg_down_, prepared.ssg_down_);
    swap(rhythm_down_, prepared.rhythm_down_);
    swap(sequence_seed_, prepared.sequence_seed_);
    swap(fade_left_, prepared.fade_left_);
    swap(fade_total_, prepared.fade_total_);
    swap(fade_start_, prepared.fade_start_);
    swap(loaded_, prepared.loaded_);
    swap(paused_, prepared.paused_);
    swap(sequencing_, prepared.sequencing_);
    bgm_attenuation_ = -1;
    refresh_bgm_gain();
}

void PmdSynth::adopt_efc(PmdSynth& prepared) noexcept {
    if (&prepared == this || prepared.efc_.empty()) { return; }
    stop_se();
    efc_.swap(prepared.efc_);
    se_offsets_.swap(prepared.se_offsets_);
    se_programs_.swap(prepared.se_programs_);
}

void PmdSynth::stop_bgm() noexcept {
    // Do not reset the shared chip underneath a sounding EFC voice.
    for (std::size_t i = 0; i < fm_.size(); ++i) { fm_key(i, 0); }
    for (int i = 0; i < 3; ++i) { write_low(0x08 + i, 0); }
    write_low(0x10, 0xff);
    song_.clear();
    loaded_ = sequencing_ = false;
    fade_left_ = fade_total_ = 0;
    refresh_bgm_gain();
    if (!se_rendering_) {
        chip_.reset();
        chip_.write_low(0x29, 0x83);
        se_channel_ = 5;
    }
}

void PmdSynth::set_paused(bool paused) noexcept { paused_ = paused; refresh_bgm_gain(); }
void PmdSynth::set_bgm_volume(float vol) noexcept { bgm_volume_ = unit_volume(vol); refresh_bgm_gain(); }
void PmdSynth::set_se_volume(float vol) noexcept {
    se_volume_ = unit_volume(vol);
    if (se_volume_ == 0) stop_se();
}
bool PmdSynth::is_bgm_loaded() const noexcept { return loaded_; }
int PmdSynth::measure() const noexcept { return loaded_ ? measure_ : -1; }

void PmdSynth::start_fadeout(float seconds) noexcept {
    if (!loaded_) {
        return;
    }
    if (!(seconds > 0)) {
        stop_bgm();
        return;
    }
    fade_start_ = fade_total_ == 0 ? 1.0 : fade_start_ * (static_cast<double>(fade_left_) / fade_total_);
    fade_total_ = fade_left_ = static_cast<std::uint64_t>(
        std::max(1.0, std::min(static_cast<double>(seconds), 86400.0) * sample_rate_));
}

bool PmdSynth::contains(std::size_t offset, std::size_t count) const noexcept {
    return offset >= header_size_ && has_bytes(song_.size(), offset, count);
}

void PmdSynth::write_low(int reg, int value) noexcept {
    if (reg == 0x07) { ssg_mixer_ = value; }
    if (reg == 0x27) { fm_mode_ = value; }
    write_bgm_register(static_cast<unsigned>(reg), value);
}

void PmdSynth::write_fm(std::size_t index, int reg, int value) noexcept {
    write_bgm_register((index >= 3 ? 0x100u : 0u) + reg + index % 3, value);
}

void PmdSynth::fm_key(std::size_t index, int slots) noexcept {
    if (slots != 0 && wait_for_note_[index]) { return; }
    write_bgm_register(0x28, (slots << 4) | (index % 3) | (index >= 3 ? 4 : 0));
}

void PmdSynth::write_bgm_register(unsigned address, int value) noexcept {
    if (address >= bgm_regs_.size()) { return; }
    bgm_regs_[address] = static_cast<std::uint8_t>(value);
    bgm_reg_valid_[address] = true;
    output_bgm_register(address, value);
}

void PmdSynth::output_bgm_register(unsigned address, int value) noexcept {
    const int channel = fm_register_channel(address);
    if (se_rendering_ && channel == static_cast<int>(se_channel_)) { return; }
    if (address == 0x28) {
        const int key_channel = (value & 3) + ((value & 4) != 0 ? 3 : 0);
        if (key_channel >= 6 || (value & 3) == 3
            || (se_rendering_ && key_channel == static_cast<int>(se_channel_))
            || ((value & 0xf0) != 0 && wait_for_note_[key_channel])) { return; }
    }
    // FM3 SE uses ordinary channel frequency mode, not the BGM's slot mode.
    // Continue remembering all BGM mode changes while that channel is stolen.
    if (address == 0x27 && se_rendering_ && se_channel_ == 2) { value &= 0x3f; }
    if (address == 0x29 && se_rendering_) { value |= 0x80; }
    const unsigned reg = address & 255;
    if (channel >= 0 && reg >= 0x40 && reg <= 0x4f) {
        constexpr unsigned logical_slot[4] = {0, 2, 1, 3};
        const unsigned alg_address = (address & 0x100) + 0xb0 + channel % 3;
        const int carriers = kCarriers[bgm_regs_[alg_address] & 7];
        if ((carriers & (1 << logical_slot[(reg >> 2) & 3])) != 0) {
            value = std::min(127, (value & 127) + bgm_attenuation_);
        }
    } else if (address >= 0x08 && address <= 0x0a) {
        if (bgm_attenuation_ >= 127) { value = 0; }
        else if ((value & 16) == 0) { value = std::max(0, (value & 15) - (bgm_attenuation_ + 1) / 2); }
    } else if (address == 0x11) {
        value = std::min(63, (value & 63) + bgm_attenuation_);
    }
    if (address < 0x100) { chip_.write_low(static_cast<std::uint8_t>(address), static_cast<std::uint8_t>(value)); }
    else { chip_.write_high(static_cast<std::uint8_t>(address), static_cast<std::uint8_t>(value)); }
}

void PmdSynth::refresh_bgm_gain() noexcept {
    const float fade = fade_total_ == 0 ? 1.0f
        : static_cast<float>(fade_start_ * (static_cast<double>(fade_left_) / fade_total_));
    const int attenuation = gain_attenuation(loaded_ && !paused_ ? bgm_volume_ * fade : 0.0f);
    if (attenuation == bgm_attenuation_) { return; }
    bgm_attenuation_ = attenuation;
    // Apply BGM gain at its sources, not to the shared PCM mix: a paused,
    // stopped or faded song must not mute the independently sounding SE.
    for (unsigned address = 0; address < bgm_regs_.size(); ++address) {
        const unsigned reg = address & 255;
        if (bgm_reg_valid_[address] && ((reg >= 0x40 && reg <= 0x4f)
            || (address >= 0x08 && address <= 0x0a) || address == 0x11)) {
            output_bgm_register(address, bgm_regs_[address]);
        }
    }
}

void PmdSynth::stop_se() noexcept {
    if (!se_rendering_) { return; }
    // Silence immediately, then drain the old envelope at maximum RR before
    // restoring the BGM patch. Reprogramming a still-loud envelope with a slow
    // BGM RR would otherwise create a ghost note after an explicit stop.
    fm_register(chip_, se_channel_, 0xb4, 0);
    for (unsigned op = 0; op < 4; ++op) {
        se_slot_.patch[20 + op] = 0x0f;
        fm_register(chip_, se_channel_, 0x80 + 4 * op, 0x0f);
    }
    release_se();
}

void PmdSynth::finish_se() noexcept {
    if (!se_rendering_) { return; }
    const auto channel = se_channel_;
    fm_key_register(chip_, channel, 0);
    se_slot_ = {};
    se_rendering_ = false;
    if (!loaded_) {
        chip_.reset();
        chip_.write_low(0x29, 0x83);
        se_channel_ = 5;
        return;
    }
    wait_for_note_[channel] = true;
    // Restore the complete current register image, not a snapshot from when
    // stealing began. The interpreter has kept patch/TL/pitch/pan in sync.
    if (channel == 2) { output_bgm_register(0x27, fm_mode_); }
    for (unsigned group = 0x30; group <= 0x90; group += 0x10) {
        for (unsigned slot = 0; slot < 4; ++slot) {
            const unsigned address = (channel >= 3 ? 0x100u : 0u) + group + 4 * slot + channel % 3;
            // Unwritten SSG-EG registers must also be cleared after stealing.
            output_bgm_register(address, bgm_regs_[address]);
        }
    }
    for (unsigned reg : {0xb0u, 0xb4u}) {
        const unsigned address = (channel >= 3 ? 0x100u : 0u) + reg + channel % 3;
        output_bgm_register(address, bgm_regs_[address]);
    }
    const unsigned base = (channel >= 3 ? 0x100u : 0u) + channel % 3;
    output_bgm_register(base + 0xa4, bgm_regs_[base + 0xa4]);
    output_bgm_register(base + 0xa0, bgm_regs_[base + 0xa0]);
    if (channel == 2) {
        for (unsigned reg : {0xa8u, 0xa9u, 0xaau}) {
            output_bgm_register(reg + 4, bgm_regs_[reg + 4]);
            output_bgm_register(reg, bgm_regs_[reg]);
        }
    }
    // No key-on here. note() clears this guard at the next actual BGM note.
}

void PmdSynth::apply_patch(std::size_t index, int id) noexcept {
    const auto position = programs_[id] != 0 ? programs_[id] : first_program_;
    if (position != 0) { write_patch(index, song_.data() + position + 1); }
}

void PmdSynth::write_patch(std::size_t index, const std::uint8_t* patch) noexcept {
    write_patch(chip_, index, fm_[index], patch, this);
    tracks_[index].held = false;
}

void PmdSynth::write_patch(OpnaChip& chip, std::size_t index, FmVoice& v,
                           const std::uint8_t* patch, PmdSynth* bgm) noexcept {
    const auto output = [&](int reg, int value) {
        if (bgm) { bgm->write_fm(index, reg, value); }
        else { fm_register(chip, index, reg, value); }
    };
    for (unsigned slot : {0u, 2u, 1u, 3u}) {
        const int offset = kSlotOffset[slot];
        if ((v.slots & (1 << slot)) != 0) {
            output(0x40 + offset, 127);
            output(0x80 + offset, 127);
        }
        v.tl[slot] = patch[4 + offset / 4];
    }
    if (bgm) { bgm->fm_key(index, 0); }
    else { fm_key_register(chip, index, 0); }
    v.fb_alg = index == 2 && (v.slots & 1) == 0 ? (v.fb_alg & 0x38) | (patch[24] & 7) : patch[24] & 63;
    v.carriers = kCarriers[v.fb_alg & 7];
    v.modulated_slots &= ~v.slots;
    output(0xb0, v.fb_alg);
    // File groups are already in register order: $30, $34, $38, $3C.
    for (int group = 0; group < 6; ++group) {
        for (unsigned slot : {0u, 2u, 1u, 3u}) {
            if ((v.slots & (1 << slot)) == 0 || (group == 1 && (v.carriers & (1 << slot)) != 0)) { continue; }
            const int offset = kSlotOffset[slot];
            output(0x30 + group * 0x10 + offset, patch[group * 4 + offset / 4]);
        }
    }
}

void PmdSynth::write_fm_volume(OpnaChip& chip, std::size_t index, FmVoice& v,
                               int level, const Lfo& primary, const Lfo* secondary, PmdSynth* bgm) noexcept {
    int modulated = 0;
    for (unsigned slot : {3u, 2u, 1u, 0u}) {
        const int bit = 1 << slot;
        if ((v.slots & bit) == 0) { continue; }
        const bool carrier = (v.carriers & bit) != 0;
        int table = carrier ? 255 - level : 128;
        for (const auto* lfo : {&primary, secondary}) {
            if (lfo == nullptr || (lfo->flags & 2) == 0) { continue; }
            const int mask = lfo->volume_mask != 0 ? lfo->volume_mask : v.carriers;
            if ((mask & bit) != 0) {
                table = std::clamp(table - lfo->value, 0, 255);
                modulated |= bit;
            }
        }
        // Restore patch TL if an AM LFO was switched off or moved away from a modulator.
        if (carrier || ((modulated | v.modulated_slots) & bit) != 0) {
            const int value = std::clamp(v.tl[slot] + table - 128, 0, 127);
            if (bgm) { bgm->write_fm(index, 0x40 + kSlotOffset[slot], value); }
            else { fm_register(chip, index, 0x40 + kSlotOffset[slot], value); }
        }
    }
    v.modulated_slots = (v.modulated_slots & ~v.slots) | modulated;
}

void PmdSynth::rhythm_key(int value) noexcept {
    if ((value & 0x80) == 0) {
        for (unsigned i = 0; i < rhythm_regs_.size(); ++i) {
            if ((value & (1 << i)) != 0) { write_low(0x18 + i, rhythm_regs_[i]); }
        }
    }
    write_low(0x10, value);
}

void PmdSynth::rhythm_level() noexcept {
    write_low(0x11, std::clamp((rhythm_volume_ * (256 - rhythm_down_)) / 256, 0, 255));
}

void PmdSynth::ssg_key(std::size_t channel) noexcept {
    const int mask = (1 << channel) | (8 << channel);
    write_low(0x07, (ssg_mixer_ | mask) & ~(ssg_[channel].pattern & mask));
    if (percussion_.id < 0) { write_low(0x06, noise_period_); }
}

void PmdSynth::percussion_start(int id) noexcept {
    if (id < 0 || id >= 11) { return; }
    percussion_.id = id;
    percussion_.segment = 0;
    percussion_segment();
}

void PmdSynth::percussion_segment() noexcept {
    auto& p = percussion_;
    const auto& segment = kPercussion[p.id][p.segment];
    p.remaining = segment.count;
    p.tone = segment.tone;
    p.noise = segment.noise;
    p.noise_counter = static_cast<unsigned>(segment.noise_step) & 15;
    write_low(0x04, p.tone & 255);
    write_low(0x05, p.tone / 256);
    write_low(0x06, p.noise);
    write_low(0x07, ((segment.mixer << 2) & 0x24) | (ssg_mixer_ & 0xdb));
    write_low(0x0a, segment.volume);
    write_low(0x0b, segment.envelope & 255);
    write_low(0x0c, segment.envelope / 256);
    write_low(0x0d, 0);
}

void PmdSynth::percussion_tick() noexcept {
    auto& p = percussion_;
    if (p.id < 0) { return; }
    const auto& segment = kPercussion[p.id][p.segment];
    if (--p.remaining != 0) {
        p.tone += segment.tone_step;
        write_low(0x04, p.tone & 255);
        write_low(0x05, p.tone / 256);
        if (segment.noise_step != 0 && --p.noise_counter == 0) {
            p.noise_counter = static_cast<unsigned>(segment.noise_step) & 15;
            --p.noise; // Both PMD noise sweeps have a signed high nibble of -1.
            write_low(0x06, p.noise);
        }
    } else if (p.segment == 0 && kPercussion[p.id][1].count != 0) {
        ++p.segment;
        percussion_segment();
    } else {
        p.id = -1;
        write_low(0x0a, 0);
        write_low(0x07, ssg_mixer_ | 0x24);
        write_low(0x06, noise_period_);
        const auto& voice = ssg_[2];
        if (voice.level > 0 && voice.period >= 0) {
            write_low(0x04, voice.period & 255);
            write_low(0x05, voice.period / 256);
            write_low(0x0a, voice.level);
            ssg_key(2);
        }
    }
}

void PmdSynth::raw_register(std::size_t index, int reg, int value) noexcept {
    if ((index >= 3 && index < 6) || index == 9) {
        write_bgm_register(0x100u + static_cast<std::uint8_t>(reg), value);
    } else {
        write_low(reg, value);
    }
}

bool PmdSynth::command(std::size_t index, std::size_t& pc, std::uint8_t opcode) noexcept {
    if (opcode < 0xb1) {
        return false; // End this part rather than guessing a truly unknown width.
    }
    auto& t = tracks_[index];
    const bool fm = t.kind == PartKind::Fm;
    const bool ssg = t.kind == PartKind::Ssg;
    const bool rhythm = t.kind == PartKind::Rhythm;
    const bool pcm = t.kind == PartKind::Adpcm || t.kind == PartKind::P86;
    int count = kOperands[opcode - 0xb0];
    if (opcode == 0xfc || opcode == 0xc0) {
        if (!contains(pc)) {
            return false;
        }
        count += opcode == 0xfc ? song_[pc] > 250 : song_[pc] >= 2;
    } else if (opcode == 0xda && (rhythm || t.kind == PartKind::P86)) {
        count = 1;
    }
    if (!contains(pc, static_cast<std::size_t>(count))) {
        return false;
    }
    const std::size_t arg_pos = pc;
    const auto* arg = song_.data() + pc;
    const int value = count > 0 ? arg[0] : 0;
    const int delta = signed_byte(value);
    const int vmax = volume_limit(fm, pcm);
    const int step = fm ? 4 : pcm ? 16 : 1;
    pc += static_cast<std::size_t>(count);
    switch (opcode) {
    case 0xff: if (fm) { apply_patch(index, value); } break;
    case 0xfe: t.q = value; if (!rhythm && !pcm) { t.q_random = 0; } break;
    case 0xfd: t.volume = value; break;
    case 0xfc:
        if (value <= 250 || value == 0xfe) {
            timer_b_ = value <= 250 ? value : std::clamp(timer_b_ + signed_byte(arg[1]), 0, 250);
            quarter_ = std::min(255, (2 * kTempoConstant / (256 - timer_b_) + 1) / 2);
        } else {
            quarter_ = std::clamp(value == 0xff ? int{arg[1]} : quarter_ + signed_byte(arg[1]), 18, 255);
            timer_b_ = 256 - kTempoConstant / quarter_ - (kTempoConstant % quarter_ >= 128);
        }
        write_low(0x26, timer_b_);
        break;
    case 0xfb: t.tied = true; break;
    case 0xfa: t.detune = signed_word(arg); break;
    case 0xf9: {
        const std::size_t marker = static_cast<std::size_t>(word(arg)) + 1;
        if (!contains(marker)) { return false; }
        song_[marker] = 0;
        break;
    }
    case 0xf8:
        // PMD stores the mutable iteration counter beside the repeat count.
        if (value == 0 || ++song_[arg_pos + 1] != value) {
            pc = static_cast<std::size_t>(word(arg + 2)) + 2;
            if (!contains(pc)) { return false; }
        }
        break;
    case 0xf7: {
        const auto marker = static_cast<std::size_t>(word(arg));
        if (!contains(marker, 4)) { return false; }
        if (static_cast<int>(song_[marker]) - 1 == song_[marker + 1]) {
            pc = marker + 4;
        }
        break;
    }
    case 0xf6: t.loop = pc; break;
    case 0xf5: if (!rhythm) { t.shift = delta; } break;
    case 0xf4:
        if (!rhythm && !ssg) {
            t.volume = std::min(t.volume + step, vmax);
        } else if (t.volume < vmax) {
            ++t.volume;
        }
        break;
    case 0xf3: t.volume = std::max(0, t.volume - step); break;
    case 0xf2:
    case 0xbf:
        if (!rhythm && (opcode == 0xf2 || t.kind != PartKind::P86)) {
            auto& lfo = opcode == 0xf2 ? t.lfo : t.secondary_lfo;
            lfo.delay = value;
            lfo.speed = arg[1];
            lfo.step = signed_byte(arg[2]);
            lfo.time = arg[3];
            lfo.reset();
        }
        break;
    case 0xf1: if (!rhythm) { t.lfo.flags = value > 7 ? 1 : value; t.lfo.reset(); } break;
    case 0xf0:
        if (ssg) {
            auto& v = ssg_[index - 6];
            if (v.extended) { v.stage = Stage::Release; v.env = -15; }
            v.extended = false;
            v.ar = value; v.dr = signed_byte(arg[1]); v.sr = arg[2]; v.rr = arg[3];
            if (v.stage == Stage::Attack) {
                v.counter = v.ar;
                if (v.ar == 0) { v.stage = Stage::Sustain; v.env = v.dr; }
            }
            if (v.stage == Stage::Sustain) { v.counter = v.sr; }
            if (v.stage == Stage::Release) { v.counter = v.rr; }
        }
        break;
    case 0xef: raw_register(index, value, arg[1]); break;
    case 0xee: if (ssg) { noise_period_ = value & 31; } break;
    case 0xed: if (ssg) { ssg_[index - 6].pattern = value & 63; } break;
    case 0xec:
        if (fm) {
            t.pan = value & 3;
            write_fm(index, 0xb4, (t.pan << 6) | (fm_[index].pan_delay == 0 ? fm_[index].am_pm : 0));
        }
        break;
    case 0xeb: rhythm_key(value); break;
    case 0xea:
    case 0xe9: {
        const int drum = (value >> 5) - 1;
        if (drum < 0 || drum >= 6) { return false; }
        auto& reg = rhythm_regs_[drum];
        reg = opcode == 0xea ? ((reg & 0xc0) | (value & 31)) : ((reg & 31) | ((value & 3) << 6));
        write_low(0x18 + drum, reg);
        break;
    }
    case 0xe8: rhythm_volume_ = value; rhythm_level(); break;
    case 0xe7: if (!rhythm) { t.shift = std::clamp(t.shift + delta, -32768, 32767); } break;
    case 0xe6:
        rhythm_volume_ = std::max(-32768, rhythm_volume_ + delta);
        if (rhythm_volume_ >= 64) { rhythm_volume_ = (rhythm_volume_ & 0x80) != 0 ? 0 : 63; }
        rhythm_level();
        break;
    case 0xe5: {
        if (value < 1 || value > 6) { return false; }
        auto& reg = rhythm_regs_[value - 1];
        reg = (reg & 0xe0) | std::clamp((reg & 31) + signed_byte(arg[1]), 0, 31);
        write_low(0x17 + value, reg);
        break;
    }
    case 0xe4: if (fm) { fm_[index].hard_lfo_delay = value; } break;
    case 0xe3: if (!rhythm || t.volume + value <= vmax) { t.volume = std::min(t.volume + value, vmax); } break;
    case 0xe2: t.volume = std::max(0, t.volume - value); break;
    case 0xe1:
        if (fm) {
            fm_[index].am_pm = value & 63;
            if (fm_[index].pan_delay == 0) { write_fm(index, 0xb4, (t.pan << 6) | fm_[index].am_pm); }
        }
        break;
    case 0xe0: if (fm) { write_low(0x22, value); } break;
    case 0xdf: measure_length_ = value != 0 ? value : 256; break;
    case 0xde: t.next_volume = std::min(t.volume + value, vmax); break;
    case 0xdd: t.next_volume = std::clamp(t.volume - value, 0, vmax); break;
    case 0xd6:
        if (!rhythm) {
            t.lfo.depth_speed = t.lfo.depth_left = value;
            t.lfo.depth = signed_byte(arg[1]);
        }
        break;
    case 0xd5: t.detune = std::clamp(t.detune + signed_word(arg), -(1 << 22), 1 << 22); break;
    case 0xd4:
        if (!t.muted) {
            if (value != 0) { percussion_start(value & 127); }
            else if (percussion_.id >= 0) {
                percussion_.segment = 1;
                percussion_.remaining = 1;
                percussion_tick();
            }
        }
        break;
    case 0xd2: if (value != 0) { start_fadeout(4.7f / value); } break;
    case 0xd0: if (ssg) { noise_period_ = std::clamp(noise_period_ + delta, 0, 31); } break;
    case 0xcf:
        if (fm) {
            auto& v = fm_[index];
            v.slots = value >> 4;
            if ((value & 15) != 0) { v.carriers = value & 15; }
            else if (index == 2) { v.carriers = kCarriers[v.fb_alg & 7]; }
            if (v.slots == 0) { key_off(index); }
        }
        break;
    case 0xcd:
        if (ssg) {
            auto& v = ssg_[index - 6];
            if (!v.extended) { v.stage = Stage::Release; v.env = 0; v.counter = 0; }
            v.extended = true;
            v.ar = value & 31; v.dr = arg[1] & 31; v.sr = arg[2] & 31;
            v.rr = arg[3] & 15; v.sl = 15 - (arg[3] >> 4); v.al = arg[4] & 15;
        }
        break;
    case 0xcc: if (ssg) { ssg_[index - 6].relative_detune = (value & 1) != 0; } break;
    case 0xcb: t.lfo.wave = value; break;
    case 0xca: t.lfo.timer_a = (value & 1) != 0; break;
    case 0xc9: if (ssg) { ssg_[index - 6].timer_a = (value & 1) != 0; } break;
    case 0xc8:
    case 0xc7:
        if (fm && index == 2) {
            auto& slots = fm_[index].slot_detune;
            for (std::size_t i = 0; i < slots.size(); ++i) {
                if ((value & (1 << i)) != 0) {
                    slots[i] = std::clamp((opcode == 0xc8 ? 0 : slots[i]) + signed_word(arg + 1), -32768, 32767);
                }
            }
        }
        break;
    case 0xc5: if (fm) { t.lfo.volume_mask = value & 15; } break;
    case 0xc4: if (!rhythm) { t.q_percent = value; } break;
    case 0xc3:
        if (fm) {
            t.pan = delta > 0 ? 2 : delta < 0 ? 1 : 3;
            write_fm(index, 0xb4, (t.pan << 6) | (fm_[index].pan_delay == 0 ? fm_[index].am_pm : 0));
        }
        break;
    case 0xc2: t.lfo.delay = value; t.lfo.reset(); break;
    case 0xc0:
        switch (value) {
        case 0: t.muted = false; break;
        case 1: t.muted = true; key_off(index); break;
        case 0xff: fm_down_ = arg[1]; break;
        case 0xfe: fm_down_ = std::clamp(fm_down_ + signed_byte(arg[1]), 0, 255); break;
        case 0xfd: ssg_down_ = arg[1]; break;
        case 0xfc: ssg_down_ = std::clamp(ssg_down_ + signed_byte(arg[1]), 0, 255); break;
        case 0xf9: rhythm_down_ = arg[1]; break;
        case 0xf5: case 0xf6: case 0xf7: case 0xf8: case 0xfa: case 0xfb: break;
        default: return false;
        }
        break;
    case 0xbe:
        if (!rhythm && t.kind != PartKind::P86) {
            t.secondary_lfo.flags = value & 7;
            t.secondary_lfo.reset();
        }
        break;
    case 0xbd:
        if (!rhythm && t.kind != PartKind::P86) {
            t.secondary_lfo.depth_speed = t.secondary_lfo.depth_left = value;
            t.secondary_lfo.depth = signed_byte(arg[1]);
        }
        break;
    case 0xbc: t.secondary_lfo.wave = value; break;
    case 0xbb: t.secondary_lfo.timer_a = (value & 1) != 0; break;
    case 0xba: if (fm) { t.secondary_lfo.volume_mask = value & 15; } break;
    case 0xb9: t.secondary_lfo.delay = value; t.secondary_lfo.reset(); break;
    case 0xb8:
        if (fm) {
            auto& voice = fm_[index];
            for (std::size_t i = 0; i < voice.tl.size(); ++i) {
                if ((value & voice.slots & (1 << i)) != 0) {
                    auto& level = voice.tl[i];
                    level = delta >= 0 ? arg[1] & 127 : std::clamp(level + signed_byte(arg[1]), 0, 127);
                    if (!t.muted) { write_fm(index, 0x40 + kSlotOffset[i], level); }
                }
            }
        }
        break;
    case 0xb7: {
        auto& lfo = (value & 128) != 0 ? t.secondary_lfo : t.lfo;
        const int count_left = value & 127;
        lfo.depth_count = lfo.changes_left = count_left != 0 ? count_left : 255;
        break;
    }
    case 0xb6:
        if (fm && (index != 2 || (fm_[index].slots & 1) != 0)) {
            auto& fb_alg = fm_[index].fb_alg;
            const int fb = delta >= 0 ? ((value | (value >> 5)) & 7)
                                      : std::clamp((fb_alg >> 3) + ((value & 0x40) != 0 ? delta : value & 7), 0, 7);
            fb_alg = (fb << 3) | (fb_alg & 7);
            write_fm(index, 0xb0, fb_alg);
        }
        break;
    case 0xb5:
        if (fm) {
            auto& v = fm_[index];
            v.slot_delay_mask = 15 ^ (value & 15);
            v.slot_counter = v.slot_delay = arg[1];
        }
        break;
    case 0xb3: if (!rhythm) { t.q_min = value; } break;
    case 0xb2: if (!rhythm) { t.default_shift = delta; } break;
    case 0xb1: if (!rhythm) { t.q_random = value; } break;
    default: break; // Known width; no device-specific effect to execute.
    }
    if (index == 2 && (opcode == 0xbe || opcode == 0xba || opcode == 0xf1 || opcode == 0xcf
                       || opcode == 0xc8 || opcode == 0xc7 || opcode == 0xc5)) {
        const auto& v = fm_[index];
        const bool special = std::any_of(v.slot_detune.begin(), v.slot_detune.end(), [](int d) { return d != 0; })
            || (v.slots != 0 && (v.slots != 15 || (t.lfo.volume_mask != 0 && (t.lfo.flags & 1) != 0)
                               || (t.secondary_lfo.volume_mask != 0 && (t.secondary_lfo.flags & 1) != 0)));
        const int mode = (fm_mode_ & 0x3f) | (special ? 0x40 : 0);
        if (mode != fm_mode_) {
            write_low(0x27, mode);
            t.last_pitch = -1;
        }
    }
    return true;
}

void PmdSynth::tick() noexcept {
    if (sequencing_ && ++measure_tick_ >= measure_length_) {
        measure_tick_ = 0;
        if (measure_ < 0x7fffffff) { ++measure_; }
    }
    sequencing_ = false;
    for (const auto i : kPartOrder) {
        tick_track(i, timer_a_ticks_);
        sequencing_ |= tracks_[i].position != 0;
    }
    timer_a_ticks_ = 0;
}

void PmdSynth::tick_track(std::size_t index, int timer_a_ticks) noexcept {
    auto& t = tracks_[index];
    if (t.position == 0) {
        update_voice(index, timer_a_ticks, false); // SSG release may outlive the track.
        return;
    }
    if (t.remaining > 0) {
        --t.remaining;
        if (t.held && t.remaining <= t.gate) {
            key_off(index);
        }
        if (t.remaining != 0) {
            update_voice(index, timer_a_ticks, false);
            return;
        }
    }

    for (std::size_t actions = 0; actions < kActionLimit; ++actions) {
        const bool pattern = t.pattern != 0;
        auto& pc = pattern ? t.pattern : t.position;
        if (!contains(pc)) {
            break;
        }
        const int op = song_[pc++];
        if (pattern) {
            if (op == 0xff) {
                t.pattern = 0;
                continue;
            }
            if (op < 0xc0) {
                int mask = 0;
                if (op >= 0x80) {
                    if (!contains(pc)) { break; }
                    mask = ((op & 63) << 8) | song_[pc++];
                }
                if (!contains(pc)) { break; }
                t.remaining = song_[pc++];
                if (!t.muted) {
                    for (int bit = 0; bit < 11; ++bit) {
                        if ((mask & (1 << bit)) != 0) { percussion_start(bit); break; }
                    }
                }
                return;
            }
        } else if (op == 0x80) {
            if (t.loop == 0) { break; }
            pc = t.loop;
            continue;
        } else if (op < 0x80) {
            if (t.kind == PartKind::Rhythm) {
                if (rhythm_table_ == 0) { break; }
                const std::size_t entry = rhythm_table_ + 2 * static_cast<std::size_t>(op);
                if (!contains(entry, 2)) { break; }
                t.pattern = static_cast<std::size_t>(word(song_.data() + entry));
                if (!contains(t.pattern)) { break; }
                continue;
            }
            if (!contains(pc)) { break; }
            const int length = song_[pc++];
            note(index, op, -1, length, pc, timer_a_ticks);
            return;
        } else if (op == 0xda && t.kind != PartKind::Rhythm && t.kind != PartKind::P86) {
            if (!contains(pc, 3) || song_[pc + 2] == 0) { break; }
            const int from = song_[pc], to = song_[pc + 1], length = song_[pc + 2];
            pc += 3;
            note(index, from, to, length, pc, timer_a_ticks);
            return;
        }
        if (!command(index, pc, static_cast<std::uint8_t>(op))) {
            break;
        }
    }
    // Truncated, unknown opcode, or a command-only cycle: silence this part
    // without reading outside the buffer or stalling the audio callback.
    t.position = t.pattern = 0;
    t.remaining = 0;
    key_off(index);
    update_voice(index, timer_a_ticks, false);
}

void PmdSynth::note(std::size_t index, int value, int destination, int length,
                    std::size_t& pc, int timer_a_ticks) noexcept {
    auto& t = tracks_[index];
    t.length = t.remaining = length;
    const bool ungated = contains(pc) && song_[pc] == 0xc1;
    if (ungated) { ++pc; }
    t.gate = t.q + (length * t.q_percent >> 8);
    if (t.q_random != 0) {
        const int random = sequence_random((t.q_random & 127) + 1);
        t.gate = std::max(0, t.gate + ((t.q_random & 128) != 0 ? -random : random));
    }
    if (t.q_min != 0) { t.gate = std::min(t.gate, std::max(0, length - t.q_min)); }
    if (ungated) { t.gate = 0; }
    if (contains(pc) && song_[pc] == 0xfb) { t.gate = -1; }

    if ((value & 15) == 12) { value = t.last_note; }
    t.last_note = value;
    const bool fm = t.kind == PartKind::Fm;
    const bool ssg = t.kind == PartKind::Ssg;
    const bool retrigger = !t.held || !t.tied;
    t.tied = false;
    t.slide = 0;
    if ((value & 15) >= 12 || t.muted || (fm && fm_[index].slots == 0)) {
        key_off(index);
        update_voice(index, timer_a_ticks, false);
        return;
    }
    t.note_volume = t.next_volume;
    t.next_volume = -1;
    if (!fm && !ssg) { return; }
    const int shift = t.shift + t.default_shift;
    t.key = note_key(value, shift);
    t.pitch = note_pitch(fm, t.key);
    if (destination >= 0 && destination <= 0x7f && (destination & 15) < 12) {
        const int key = note_key(destination, shift);
        t.slide = note_pitch(fm, key) - t.pitch;
        if (fm) { t.slide += (key / 12 - t.key / 12) * kFmPitch[0]; }
    }
    t.held = true;
    // A restored channel can retrigger at this real note, never at a delayed
    // slot event belonging to the note that was masked by the effect.
    if (fm) { wait_for_note_[index] = false; }
    if (retrigger) {
        for (auto* lfo : {&t.lfo, &t.secondary_lfo}) {
            if ((lfo->flags & 4) == 0) { lfo->reset(); }
        }
        if (fm) {
            auto& voice = fm_[index];
            fm_key(index, 0);
            voice.slot_counter = voice.slot_delay;
            voice.pan_delay = voice.hard_lfo_delay;
        } else {
            auto& voice = ssg_[index - 6];
            voice.stage = voice.extended || voice.ar != 0 ? Stage::Attack : Stage::Sustain;
            voice.env = voice.extended ? voice.al : voice.ar != 0 ? 0 : voice.dr;
            voice.counter = voice.extended ? voice.ar - 16 : voice.ar != 0 ? voice.ar : voice.sr;
        }
    }
    update_voice(index, timer_a_ticks, true, retrigger);
}

void PmdSynth::key_off(std::size_t index) noexcept {
    auto& track = tracks_[index];
    if (!track.held) { return; }
    track.held = false;
    if (index < 6) {
        fm_key(index, 0);
    } else if (index < 9) {
        auto& voice = ssg_[index - 6];
        voice.stage = !voice.extended && voice.rr == 0 ? Stage::Off : Stage::Release;
        voice.counter = voice.extended ? 2 * voice.rr - 16 : voice.rr;
    }
}

void PmdSynth::Lfo::reset() noexcept {
    value = 0;
    delay_left = delay;
    speed_left = wave == 2 || wave == 3 ? 1 : speed + 1;
    delta = step;
    time_left = time;
    changes_left = depth_count;
}

void PmdSynth::Lfo::change_depth() noexcept {
    if (depth_left <= 0 || --depth_left != 0) { return; }
    depth_left = depth_speed;
    if (changes_left == 0) { return; }
    if (changes_left > 0 && changes_left <= 127) { --changes_left; }
    const int magnitude = std::abs(delta) + depth;
    const int adjusted = magnitude < 128 ? magnitude : depth < 0 ? 0 : 127;
    delta = std::clamp(delta < 0 ? -adjusted : adjusted, -127, 127);
}

int PmdSynth::sequence_random(int maximum) noexcept {
    sequence_seed_ = (259 * sequence_seed_ + 3) & 0x7fff;
    return maximum <= 0 ? 0 : static_cast<int>(std::uint64_t{sequence_seed_} * maximum / 32767);
}

void PmdSynth::step_lfo(Lfo& lfo, int timer_a_ticks) noexcept {
    if ((lfo.flags & 3) == 0) { return; }
    if (lfo.delay_left > 0) { --lfo.delay_left; return; }
    const int clocks = lfo.timer_a ? timer_a_ticks : 1;
    constexpr int limit = 1 << 22; // Bound malformed, unending ramps.
    for (int i = 0; i < clocks; ++i) {
        if (lfo.speed_left != 1) {
            if (lfo.speed_left > 0 && lfo.speed_left != 255) { --lfo.speed_left; }
            continue;
        }
        lfo.speed_left = lfo.speed;
        auto& time = lfo.time_left;
        auto& value = lfo.value;
        switch (lfo.wave) {
        case 0: case 4: case 5: {
            const int step = lfo.wave == 5 ? std::abs(lfo.delta) * lfo.delta : lfo.delta;
            value = std::clamp(value + step, -limit, limit);
            if (value == 0) { lfo.change_depth(); }
            if (time != 255 && time >= 0 && --time == 0) {
                time = lfo.time * (lfo.wave == 4 ? 1 : 2);
                lfo.delta = -lfo.delta;
            }
            break;
        }
        case 1:
            value = std::clamp(value + lfo.delta, -limit, limit);
            if (time >= 0 && --time == 0) {
                value = -value;
                lfo.change_depth();
                time = 2 * lfo.time;
            }
            break;
        case 2:
            value = lfo.delta * time;
            lfo.change_depth();
            lfo.delta = -lfo.delta;
            break;
        case 6:
            if (time != 0) {
                if (time != 255) { --time; }
                value = std::clamp(value + lfo.delta, -limit, limit);
            }
            break;
        default: {
            const int depth = std::abs(lfo.delta) * time;
            value = depth - sequence_random(2 * depth);
            lfo.change_depth();
            break;
        }
        }
    }
}

void PmdSynth::step_ssg_envelope(SsgVoice& v) noexcept {
    if (v.stage == Stage::Off) { return; }
    if (!v.extended) {
        switch (v.stage) {
        case Stage::Attack:
            if (--v.counter <= 0) { v.stage = Stage::Sustain; v.env = v.dr; v.counter = v.sr; }
            break;
        case Stage::Sustain:
            if (v.sr != 0 && --v.counter <= 0) { v.env = std::max(-15, v.env - 1); v.counter = v.sr; }
            break;
        case Stage::Release:
            if (v.rr == 0) { v.env = -15; }
            else if (--v.counter <= 0) { --v.env; v.counter = v.rr; }
            if (v.env <= -15) { v.stage = Stage::Off; }
            break;
        default: break;
        }
        return;
    }
    const auto decay_counter = [](int rate) { return (rate - 16) * (rate < 16 ? 2 : 1); };
    if (v.stage == Stage::Attack) {
        if (v.counter > 0) {
            v.env += v.counter;
            if (v.env >= 15) {
                v.env = 15;
                v.stage = v.sl == 15 ? Stage::Sustain : Stage::Decay;
                v.counter = decay_counter(v.stage == Stage::Decay ? v.dr : v.sr);
            } else { v.counter = v.ar - 16; }
        } else if (v.ar != 0) { ++v.counter; }
        return;
    }
    const bool decay = v.stage == Stage::Decay;
    const bool release = v.stage == Stage::Release;
    const int rate = decay ? v.dr : release ? v.rr : v.sr;
    if (v.counter > 0) {
        v.env -= v.counter;
        if (decay && v.env < v.sl) {
            v.env = v.sl;
            v.stage = Stage::Sustain;
            v.counter = decay_counter(v.sr);
        } else {
            v.env = std::max(0, v.env);
            v.counter = release ? 2 * rate - 16 : decay_counter(rate);
        }
    } else if (rate != 0) { ++v.counter; }
}

void PmdSynth::update_voice(std::size_t index, int timer_a_ticks, bool new_note, bool retrigger) noexcept {
    if (index >= 9) { return; }
    auto& t = tracks_[index];
    if (t.key < 0) { return; }
    if (t.position != 0) {
        step_lfo(t.lfo, timer_a_ticks);
        step_lfo(t.secondary_lfo, timer_a_ticks);
    }
    const int pitch_lfo = ((t.lfo.flags & 1) != 0 ? t.lfo.value : 0)
        + ((t.secondary_lfo.flags & 1) != 0 ? t.secondary_lfo.value : 0);
    const int slide = portamento_offset(t.slide, t.length, t.remaining);
    const int volume = t.note_volume >= 0 ? t.note_volume : t.volume;
    const int detune = t.detune + pitch_lfo;
    // A rest keeps the last hardware pitch for the release unless pitch LFO is active.
    const bool pitch_enabled = (t.last_note & 15) < 12 || ((t.lfo.flags | t.secondary_lfo.flags) & 1) != 0;
    if (index < 6) {
        if (t.muted) { return; }
        auto& v = fm_[index];
        const int level = std::clamp((volume * (256 - fm_down_)) >> 8, 0, 127);
        write_fm_volume(chip_, index, v, level, t.lfo, &t.secondary_lfo, this);
        const int pitch = fm_pitch(t.key / 12, t.pitch + slide + detune);
        if (pitch_enabled && index == 2 && (fm_mode_ & 0xc0) != 0) {
            constexpr int low_reg[4] = {0xa9, 0xaa, 0xa8, 0xa2};
            const int base = fm_pitch(t.key / 12, t.pitch + slide + t.detune);
            for (unsigned i : {3u, 2u, 1u, 0u}) {
                if ((v.slots & (1 << i)) == 0) { continue; }
                int fnum = (base & 0x7ff) + v.slot_detune[i];
                for (const auto* lfo : {&t.lfo, &t.secondary_lfo}) {
                    const int mask = lfo->volume_mask != 0 ? lfo->volume_mask : 15;
                    if ((lfo->flags & 1) != 0 && (mask & (1 << i)) != 0) { fnum += lfo->value; }
                }
                const int slot_pitch = fm_pitch(base >> 11, fnum);
                write_low(low_reg[i] + 4, slot_pitch >> 8);
                write_low(low_reg[i], slot_pitch & 255);
            }
        } else if (pitch_enabled && (new_note || pitch != t.last_pitch)) {
            write_fm(index, 0xa4, pitch >> 8);
            write_fm(index, 0xa0, pitch & 255);
        }
        if (pitch_enabled) { t.last_pitch = pitch; }
        if (new_note || (v.pan_delay > 0 && --v.pan_delay == 0)) {
            write_fm(index, 0xb4, (t.pan << 6) | (v.pan_delay == 0 ? v.am_pm : 0));
        }
        if (t.held && (new_note || (v.slot_counter > 0 && --v.slot_counter == 0))) {
            fm_key(index, v.slots & (v.slot_counter != 0 ? v.slot_delay_mask : 15));
        }
    } else {
        const auto channel = index - 6;
        auto& voice = ssg_[channel];
        const int base = t.pitch + slide;
        const auto relative = [base](int factor) {
            const auto product = std::int64_t{base} * factor;
            return static_cast<int>(product >= 0 ? product / 4096 + 1 : (product - 4095) / 4096 - 1);
        };
        const int adjustment = voice.relative_detune ? relative(t.detune) + relative(pitch_lfo) : detune;
        const int period = pitch_enabled ? std::clamp(base - adjustment, 0, 4095) : voice.period;
        const int count = retrigger ? (voice.extended ? 1 : 0) : (voice.timer_a ? timer_a_ticks : 1);
        for (int i = 0; i < count; ++i) { step_ssg_envelope(voice); }
        const int reduced = volume * (256 - ssg_down_) >> 8;
        const int enveloped = voice.extended ? ((reduced * (voice.env + 1) / 8) + 1) / 2
                                             : std::min(15, reduced + voice.env);
        const int volume_lfo = ((t.lfo.flags & 2) != 0 ? t.lfo.value : 0)
            + ((t.secondary_lfo.flags & 2) != 0 ? t.secondary_lfo.value : 0);
        const bool silent_envelope = voice.extended ? voice.env == 0 : enveloped <= 0;
        const int level = t.muted || voice.stage == Stage::Off || reduced <= 0 || silent_envelope
                        ? 0 : std::clamp(enveloped + volume_lfo, 0, 15);
        if (channel != 2 || percussion_.id < 0) {
            if (new_note || level != voice.level) { write_low(0x08 + channel, level); }
            if (new_note || period != voice.period) {
                write_low(2 * channel, period & 255);
                write_low(2 * channel + 1, period >> 8);
            }
            if (new_note) { ssg_key(channel); }
        }
        voice.period = period;
        voice.level = level;
    }
}

void PmdSynth::play_se(SfxId id) noexcept {
    // ReC98 uses 1 for shot/menu move, 3 for enemy kill and bullets, 11 for
    // pickup/menu confirm, 2 for a miss, 13 for bomb, and 15 for explosions.
    // Graze has no original SE; use the short hit cue. Menu cancel uses the
    // same cue as backing out of the options menu.
    constexpr int map[] = {0, 1, 1, 4, 3, 3, 11, 10, 13, 2, 11, 11, 12, 15};
    const auto sound = static_cast<std::size_t>(id);
    if (sound != 0 && sound < sizeof(map) / sizeof(*map)) { play_se_id(map[sound]); }
}

void PmdSynth::play_se_id(int se_id) noexcept {
    if (se_id <= 0) { stop_se(); return; }
    if (se_volume_ == 0 || se_id > 15 || !is_efc_loaded()) { return; }
    const auto start = se_offsets_[se_id];
    if (efc_[start] == 0x80) { return; }

    // TH04 priority arbitration precedes this call. Every accepted request
    // preempts the one shared FM voice, including shot/menu requests.
    const auto ch = se_channel_;
    fm_key_register(chip_, ch, 0);
    se_slot_ = {};
    se_slot_.position = start;
    se_slot_.until_tick = std::int64_t{sample_rate_} * kTimerAClocks;
    se_rendering_ = true;
    chip_.write_low(0x29, 0x83);
    if (ch == 2) { chip_.write_low(0x27, static_cast<std::uint8_t>(fm_mode_ & 0x3f)); }
    for (int offset : kSlotOffset) { fm_register(chip_, ch, 0x90 + offset, 0); }
    fm_register(chip_, ch, 0xb4, 0xc0); // Both speakers, no hardware LFO depth.
    tick_se(ch); // Key on immediately, then count full Timer A periods.
}

void PmdSynth::tick_se(std::size_t ch) noexcept {
    auto& slot = se_slot_;
    if (slot.remaining > 0 && --slot.remaining > 0) {
        if (slot.held) { update_se_voice(ch); }
        return;
    }
    // load_efc validated every instruction and both directions of each loop.
    // Run the counters in the slot, never in the shared bytecode.
    for (std::size_t actions = 0; actions < kActionLimit; ++actions) {
        if (slot.position >= efc_.size()) { break; }
        const int op = efc_[slot.position++];
        if (op == 0x80) { break; }
        const int operands = efc_operands(op);
        if (operands < 0 || !has_bytes(efc_.size(), slot.position, static_cast<std::size_t>(operands))) { break; }
        const auto* arg = efc_.data() + slot.position;
        slot.position += static_cast<std::size_t>(operands);
        if (op < 0x80) {
            note_se(ch, op, -1, arg[0]);
            return;
        }
        switch (op) {
        case 0xff:
            std::copy_n(efc_.data() + se_programs_[arg[0]], slot.patch.size(), slot.patch.begin());
            write_patch(chip_, ch, slot.voice, slot.patch.data());
            slot.held = false;
            break;
        case 0xfd: slot.volume = std::min(127, int{arg[0]}); break;
        case 0xfb: slot.tied = true; break;
        case 0xfa: slot.detune = signed_word(arg); break;
        case 0xf9:
            if (slot.loop_depth >= slot.loop_counts.size()) { release_se(); return; }
            slot.loop_counts[slot.loop_depth++] = 0;
            break;
        case 0xf8:
            if (slot.loop_depth == 0) { release_se(); return; }
            if (++slot.loop_counts[slot.loop_depth - 1] < arg[0]) {
                slot.position = static_cast<std::size_t>(word(arg + 2)) + 2;
            } else {
                --slot.loop_depth;
            }
            break;
        case 0xf5: slot.shift = signed_byte(arg[0]); break;
        case 0xf4: slot.volume = std::min(127, slot.volume + 4); break;
        case 0xf3: slot.volume = std::max(0, slot.volume - 4); break;
        case 0xf2:
            slot.lfo.delay = arg[0]; slot.lfo.speed = arg[1];
            slot.lfo.step = signed_byte(arg[2]); slot.lfo.time = arg[3];
            slot.lfo.reset();
            break;
        case 0xf1: slot.lfo.flags = arg[0] > 7 ? 1 : arg[0]; slot.lfo.reset(); break;
        case 0xda: note_se(ch, arg[0], arg[1], arg[2]); return;
        }
    }
    release_se();
}

void PmdSynth::release_se() noexcept {
    auto& slot = se_slot_;
    fm_key_register(chip_, se_channel_, 0);
    slot.position = 0;
    slot.held = false;
    // OpnaChip exposes whole-chip activity, which cannot be used while BGM
    // is sounding. Bound this voice's release from full envelope amplitude
    // to 0x3ff using the core's EG rates, key scaling and native clock. This
    // is deliberately conservative (actual decay can finish sooner), rather
    // than cutting tails at 0x80 or waiting forever on unrelated BGM voices.
    const unsigned pitch = static_cast<unsigned>(slot.hardware_pitch);
    const unsigned keycode = (((pitch >> 10) & 15) << 1) | ((0xfe80u >> ((pitch >> 7) & 15)) & 1);
    std::uint64_t native_samples = 0;
    for (unsigned op = 0; op < 4; ++op) {
        const unsigned ksr = keycode >> ((slot.patch[8 + op] >> 6) ^ 3);
        const unsigned rate = std::min(63u, (slot.patch[20 + op] & 15u) * 4 + 2 + ksr);
        const unsigned shift = rate >> 2;
        std::uint64_t samples;
        if (rate < 48) {
            // Each complete eight-event cycle advances at least this far.
            const unsigned sum = rate < 6 ? 4 : rate < 8 ? 6 : 4 + (rate & 3);
            const std::uint64_t interval = std::uint64_t{3} << (11 - shift);
            samples = interval * 8 * ((1023 + sum - 1) / sum + 1);
        } else {
            // Fast-rate phase selection can skip entries. Use the smallest
            // increment instead of assuming all eight entries are visited.
            const unsigned minimum = 1u << std::min(3u, (rate - 48) / 4);
            samples = 3 * ((1023 + minimum - 1) / minimum + 8);
        }
        native_samples = std::max(native_samples, samples);
    }
    slot.release_frames = (native_samples * OpnaChip::clocks_per_sample * sample_rate_ + kClock - 1) / kClock
        + 2; // Include interpolation/key-write latency.
}

void PmdSynth::note_se(std::size_t ch, int value, int destination, int length) noexcept {
    auto& slot = se_slot_;
    slot.remaining = slot.length = length;
    if ((value & 15) == 12) { value = slot.last_note; }
    slot.last_note = value;
    const bool retrigger = !slot.held || !slot.tied;
    slot.tied = false;
    if ((value & 15) == 15) {
        fm_key_register(chip_, ch, 0);
        slot.held = false;
        return;
    }
    slot.key = note_key(value, slot.shift);
    slot.pitch = note_pitch(true, slot.key);
    slot.slide = 0;
    if (destination >= 0) {
        const int target = note_key(destination, slot.shift);
        slot.slide = (target / 12 - slot.key / 12) * kFmPitch[0] + note_pitch(true, target) - slot.pitch;
    }
    if (retrigger) {
        fm_key_register(chip_, ch, 0);
        if ((slot.lfo.flags & 4) == 0) { slot.lfo.reset(); }
    }
    update_se_voice(ch);
    if (retrigger) { fm_key_register(chip_, ch, 15); }
    slot.held = true;
}

void PmdSynth::update_se_voice(std::size_t ch) noexcept {
    auto& slot = se_slot_;
    step_lfo(slot.lfo, 1);
    const int lfo = (slot.lfo.flags & 1) != 0 ? slot.lfo.value : 0;
    const int slide = portamento_offset(slot.slide, slot.length, slot.remaining);
    const int pitch = fm_pitch(slot.key / 12, slot.pitch + slide + slot.detune + lfo);
    write_fm_volume(chip_, ch, slot.voice, std::max(0, slot.volume - gain_attenuation(se_volume_)), slot.lfo, nullptr);
    fm_register(chip_, ch, 0xa4, pitch >> 8);
    fm_register(chip_, ch, 0xa0, pitch & 255);
    slot.hardware_pitch = pitch;
}

void PmdSynth::step_se() noexcept {
    if (!se_rendering_) { return; }
    auto& slot = se_slot_;
    if (slot.position == 0) {
        if (slot.release_frames == 0 || !chip_.has_active_voices()) { finish_se(); }
        else { --slot.release_frames; }
        return;
    }
    // Preserve the audited Timer-A period and rational fractional remainder.
    const auto period = std::int64_t{sample_rate_} * kTimerAClocks;
    while (slot.position != 0 && slot.until_tick <= 0) {
        slot.until_tick += period;
        tick_se(se_channel_);
    }
    if (slot.position != 0) { slot.until_tick -= kClock; }
}

void PmdSynth::render_stereo_i16(std::int16_t* out_interleaved, std::size_t frame_count) noexcept {
    if (out_interleaved == nullptr) { return; }
    for (std::size_t frame = 0; frame < frame_count; ++frame) {
        float left = 0, right = 0;
        if (loaded_ && !paused_) {
            // Carry the fractional sample remainder in clock*sample-rate units.
            // The timer has already reloaded when the command changes register B.
            while (until_timer_a_ <= 0 || until_tick_ <= 0) {
                if (until_timer_a_ <= until_tick_) {
                    until_timer_a_ += std::int64_t{sample_rate_} * kTimerAClocks;
                    ++timer_a_ticks_;
                    percussion_tick();
                } else {
                    until_tick_ += std::int64_t{sample_rate_} * kTimerBPrescale * (256 - timer_b_);
                    tick();
                }
            }
            until_tick_ -= kClock;
            until_timer_a_ -= kClock;
            refresh_bgm_gain();
            if ((fade_left_ != 0 && --fade_left_ == 0)
                || (!sequencing_ && ((!se_rendering_ && !chip_.has_active_voices()) || ++tail_frames_ >= 2 * sample_rate_))) {
                stop_bgm();
            }
        }
        step_se();
        if (loaded_ || se_rendering_) {
            // A single render advances the shared FM/LFO/envelope hardware.
            chip_.render_resampled(static_cast<std::uint32_t>(sample_rate_), left, right);
        }
        *out_interleaved++ = linear_pcm(left);
        *out_interleaved++ = linear_pcm(right);
    }
}

} // namespace th04
