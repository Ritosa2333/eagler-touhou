#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <vector>

namespace kaikeidou {

struct DirectInputBuffer {
    std::array<std::uint8_t, 256> keys{};
    std::uint32_t pad_state = 0;
    std::uint8_t touch_enabled = 0;
    std::uint8_t touch_mode = 0;      // 0=direct, 1=touch-unlimited, 2=joystick-free
    std::uint8_t pointer_active = 0;
    std::uint8_t reanchor_touch = 0;
    std::uint8_t motion_blocked = 0;
    std::uint8_t unlimited_used = 0;
    std::uint8_t extended_recorded = 0;
    std::uint8_t replay_has_motion = 0;
    double target_x = 0.0, target_y = 0.0;
    double joystick_x = 0.0, joystick_y = 0.0;
    double player_x = 0.0, player_y = 0.0;
    std::uint32_t motion_cursor = 0;
    std::uint8_t prev_player_valid = 0;
    double prev_player_x = 0.0, prev_player_y = 0.0;
    double fast_speed = 0.0, slow_speed = 0.0;
};
static_assert(offsetof(DirectInputBuffer, pad_state) == 256, "pad_state offset");
static_assert(offsetof(DirectInputBuffer, target_x) == 272, "target_x offset");
static_assert(offsetof(DirectInputBuffer, player_x) == 304, "player_x offset");
static_assert(offsetof(DirectInputBuffer, fast_speed) == 344, "fast_speed offset");

struct ReplayMotionEntry {
    std::uint32_t cursor;
    double x, y;
};

struct DirectMotionState {
    DirectInputBuffer buf{};
    std::vector<ReplayMotionEntry> replay_entries;
    std::vector<ReplayMotionEntry> recorded_entries;

    void reset_recording() noexcept {
        buf.motion_cursor = 0;
        buf.reanchor_touch = 0;
        buf.motion_blocked = 0;
        buf.unlimited_used = 0;
        buf.extended_recorded = 0;
        buf.prev_player_valid = 0;
        recorded_entries.clear();
    }

    void set_replay_motion(const std::uint32_t* cursors, const double* xs, const double* ys, std::uint32_t count) {
        replay_entries.resize(count);
        for (std::uint32_t i = 0; i < count; ++i) {
            replay_entries[i] = {cursors[i], xs[i], ys[i]};
        }
        buf.replay_has_motion = count > 0 ? 1 : 0;
    }

    bool compute_motion(double x, double y, double old_x, double old_y, double speed,
                        std::uint32_t state, std::uint32_t cursor, bool replay,
                        double& out_x, double& out_y) {
        const bool has_prev = buf.prev_player_valid != 0;
        const double prev_px = buf.prev_player_x;
        const double prev_py = buf.prev_player_y;
        buf.prev_player_x = x;
        buf.prev_player_y = y;
        buf.prev_player_valid = 1;
        buf.player_x = x;
        buf.player_y = y;

        if (replay) {
            if (!buf.replay_has_motion || replay_entries.empty()) return false;
            auto it = std::lower_bound(replay_entries.begin(), replay_entries.end(), cursor,
                [](const ReplayMotionEntry& e, std::uint32_t c) { return e.cursor < c; });
            if (it != replay_entries.end() && it->cursor == cursor) {
                out_x = it->x;
                out_y = it->y;
                return true;
            }
            return false;
        }
        if (buf.motion_cursor != 0 && (cursor + 1u) < buf.motion_cursor) {
            reset_recording();
        }
        buf.motion_cursor = cursor + 1u;
        if (!buf.touch_enabled) return false;

        if (state != 0) {
            buf.motion_blocked = 1;
            if (buf.pointer_active) {
                buf.target_x = x;
                buf.target_y = y;
            }
            return false;
        }
        if (buf.motion_blocked) {
            buf.motion_blocked = 0;
            if (buf.pointer_active && (!has_prev || old_x != prev_px || old_y != prev_py)) {
                buf.reanchor_touch = 1;
            }
        }
        if (y > 432.0 || old_y > 432.0) {
            if (buf.pointer_active) {
                buf.target_x = x;
                buf.target_y = y;
                buf.reanchor_touch = 1;
            }
            return false;
        }
        if (buf.reanchor_touch) {
            buf.target_x = x;
            buf.target_y = y;
            return false;
        }

        double dx = 0.0, dy = 0.0;
        bool active = false;
        if (buf.pointer_active) {
            dx = buf.target_x - old_x;
            dy = buf.target_y - old_y;
            active = true;
        } else if (buf.touch_mode == 2) {
            const double jx = buf.joystick_x, jy = buf.joystick_y;
            const double h = std::hypot(jx, jy);
            const double mag = std::min(1.0, h);
            if (mag > 0.12 && h > 0.0) {
                dx = (jx / h) * speed * mag;
                dy = (jy / h) * speed * mag;
                active = true;
            }
        }
        if (!active) return false;
        dx += x - old_x;
        dy += y - old_y;
        const bool unlimited = (buf.touch_mode == 1);
        const double dist = std::hypot(dx, dy);
        if (!unlimited && dist > speed && dist > 0.0) {
            dx *= speed / dist;
            dy *= speed / dist;
        }
        const double rx = std::min(376.0, std::max(8.0, old_x + dx));
        const double ry = std::min(432.0, std::max(16.0, old_y + dy));
        if (unlimited && (rx != old_x || ry != old_y)) buf.unlimited_used = 1;
        if (rx == x && ry == y) return false;
        out_x = rx;
        out_y = ry;
        return true;
    }

    void record_motion(double x, double y, std::uint32_t cursor, bool replay) {
        if (replay) return;
        buf.extended_recorded = 1;
        if (!recorded_entries.empty() && recorded_entries.back().cursor == cursor) {
            recorded_entries.back() = {cursor, x, y};
        } else {
            recorded_entries.push_back({cursor, x, y});
        }
    }
};

} // namespace kaikeidou
