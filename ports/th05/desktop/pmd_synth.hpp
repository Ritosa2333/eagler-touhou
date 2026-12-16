#pragma once

#include "opna_chip.hpp"

#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace th05 {

enum class SfxId : std::uint8_t {
    None = 0,
    PlayerShot = 1,
    MenuMove = 2,
    EnemyHit = 3,
    EnemyKill = 4,
    BulletFire = 5,
    ItemPickup = 6,
    Graze = 7,
    Bomb = 8,
    PlayerMiss = 9,
    MenuOk = 10,
    MenuCancel = 11,
    BossPhaseClear = 12,
    BossExplode = 13,
};

// One instance per audio stream. Serialize all access externally; only loading
// can allocate after construction. Playback owns both banks. ADPCM/P86 parts
// are silent without external samples; this interface does not load those banks
// or the OPNA rhythm ROM. PMD SSG percussion needs no external samples.
class PmdSynth {
public:
    explicit PmdSynth(int sample_rate = 44100) noexcept;

    // Starts a new song on success. A failed load leaves the current song intact.
    bool load_pmd(const std::uint8_t* data, std::size_t size, std::string* error = nullptr);
    void stop_bgm() noexcept;
    void set_paused(bool paused) noexcept; // Freezes BGM sequencing/fade and mutes its sources, not SE.
    void start_fadeout(float seconds = 1.5f) noexcept;
    void set_bgm_volume(float vol) noexcept;
    void set_se_volume(float vol) noexcept;
    bool is_bgm_loaded() const noexcept;
    std::array<int,8> piano() const noexcept {
        std::array<int,8> result{};
        for (std::size_t i=0;i<result.size();++i)
            result[i]=tracks_[i].held ? tracks_[i].last_note : 255;
        return result;
    }
    int measure() const noexcept; // Zero-based bars; -1 without a playing song.

    // Commit an already validated temporary synth. Swaps leave old allocations
    // in prepared, so the host can destroy them outside the audio mutex.
    void adopt_bgm(PmdSynth& prepared) noexcept;
    void adopt_efc(PmdSynth& prepared) noexcept;

    // Copies the EFC bank. Success stops the old effects; failure preserves them.
    bool load_efc(const std::uint8_t* data, std::size_t size, std::string* error = nullptr);
    bool is_efc_loaded() const noexcept;
    // TH04's raw IDs 1..15; positive IDs are ignored until a bank is loaded.
    // Nonpositive IDs stop the effect and restore the stolen BGM channel.
    void play_se_id(int se_id) noexcept;
    void play_se(SfxId id) noexcept;
    void render_stereo_i16(std::int16_t* out_interleaved, std::size_t frame_count) noexcept;

private:
    enum class Stage : std::uint8_t { Off, Attack, Decay, Sustain, Release };
    enum class PartKind : std::uint8_t { Fm, Ssg, Adpcm, P86, Rhythm };

    struct FmVoice {
        std::array<int, 4> tl{}, slot_detune{};
        int fb_alg = 0, slots = 15, carriers = 0, am_pm = 0, modulated_slots = 0;
        int hard_lfo_delay = 0, pan_delay = 0;
        int slot_delay = 0, slot_counter = 0, slot_delay_mask = 15;
    };
    struct SsgVoice {
        Stage stage = Stage::Off;
        int pattern = 7;
        bool relative_detune = false, extended = false, timer_a = false;
        int ar = 0, dr = 0, sr = 0, rr = 0, sl = 0, al = 0;
        int env = 0, counter = 0, period = -1, level = 0;
    };
    struct Lfo {
        int delay = 0, speed = 0, step = 0, time = 0, wave = 0, flags = 0;
        int delay_left = 0, speed_left = 0, delta = 0, time_left = 0, value = 0, volume_mask = 0;
        int depth_speed = 0, depth_left = 0, depth = 0, depth_count = -1, changes_left = -1;
        bool timer_a = false;
        void reset() noexcept;
        void change_depth() noexcept;
    };
    struct Track {
        PartKind kind = PartKind::Fm;
        std::size_t position = 0, loop = 0, pattern = 0;
        int remaining = 0, gate = 0, q = 0, q_percent = 0, q_min = 0, q_random = 0;
        int volume = 0, note_volume = -1, next_volume = -1, pan = 3;
        int shift = 0, default_shift = 0, detune = 0;
        int last_note = 0xff, key = -1, pitch = 0, slide = 0, length = 0;
        int last_pitch = -1;
        Lfo lfo{}, secondary_lfo{};
        bool muted = false, tied = false, held = false;
    };
    struct SsgPercussion {
        int id = -1, segment = 0, remaining = 0, tone = 0, noise = 0, noise_counter = 0;
    };
    static constexpr std::size_t kSeLoopDepth = 16;
    struct SeSlot {
        std::size_t position = 0, loop_depth = 0;
        std::array<int, kSeLoopDepth> loop_counts{};
        std::int64_t until_tick = 0;
        std::uint64_t release_frames = 0;
        std::array<std::uint8_t, 25> patch{};
        int remaining = 0, length = 0, volume = 108, shift = 0, detune = 0;
        int last_note = 0x0f, key = 0, pitch = 0, slide = 0, hardware_pitch = 0;
        bool held = false, tied = false;
        FmVoice voice{};
        Lfo lfo{};
    };

