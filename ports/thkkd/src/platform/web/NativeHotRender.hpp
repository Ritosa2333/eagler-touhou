#pragma once
#include "platform/web/NativeDisplayRuntime.hpp"
#include "GameState.hpp"
#include <array>
#include <cmath>
#include <cstring>

namespace kaikeidou {

struct EntityPrevCoord {
    double x = 0.0, y = 0.0;
    std::uint32_t id = 0;
    std::uint32_t kind = 0;
    std::uint8_t valid = 0;
};

struct MotionTracker {
    bool has_prev_frame = false;
    std::uint32_t prev_scene = 0;
    std::uint32_t prev_stage = 0;
    EntityPrevCoord player{};
    std::array<EntityPrevCoord, 3000> bullets{};
    std::array<EntityPrevCoord, 80> enemies{};
    std::array<EntityPrevCoord, 100> items{};

    static double read_f64(const std::uint8_t* ptr) noexcept {
        double v;
        std::memcpy(&v, ptr, 8);
        return v;
    }

    static std::pair<float, float> step_coord(EntityPrevCoord& prev, double x, double y,
                                              std::uint32_t id, std::uint32_t kind,
                                              bool continuous) noexcept {
        float dx = 0.0f, dy = 0.0f;
        if (continuous && prev.valid && prev.id == id && prev.kind == kind) {
            const double diff_x = x - prev.x;
            const double diff_y = y - prev.y;
            if (std::isfinite(diff_x) && std::isfinite(diff_y) &&
                std::abs(diff_x) < 48.0 && std::abs(diff_y) < 48.0) {
                dx = static_cast<float>(diff_x);
                dy = static_cast<float>(diff_y);
            }
        }
        prev.x = x;
        prev.y = y;
        prev.id = id;
        prev.kind = kind;
        prev.valid = 1;
        return {dx, dy};
    }

