// th16 帧计时——原版 0x45a8a0 入口：
//   若 DAT_004d9d1c & 0x40（可变帧率追帧），while (logical(+0x2088) < target(+0x2078)) logical += 1/60；
//   之后跑一遍更新链 0x401460；绘制链 0x4015a0 受跳帧计数 DAT_004c12c4 节制。
// 原版每次调用只跑一个逻辑步，由主循环按 QueryPerformanceCounter 节拍重复调用。
// 浏览器只有 rAF 一个节拍（60/120/144Hz 不定），因此在这里把墙钟差折算成逻辑步数，
// 由 Application::step_at 逐步调用 logic_step，保证 60 逻辑帧/秒与原版一致。
#pragma once
#include "Types.hpp"

namespace th16 {

enum class InputTiming { Idle, Regular, HighRefresh, CatchUp };

struct FrameClock {
    static constexpr double kStep = 1.0 / 60.0;
    static constexpr double kResyncGap = 0.5;  // 超过半秒（标签页挂起等）直接对齐，不补帧
    static constexpr u32 kMaxSteps = 4;        // 60 Hz 模式单个宿主帧最多追 4 步

    double now = 0;          // 墙钟秒（宿主写入；对应 +0x2078）
    double logical = 0;      // 已消费的逻辑时间（+0x2088）
    bool started = false;
    bool catch_up = true;    // DAT_004d9d1c & 0x40
    u32 subframes = 0;       // 本宿主帧应执行的逻辑步数

    // 只用最近几次刷新判断能否分次追帧，单次长停顿不代表显示器切回低刷新率。
    u32 fast_samples = 0;
    bool high_refresh() const { return fast_samples != 0; }

    u32 prediction_steps() const { return subframes > 1 ? subframes - 1 : subframes; }

    InputTiming input_timing() const {
        if (!subframes) return InputTiming::Idle;
        if (!high_refresh()) return InputTiming::Regular;
        // 高刷每次最多推进一步。扣除这一步后仍积压三步才预送，避免轻微抖动增加触控延迟。
        return now - logical >= 3 * kStep ? InputTiming::CatchUp : InputTiming::HighRefresh;
    }

    // 两次 60 Hz 回调都在半帧舍入边界附近时，微小抖动可能交替发出 2 步和 0 步。
    // 一帧内的相位差留在 logical 中，连续准点的回调各取一步，不抹去慢漂移。
    u32 begin_network_frame(double wall_seconds) {
        const double elapsed = wall_seconds - now;
        if (!started || elapsed < 0 || elapsed > kResyncGap) fast_samples = 0;
        else if (elapsed > 0 && elapsed < kStep * 0.7) fast_samples = 6;
        else if (fast_samples) --fast_samples;
        const bool fast = high_refresh();
        const double previous = logical;
        const double behind = wall_seconds - previous;
        if (started && catch_up && elapsed > kStep * 0.75 && elapsed < kStep * 1.25 &&
            behind > kStep * 0.25 && behind < kStep * 1.75) {
            now = wall_seconds;
            logical += kStep;
            subframes = 1;
            return subframes;
        }
        // 高刷时半帧恰好落在 120/240 Hz 的刷新边界。缩小提前量，追帧分给后续刷新。
        const double tolerance = fast ? 0.125 : 0.5;
        const u32 steps = begin_frame(wall_seconds, 60.0, tolerance);
        if (steps > 1) {
            // 短暂停顿后最多分批补 12 步，只丢超出的整步，避免每次卡顿改变出画相位。
            if (fast) subframes = 1;
            const u32 due = u32(behind / kStep + tolerance);
            const u32 discard = due > 12 ? due - 12 : 0;
            logical = previous + (discard + subframes) * kStep;
        }
        return subframes;
    }

    u32 begin_frame(double wall_seconds, double fps = 60.0, double tolerance = 0.5) {
        now = wall_seconds;
        if (!started || !catch_up) {
            started = true;
            logical = now;
            subframes = 1;
            return subframes;
        }
        if (now - logical > kResyncGap || now < logical - kResyncGap) {
            logical = now;
            subframes = 1;
            return subframes;
        }
        // 四舍五入到最近的步数：60Hz rAF 抖动 ±数 ms 时稳定 1 步/帧，120Hz 交替 0/1，30Hz 固定 2；
        // 显示器 59.9Hz 之类的慢漂移会周期性补 1 步，保持 60 逻辑帧/秒（与原版 QPC 节拍一致）。
        const double behind = now - logical;
        const double step = fps == 60.0 ? kStep : 1.0 / fps;
        u32 steps = behind <= 0 ? 0 : u32(behind / step + tolerance);
        const u32 max_steps = fps >= 480.0 ? 32 : fps > 60.0 ? u32(fps / 15.0 + 0.5) : kMaxSteps;
        if (steps > max_steps) {
            steps = max_steps;
            logical = now;  // 追不上就丢弃余量（原版靠跳帧）
        } else {
            logical += steps * step;
        }
        subframes = steps;
        return subframes;
    }
};

}  // namespace th16