    bool contains(std::size_t offset, std::size_t count = 1) const noexcept;
    void tick() noexcept;
    void tick_track(std::size_t index, int timer_a_ticks) noexcept;
    bool command(std::size_t index, std::size_t& pc, std::uint8_t opcode) noexcept;
    void note(std::size_t index, int value, int destination, int length,
              std::size_t& pc, int timer_a_ticks) noexcept;
    void key_off(std::size_t index) noexcept;
    void update_voice(std::size_t index, int timer_a_ticks, bool new_note, bool retrigger = false) noexcept;
    void step_lfo(Lfo& lfo, int timer_a_ticks) noexcept;
    int sequence_random(int maximum) noexcept;
    void step_ssg_envelope(SsgVoice& voice) noexcept;
    void rhythm_key(int value) noexcept;
    void rhythm_level() noexcept;
    void percussion_start(int id) noexcept;
    void percussion_segment() noexcept;
    void percussion_tick() noexcept;
    void ssg_key(std::size_t channel) noexcept;
    void write_low(int reg, int value) noexcept;
    void write_fm(std::size_t index, int reg, int value) noexcept;
    void fm_key(std::size_t index, int slots) noexcept;
    void apply_patch(std::size_t index, int id) noexcept;
    void write_patch(std::size_t index, const std::uint8_t* patch) noexcept;
    static void write_patch(OpnaChip& chip, std::size_t index, FmVoice& voice,
                            const std::uint8_t* patch, PmdSynth* bgm = nullptr) noexcept;
    static void write_fm_volume(OpnaChip& chip, std::size_t index, FmVoice& voice,
                                int level, const Lfo& lfo, const Lfo* secondary,
                                PmdSynth* bgm = nullptr) noexcept;
    void write_bgm_register(unsigned address, int value) noexcept;
    void output_bgm_register(unsigned address, int value) noexcept;
    void refresh_bgm_gain() noexcept;
    void finish_se() noexcept;
    void stop_se() noexcept;
    void release_se() noexcept;
    void raw_register(std::size_t index, int reg, int value) noexcept;
    void tick_se(std::size_t channel) noexcept;
    void note_se(std::size_t channel, int value, int destination, int length) noexcept;
    void update_se_voice(std::size_t channel) noexcept;
    void step_se() noexcept;

    int sample_rate_;
    OpnaChip chip_{};
    // Unattenuated current BGM register image, including writes masked by SE.
    std::array<std::uint8_t, 0x200> bgm_regs_{};
    std::array<bool, 0x200> bgm_reg_valid_{};
    std::array<bool, 6> wait_for_note_{};
    std::size_t se_channel_ = 5;
    int bgm_attenuation_ = 0;
    std::vector<std::uint8_t> song_; // All PMD addresses are relative to byte 1.
    std::vector<std::uint8_t> efc_;  // EFC addresses are relative to byte 0.
    std::array<std::size_t, 128> se_offsets_{};
    std::array<std::size_t, 256> se_programs_{};
    SeSlot se_slot_{};
    std::size_t header_size_ = 0, rhythm_table_ = 0;
    std::array<std::size_t, 256> programs_{}; // Zero means no record for that id.
    std::size_t first_program_ = 0;
    std::array<Track, 11> tracks_{};
    std::array<FmVoice, 6> fm_{};
    std::array<SsgVoice, 3> ssg_{};
    std::array<int, 6> rhythm_regs_{};
    SsgPercussion percussion_{};
    std::int64_t until_tick_ = 0, until_timer_a_ = 0;
    int timer_b_ = 200, quarter_ = 79, timer_a_ticks_ = 0, tail_frames_ = 0;
    int measure_ = 0, measure_tick_ = 0, measure_length_ = 96;
    int noise_period_ = 0, ssg_mixer_ = 0xbf, rhythm_volume_ = 60, fm_mode_ = 0x3f;
    int fm_down_ = 0, ssg_down_ = 0, rhythm_down_ = 0;
    std::uint32_t sequence_seed_ = 0;
    float bgm_volume_ = 1, se_volume_ = 1;
    std::uint64_t fade_left_ = 0, fade_total_ = 0;
    double fade_start_ = 1;
    bool loaded_ = false, paused_ = false, sequencing_ = false, se_rendering_ = false;
};

} // namespace th05
