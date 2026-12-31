#pragma once
#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>

namespace th04 {

// master.lib bgm_read_sdata, bgm_timerhook and bgm_effect_sound, PC-98
// 10 MHz family. The timer keeps running between one-based sound requests.
class EfsBeeper {
    using Effect = std::array<std::uint16_t, 256>;
    std::array<Effect, 16> bank_{};
    int count_ = 0, selected_ = -1;
    std::size_t cursor_ = 0;
    static constexpr std::uint64_t clock = 2457600;
    const std::uint64_t rate_, tick_;
    std::uint64_t timer_ = 0, wave_ = 0, period_ = 0, high_ = 0;
    int gain_ = 8192;

    void advance() noexcept {
        if (selected_ < 0) return;
        const unsigned hz = cursor_ < 256 ? bank_[selected_][cursor_++] : 0;
        if (!hz) { stop(); return; }
        const auto divisor = std::min<std::uint64_t>(65535, clock / hz);
        period_ = divisor * rate_;
        high_ = ((divisor + 1) / 2) * rate_;
        wave_ = 0;
    }

public:
    explicit EfsBeeper(int rate) : rate_(std::max(rate, 8000)), tick_(2458 * rate_) {}

    bool load(const std::uint8_t* data, std::size_t size) noexcept {
        if (!data || !size || size > 65534) return false;
        std::array<Effect, 16> bank{};
        std::size_t slot = 0, note = 0;
        for (std::size_t i = 0; i < size && slot < bank.size();) {
            const unsigned first = data[i++];
            if (first == 255) break;
            if (first == ';') {
                while (i < size && data[i] != '\n' && data[i] != 255) ++i;
                continue;
            }
            if (first < '0' || first > '9') continue;
            std::uint16_t hz = first - '0';
            while (i < size && data[i] >= '0' && data[i] <= '9')
                hz = static_cast<std::uint16_t>(hz * 10 + data[i++] - '0');
            bank[slot][note++] = hz;
            if (hz == 0 || note == bank[slot].size()) { ++slot; note = 0; }
        }
        if (!slot) return false;
        stop();
        bank_ = bank;
        count_ = static_cast<int>(slot);
        return true;
    }

    void volume(float gain) noexcept {
        gain_ = static_cast<int>(8192 * std::clamp(gain, 0.f, 1.f));
        if (!gain_) stop();
    }
    void stop() noexcept { selected_ = -1; period_ = 0; }
    void play(int id) noexcept {
        if (id < 1 || id > count_ || !gain_) return;
        selected_ = id - 1;
        cursor_ = 0;
        period_ = 0;
    }
    void mix(std::int16_t* out, std::size_t frames) noexcept {
        // TCNTMAX is 20. Interrupts 4, 8, 12 and 16 advance the effect.
        // Tick 20 resets the counter and is reserved for music.
        const auto cycle = 20 * tick_;
        if (selected_ < 0) {
            timer_ = (timer_ + frames * clock) % cycle;
            return;
        }
        for (std::size_t i = 0; i < frames; ++i) {
            timer_ += clock;
            wave_ += clock;
            if (timer_ >= cycle) timer_ -= cycle;
            else if (timer_ % (4 * tick_) < clock) {
                advance();
                wave_ = timer_ % tick_;
            }
            if (!period_) continue;
            if (wave_ >= period_) wave_ %= period_;
            const int sample = wave_ < high_ ? gain_ : -gain_;
            for (int c = 0; c < 2; ++c) {
                auto& dst = out[2 * i + c];
                dst = static_cast<std::int16_t>(std::clamp(dst + sample, -32768, 32767));
            }
        }
    }
};

} // namespace th04
