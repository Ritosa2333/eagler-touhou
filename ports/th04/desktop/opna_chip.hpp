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

#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace th04 {

// YM2608 playback core. Timer IRQ scheduling and external ADPCM-B are not part
// of this interface. Register writes and rendering never allocate.
class OpnaChip {
public:
    static constexpr std::uint32_t clock_hz = 7987200;
    static constexpr std::uint32_t clocks_per_sample = 144;

    OpnaChip() noexcept;
    void reset() noexcept;
    void write_low(std::uint8_t reg, std::uint8_t val) noexcept;
    void write_high(std::uint8_t reg, std::uint8_t val) noexcept;

    // Native clock / 144. SSG is integrated at its own divider within each frame.
    void generate_stereo(std::int32_t& out_l, std::int32_t& out_r) noexcept;
    // Causal linear interpolation with exact rational rate, normalized to 32768.
    void render_resampled(std::uint32_t sample_rate, float& out_l, float& out_r) noexcept;
    bool has_active_voices() const noexcept;
    void set_psg_gain(std::uint16_t numerator, std::uint16_t denominator) noexcept;

    // Load either the optional 8 KiB internal ADPCM-A image or six PCM drums.
    // Assets survive reset. A null/empty ROM clears it and selects the PCM bank.
    bool set_rhythm_rom(const std::uint8_t* bytes, std::size_t size) noexcept;
    bool set_rhythm_sample(std::size_t voice, std::uint32_t rate,
                           const std::int16_t* samples, std::size_t count);

private:
    enum class Eg : unsigned { Attack, Decay, Sustain, Release };
    struct Envelope {
        unsigned attenuation = 0x3ff, sustain = 0x3ff, ssg_mode = 0;
        std::array<unsigned, 4> rates{};
        Eg state = Eg::Release;
        bool ssg_enabled = false, inverted = false, keyed = false;
        void key(bool on) noexcept;
        void attack(bool restart) noexcept;
        void clock(std::uint32_t counter) noexcept;
    };
    struct Operator {
        std::uint32_t phase = 0, phase_step = 0, block_freq = 0;
        unsigned multiple = 1, pm = 0, total_level = 0;
        int detune = 0;
        Envelope envelope{};
        bool am = false, key_live = false, pending_off = false;
        void clock(std::uint32_t counter, int raw_pm) noexcept;
        int volume(int modulation, unsigned am_offset) const noexcept;
    };
    struct FmChannel {
        std::array<Operator, 4> operators{};
        int feedback0 = 0, feedback1 = 0, feedback_in = 0;
        unsigned algorithm = 0, feedback = 0, pan = 3, am = 0;
        bool active = false;
        int render(unsigned am_offset) noexcept;
    };
    struct Ssg {
        std::array<std::uint8_t, 16> regs{};
        std::array<unsigned, 3> tone_count{}, tone_state{};
        unsigned envelope_count = 0, envelope_state = 0, noise_count = 0, noise_state = 1;
        int clock() noexcept;
    };
    struct RhythmVoice {
        std::vector<std::int16_t> pcm;
        std::uint64_t pos = 0, step = 0;
        unsigned reg = 0, nibble = 0;
        int accumulator = 0, index = 0;
        bool playing = false;
    };
    using Stereo = std::array<std::int32_t, 2>;

    void write_fm(unsigned address, std::uint8_t value) noexcept;
    void prepare_fm() noexcept;
    void clock_fm() noexcept;
    void write_rhythm(unsigned reg, std::uint8_t value) noexcept;
    void clock_rhythm_rom() noexcept;
    void mix_rhythm_rom(Stereo& mix) const noexcept;
    void mix_rhythm_pcm(Stereo& mix) noexcept;

    std::array<std::uint8_t, 0x200> regs_{};
    std::array<FmChannel, 6> fm_{};
    Ssg ssg_{};
    std::array<RhythmVoice, 6> rhythm_{};
    std::array<std::uint8_t, 0x2000> rhythm_rom_{};
    Stereo held_fm_{}, previous_{}, current_{};
    std::uint64_t resample_phase_ = 0;
    std::uint32_t resample_rate_ = 0, env_counter_ = 0, lfo_counter_ = 0;
    unsigned prepare_count_ = 0, irq_enable_ = 0x1f, prescale_ = 6;
    unsigned fm_hold_ = 0, ssg_hold_ = 0, rhythm_level_ = 0;
    unsigned psg_gain_num_ = 1, psg_gain_den_ = 1;
    int held_ssg_ = 0;
    bool dirty_ = true, rom_present_ = false;
};

} // namespace th04