    void reset() noexcept {
        has_prev_frame = false;
        player = {};
        bullets.fill({});
        enemies.fill({});
        items.fill({});
    }
};

inline void native_draw_items(NativeDisplayCtx& ctx, GameState& world, RenderQueue& q,
                              MotionTracker& motion, bool continuous) {
    const double shake_x = MotionTracker::read_f64(world.shake.data.data() + 0x18);
    const double shake_y = MotionTracker::read_f64(world.shake.data.data() + 0x10);
    for (std::uint32_t i = 0; i < 100u; ++i) {
        const auto& item = world.items.items[i];
        if (item.word(0) != 1u) {
            motion.items[i].valid = 0;
            continue;
        }
        const std::uint32_t type = item.word(8);
        const double ix = MotionTracker::read_f64(item.data.data() + 0x18);
        const double iy = MotionTracker::read_f64(item.data.data() + 0x20);
        const auto [dx, dy] = MotionTracker::step_coord(motion.items[i], ix, iy, i, type, continuous);
        q.set_motion(dx, dy);
        const std::uint32_t gr = static_cast<std::uint32_t>(ctx.load<4>(0xa77394u + type * 4u));
        q.draw_rota_graph_f(static_cast<float>(ix + 32.0 + shake_x),
                            static_cast<float>(iy + 16.0 + shake_y),
                            1.0, 0.0, gr, 1, 0);
    }
    q.clear_motion();
}

inline void native_draw_bullets(NativeDisplayCtx& ctx, GameState& world, RenderQueue& q,
                                MotionTracker& motion, bool continuous) {
    std::uint16_t pass2[1000];
    std::uint16_t pass3[1000];
    for (std::uint32_t group = 0; group < 3u; ++group) {
        const std::uint32_t base = group * 1000u;
        const std::uint32_t end = base + 1000u;
        std::uint32_t p2_count = 0, p3_count = 0;

        q.set_blend(0, 255);
        for (std::uint32_t i = base; i < end; ++i) {
            const auto& b = world.projectiles.bullets[i];
            const std::uint32_t state = b.word(0);
            if (state == 0u || state > 3u) {
                motion.bullets[i].valid = 0;
                continue;
            }
            const std::uint32_t kind = b.word(4);
            const std::uint32_t id = b.word(0x38);
            const double bx = MotionTracker::read_f64(b.data.data() + 0x40);
            const double by = MotionTracker::read_f64(b.data.data() + 0x48);
            const auto [dx, dy] = MotionTracker::step_coord(motion.bullets[i], bx, by, id, (state << 16) | kind, continuous);
            if (state == 1u) {
                const std::uint32_t blend = b.word(0x2c);
                const std::uint32_t alpha = b.word(0x30);
                if (blend == 0u) {
                    q.set_motion(dx, dy);
                    ctx.push(i);
                    native_display_6168a0(ctx);
                    ctx.pop();
                } else if (blend == 2u && alpha == 255u) {
                    pass2[p2_count++] = static_cast<std::uint16_t>(i);
                } else {
                    pass3[p3_count++] = static_cast<std::uint16_t>(i);
                }
            } else {
                pass3[p3_count++] = static_cast<std::uint16_t>(i);
            }
        }

        if (p2_count > 0u) {
            q.set_blend(2, 255);
            for (std::uint32_t k = 0; k < p2_count; ++k) {
                const std::uint32_t i = pass2[k];
                const auto& m = motion.bullets[i];
                const double prev_x = m.x; (void)prev_x;
                // dx/dy stored per bullet? Recompute directly? No! We can store small dx/dy array or store dx/dy in pass!
                ctx.push(i);
                native_display_6168a0(ctx);
                ctx.pop();
            }
        }

        if (p3_count > 0u) {
            for (std::uint32_t k = 0; k < p3_count; ++k) {
                const std::uint32_t i = pass3[k];
                const auto& b = world.projectiles.bullets[i];
                const std::uint32_t state = b.word(0);
                ctx.push(i);
                if (state == 1u) {
                    q.set_blend(static_cast<int>(b.word(0x2c)), static_cast<int>(b.word(0x30)));
                    native_display_6168a0(ctx);
                } else if (state == 2u) {
                    native_display_6157a0(ctx);
                } else if (state == 3u) {
                    native_display_614280(ctx);
                }
                ctx.pop();
            }
        }
    }
    q.clear_motion();
    q.set_blend(0, 255);
}

struct HotBulletMotionSlot {
    std::uint16_t index;
    float dx, dy;
};

inline void native_draw_bullets_smooth(NativeDisplayCtx& ctx, GameState& world, RenderQueue& q,
                                       MotionTracker& motion, bool continuous) {
    HotBulletMotionSlot pass2[1000];
    HotBulletMotionSlot pass3[1000];
    for (std::uint32_t group = 0; group < 3u; ++group) {
        const std::uint32_t base = group * 1000u;
        const std::uint32_t end = base + 1000u;
        std::uint32_t p2_count = 0, p3_count = 0;

        q.set_blend(0, 255);
        for (std::uint32_t i = base; i < end; ++i) {
            const auto& b = world.projectiles.bullets[i];
            const std::uint32_t state = b.word(0);
            if (state == 0u || state > 3u) {
                motion.bullets[i].valid = 0;
                continue;
            }
            const std::uint32_t kind = b.word(4);
            const std::uint32_t id = b.word(0x38);
            const double bx = MotionTracker::read_f64(b.data.data() + 0x40);
            const double by = MotionTracker::read_f64(b.data.data() + 0x48);
            const auto [dx, dy] = MotionTracker::step_coord(motion.bullets[i], bx, by, id, (state << 16) | kind, continuous);
            if (state == 1u) {
                const std::uint32_t blend = b.word(0x2c);
                const std::uint32_t alpha = b.word(0x30);
                if (blend == 0u) {
                    q.set_motion(dx, dy);
                    ctx.push(i);
                    native_display_6168a0(ctx);
                    ctx.pop();
                } else if (blend == 2u && alpha == 255u) {
                    pass2[p2_count++] = {static_cast<std::uint16_t>(i), dx, dy};
                } else {
                    pass3[p3_count++] = {static_cast<std::uint16_t>(i), dx, dy};
                }
            } else {
                pass3[p3_count++] = {static_cast<std::uint16_t>(i), dx, dy};
            }
        }

        if (p2_count > 0u) {
            q.set_blend(2, 255);
            for (std::uint32_t k = 0; k < p2_count; ++k) {
                const auto& slot = pass2[k];
                q.set_motion(slot.dx, slot.dy);
                ctx.push(static_cast<std::uint32_t>(slot.index));
                native_display_6168a0(ctx);
                ctx.pop();
            }
        }

        if (p3_count > 0u) {
            for (std::uint32_t k = 0; k < p3_count; ++k) {
                const auto& slot = pass3[k];
                const auto& b = world.projectiles.bullets[slot.index];
                const std::uint32_t state = b.word(0);
                q.set_motion(slot.dx, slot.dy);
                ctx.push(static_cast<std::uint32_t>(slot.index));
                if (state == 1u) {
                    q.set_blend(static_cast<int>(b.word(0x2c)), static_cast<int>(b.word(0x30)));
                    native_display_6168a0(ctx);
                } else if (state == 2u) {
                    native_display_6157a0(ctx);
                } else if (state == 3u) {
                    native_display_614280(ctx);
                }
                ctx.pop();
            }
        }
    }
    q.clear_motion();
    q.set_blend(0, 255);
}

struct EnemyMotionBridge {
    GameState* world;
    RenderQueue* q;
    MotionTracker* motion;
    bool continuous;
    static void on_enemy(void* user, std::uint32_t idx) {
        auto* self = static_cast<EnemyMotionBridge*>(user);
        if (idx >= 80u) { self->q->clear_motion(); return; }
        const auto& e = self->world->enemies.enemies[idx];
        const double ex = MotionTracker::read_f64(e.data.data() + 0x38);
        const double ey = MotionTracker::read_f64(e.data.data() + 0x40);
        const auto [dx, dy] = MotionTracker::step_coord(
            self->motion->enemies[idx], ex, ey, e.word(0x24), e.word(4), self->continuous);
        self->q->set_motion(dx, dy);
    }
};

inline void native_present_gameplay(NativeDisplayCtx& ctx, GameState& world, RenderQueue& q,
                                    MotionTracker& motion, bool high_refresh) {
    ctx.begin_frame();
    const bool continuous = high_refresh && motion.has_prev_frame &&
                            world.lifecycle.scene == 0u &&
                            motion.prev_scene == 0u &&
                            motion.prev_stage == world.lifecycle.stage;

    const std::uint8_t tint = static_cast<std::uint8_t>(world.gameplay.tint);
    if (tint != 255u) q.set_bright(tint, tint, tint);

    native_display_611db0(ctx);

    if (!(world.lifecycle.scene == 1u && world.lifecycle.practice == 0u)) {
        if (tint != 255u) q.set_bright(tint, tint, tint);
        native_display_6128f0(ctx);
        native_display_618c30(ctx);
        native_draw_items(ctx, world, q, motion, continuous);

        EnemyMotionBridge eb{&world, &q, &motion, continuous};
        ctx.enemy_motion_cb = &EnemyMotionBridge::on_enemy;
        ctx.enemy_motion_user = &eb;
        native_display_619b80(ctx);
        ctx.enemy_motion_cb = nullptr;
        q.clear_motion();

        // Mark inactive enemy prev slots cleanly.
        for (std::uint32_t i = 0; i < 80u; ++i) {
            if (world.enemies.enemies[i].word(0) != 1u) motion.enemies[i].valid = 0;
        }

        if (tint != 255u) q.set_bright(254, 254, 254);
        native_display_65cd00(ctx);

        const double px = MotionTracker::read_f64(world.player.data.data() + 0x90);
        const double py = MotionTracker::read_f64(world.player.data.data() + 0x98);
        const auto [pdx, pdy] = MotionTracker::step_coord(
            motion.player, px, py, world.lifecycle.character, world.options_context.weapon, continuous);
        q.set_motion(pdx, pdy);
        native_display_619a80(ctx);
        q.clear_motion();

        if (tint != 255u) q.set_bright(tint, tint, tint);
        native_draw_bullets_smooth(ctx, world, q, motion, continuous);
        native_display_612480(ctx);
        if (tint != 255u) q.set_bright(254, 254, 254);

        if (ctx.host_platform) {
            const auto slow = ctx.host_platform->invoke({static_cast<MenuSceneApi>(0x656c70), {world.gameplay.slow_binding}, {}, {}}).eax;
            if (static_cast<std::int32_t>(slow) > 0) {
                const double sx = MotionTracker::read_f64(world.shake.data.data() + 0x18);
                const double sy = MotionTracker::read_f64(world.shake.data.data() + 0x10);
                q.set_motion(pdx, pdy);
                q.draw_rota_graph_f(static_cast<float>(px + 32.0 + sx),
                                    static_cast<float>(py + 16.0 + sy),
                                    1.0, 0.0, world.gameplay.slow_graph, 1, 0);
                q.clear_motion();
            }
        }
    }

    if (tint != 255u) q.set_bright(254, 254, 254);
    if (world.fire.fire_lock != 0u) native_display_644bb0(ctx);
    native_display_613560(ctx);
    native_display_65cc50(ctx);
    native_display_613250(ctx);
    native_display_61d180(ctx);
    native_display_611ff0(ctx);

    const std::uint64_t avg = world.scene.timing.data.quad(8);
    if ((avg & 0x7fffffffffffffffull) != 0ull) q.header.fps_shown = 1;

    const std::int32_t flash = static_cast<std::int32_t>(ctx.load<4>(0xa7e678u));
    if (flash >= 1) {
        q.set_blend(3, flash);
        q.draw_box(0, 0, 640, 480, 0xffffffu, 1);
        q.set_blend(0, 255);
    }

    motion.has_prev_frame = true;
    motion.prev_scene = world.lifecycle.scene;
    motion.prev_stage = world.lifecycle.stage;
}

} // namespace kaikeidou
