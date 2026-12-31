#include "FrameState.hpp"
#include <eagler/netplay/NetplayProtocol.hpp>
#include "game/GameSession.hpp"
#include <algorithm>
#include <cstddef>
#include <cstring>
#include <iterator>
#include <type_traits>

namespace th16 {
namespace {

// 只有地址稳定、无所有权的值可交给原址日志。容器和生命周期见 Snapshot。
struct Capture {
    Netplay::RollbackJournal& log;
    template<class... T> bool operator()(T&... values) const {
        static_assert((std::is_trivially_copyable_v<T> && ...));
        return (log.Touch(&values, sizeof(values)) && ...);
    }
};

// 插值区占据 VM 的一半。脚本从未写过的区间恒为零，已结束的插值仍要保存。
struct VmFrame {
    static_assert(std::is_standard_layout_v<AnmVm> && std::is_trivially_copyable_v<AnmVm>);
    static constexpr auto first = offsetof(AnmVm, pos_interp);
    static constexpr auto last = offsetof(AnmVm, uv);
    static constexpr auto matrices = offsetof(AnmVm, texture_matrix);
    static constexpr auto after_matrices = offsetof(AnmVm, pending_interrupt);
    // 按 AnmInterp 通道的位序排列。大批消弹粒子通常只写过一个缩放通道。
    static constexpr u16 offsets[] = {
        first, offsetof(AnmVm, color_interp), offsetof(AnmVm, alpha_interp), offsetof(AnmVm, rotation_interp),
        offsetof(AnmVm, angle_interp), offsetof(AnmVm, scale_interp), offsetof(AnmVm, scale2_interp),
        offsetof(AnmVm, uv_scale_interp), offsetof(AnmVm, color2_interp), offsetof(AnmVm, alpha2_interp),
        offsetof(AnmVm, u_scroll_interp), offsetof(AnmVm, v_scroll_interp), last,
    };
    struct Curve {
        u8 data[sizeof(Interp<Vec3>)];
        Curve(const u8* source, size_t size) { std::memcpy(data, source, size); }
    };
    static_assert([] {
        for (size_t i = 1; i < std::size(offsets); ++i)
            if (size_t(offsets[i] - offsets[i - 1]) > sizeof(Curve)) return false;
        return true;
    }());
    AnmVm* target;
    u8 head[first];
    u8 uv[matrices - last];
    // 换图只写两张对角矩阵，世界绘制另有一张可旋转的副本。
    // 未绑定精灵时三者的初值不同，分别保存，不依赖回滚时的资源槽。
    struct Diagonal {
        float x, y, z, w;
        explicit Diagonal(const float* m) : x(m[0]), y(m[5]), z(m[10]), w(m[15]) {}
        void restore(float* m) const {
            std::memset(m, 0, 16 * sizeof(float));
            m[0] = x; m[5] = y; m[10] = z; m[15] = w;
        }
    } texture, sprite;
    float world[16];
    u8 tail[sizeof(AnmVm) - after_matrices];

    VmFrame(AnmVm& vm, std::vector<Curve>& curves)
        : target(&vm), texture(vm.texture_matrix), sprite(vm.sprite_matrix) {
        const auto* bytes = reinterpret_cast<const u8*>(&vm);
        std::memcpy(head, bytes, sizeof head);
        std::memcpy(uv, bytes + last, sizeof uv);
        std::memcpy(world, vm.texture_matrix_copy, sizeof world);
        std::memcpy(tail, bytes + after_matrices, sizeof tail);
        for (unsigned mask = vm.used_interps; mask; mask &= mask - 1) {
            const int i = __builtin_ctz(mask);
            curves.emplace_back(bytes + offsets[i], offsets[i + 1] - offsets[i]);
        }
    }

    void restore(std::vector<Curve>::const_iterator& curves) const {
        const unsigned dirty = target->used_interps;
        auto* bytes = reinterpret_cast<u8*>(target);
        std::memcpy(bytes, head, sizeof head);
        std::memcpy(bytes + last, uv, sizeof uv);
        texture.restore(target->texture_matrix);
        sprite.restore(target->sprite_matrix);
        std::memcpy(target->texture_matrix_copy, world, sizeof world);
        std::memcpy(bytes + after_matrices, tail, sizeof tail);
        // 预测期间新用的通道原本全零。其余通道按保存时的位序逐个恢复。
        for (unsigned mask = dirty | target->used_interps; mask; mask &= mask - 1) {
            const int i = __builtin_ctz(mask);
            const auto size = offsets[i + 1] - offsets[i];
            if (target->used_interps & (1u << i)) std::memcpy(bytes + offsets[i], (curves++)->data, size);
            else std::memset(bytes + offsets[i], 0, size);
        }
    }
};

// 活动弹按链表顺序连续保存，不为每颗弹单独插入日志节点。
// Ex 指令只在发射时写入。附加 VM 仅在启用时推进，换型和重用槽位前另存整弹。
struct BulletFrame {
    static_assert(std::is_standard_layout_v<Bullet> && std::is_trivially_copyable_v<Bullet>);
    static constexpr auto body = offsetof(Bullet, extra_vm_flags);
    static constexpr auto timers = offsetof(Bullet, ex1_timer);

    Bullet* target;
    u8 head[offsetof(Bullet, vm_main)];
    u8 motion[offsetof(Bullet, ex) - body];
    u8 tail[sizeof(Bullet) - timers];

    explicit BulletFrame(Bullet& bullet) : target(&bullet) {
        const auto* bytes = reinterpret_cast<const u8*>(target);
        std::memcpy(head, bytes, sizeof head);
        std::memcpy(motion, bytes + body, sizeof motion);
        std::memcpy(tail, bytes + timers, sizeof tail);
    }

    void restore() const {
        auto* bytes = reinterpret_cast<u8*>(target);
        std::memcpy(bytes, head, sizeof head);
        std::memcpy(bytes + body, motion, sizeof motion);
        std::memcpy(bytes + timers, tail, sizeof tail);
    }
};

// 主、副 VM 共用动画快照，另存道具的链表指针和运动、吸附等状态。
struct ItemFrame {
    static_assert(std::is_standard_layout_v<Item> && std::is_trivially_copyable_v<Item>);
    static constexpr auto body = offsetof(Item, pos);
    Item* target;
    Item* next;
    u8 motion[sizeof(Item) - body];

    explicit ItemFrame(Item& it) : target(&it), next(it.next) {
        std::memcpy(motion, reinterpret_cast<const u8*>(&it) + body, sizeof motion);
    }

    void restore() const {
        target->next = next;
        std::memcpy(reinterpret_cast<u8*>(target) + body, motion, sizeof motion);
    }
};

struct EnemyFrame {
    EnemyState state;
    std::vector<EclContext> threads;
    std::unique_ptr<DistortionGrid> grid;
};

struct Buffer {
    AnmVm* target;
    std::unique_ptr<void, void (*)(void*)> data;
};

bool save_bomb(Capture save, Bomb& b) {
    return save(b.pos, b.sweep_speed, b.angle, b.active, b.timer, b.primary_vm, b.secondary_vm,
                b.started_in_spell, b.release_level, b.release_bonus, b.shown_bonus, b.popup_timer,
                b.popup_level, b.popup_pos);
}

bool save_hud(Capture save, Gui& h) {
    return save(h.boss_name_vm, h.vm_110, h.boss_title_vm, h.clear_bonus_vm, h.clear_bonus, h.flags_1ac,
                h.timer_154, h.clear_timer, h.displayed_score, h.score_step, h.boss_timer_display,
                h.boss_timer_fraction, h.boss_timer_shown, h.hud_frame_vm, h.hud, h.panel_vm,
                h.gauge_level_shown, h.bomb_ready_shown, h.boss_timer_vm_ids, h.boss_timer_vms,
                h.boss_indicator_vm, h.notice_digit_vms, h.notice_comma_vms, h.notice_vm, h.notice_small_vm,
                h.spell_star_vms, h.difficulty_label_vm, h.difficulty_badge_vm, h.notice_label_vm,
                h.notice_label_active, h.spell_star_count, h.boss_bars);
}
}

struct FrameState::Snapshot {
    u32 frame = Netplay::INVALID_FRAME;
    GameMenu menu;
    MusicManager music;
    SoundEffects sound;
    Spellcard spell;
    EffectManager effects;
    ChainManager chains;
    std::vector<ChainEntry*> shakes, fades;
    std::vector<ChainCallback> shake_steps;
    std::vector<std::shared_ptr<ScreenFade>> screen_fades;
    std::vector<TextIntoTextureRequest> text;
    std::vector<Player> pilots;
    std::array<BombContext, GameGlobals::kMaxPlayers> bombs;
    std::array<std::vector<ReimuBomb::Orb>, GameGlobals::kMaxPlayers> orbs;
    std::vector<u16> free_stack;
    std::vector<std::shared_ptr<AnmVm>> overflow;
    std::vector<Buffer> buffers;
    std::vector<BulletFrame> bullets;
    std::vector<ItemFrame> item_frames;
    std::vector<VmFrame> vms;
    std::vector<VmFrame::Curve> curves;
    std::unique_ptr<DistortionGrid> stage_grid;
    // 保持宿主地址不变，ECL、激光精灵映射和链表回调均持有这些对象的指针。
    std::list<std::shared_ptr<Enemy>> enemies;
    std::vector<EnemyFrame> enemy_states;
    std::vector<std::shared_ptr<Laser>> lasers;
    std::vector<Laser> laser_states;

    static std::unique_ptr<DistortionGrid> copy_grid(const std::unique_ptr<DistortionGrid>& source) {
        if (!source) return {};
        std::unique_ptr<DistortionGrid> copy(new DistortionGrid(*source));
        copy->animations_ = nullptr;
        return copy;
    }

    static void bind_grid(AnmManager& a, const std::unique_ptr<DistortionGrid>& grid) {
        if (!grid) return;
        grid->animations_ = &a;
        if (auto* master = a.find(grid->master_id_)) master->owner = grid.get();
    }

    bool store(GameSession& s, Capture save) {
        auto& g = s.game;
        auto& a = s.animations;
        menu = s.menu;
        music = s.music;
        sound = s.sound;
        spell = s.spellcard;
        effects = s.effects;
        text = s.text_into_texture;
        chains = s.chains;
        shakes = s.shake_chains_;
        fades = s.fade_chains_;
        screen_fades = s.screen_fades;
        shake_steps.clear();
        for (auto* shake : shakes) shake_steps.push_back(shake->callback);
        for (auto& fade : screen_fades) if (!save(*fade)) return false;
        for (const auto& entry : chains.update_) if (!save(entry->flags)) return false;
        for (const auto& entry : chains.draw_) if (!save(entry->flags)) return false;
        if (!save(s.supervisor, s.globals, s.scores, s.game_input, s.coop_input, s.ascii, s.compositor,
                  s.screen_shake, s.stage_camera, s.frame_timer, s.global_fps_, s.play_clock_origin,
                  g.flags, g.timer, g.transition_frame, g.transition_length, g.end_counter, g.world,
                  g.score_popups, g.chains_suspended, g.loading_vm) || !save_hud(save, g.gui)) return false;

        pilots.resize(s.globals.player_count);
        for (int i = 0; i < s.globals.player_count; ++i) {
            pilots[i] = g.pilot(i);
            if (i && !save(s.pilot_input(i))) return false;
            auto& b = g.pilot_bombs(i);
            bombs[i] = b.context();
            if (!save_bomb(save, *b.main()) || !save_bomb(save, *b.release())) return false;
            if (auto* reimu = b.main()->as_reimu()) orbs[i] = reimu->orbs;
        }

        auto& stage = *g.stage;
        stage_grid = copy_grid(stage.distortion);
        if (!save(stage.camera, stage.timer, stage.ins_index, stage.rocking_mode, stage.rocking_timer,
                  stage.facing_interp, stage.pos_interp, stage.up_interp, stage.fog_interp, stage.layer_vms,
                  stage.layer_ids, stage.cull_distance_sq, stage.distortion_radius_min, stage.distortion_radius,
                  stage.distortion_unused, stage.distortion_timer, stage.distortion_angle_a, stage.distortion_angle_b,
                  stage.distortion_kind, stage.flags, stage.end_timer, stage.tint, stage.frame, stage.bg_color)) return false;
        if (!stage.face_vms.empty() && !save.log.Touch(stage.face_vms.data(), stage.face_vms.size() * sizeof(AnmVm))) return false;
        for (auto& obj : stage.std.objects) if (!save(obj.flags)) return false;
        for (auto& instance : stage.std.instances) if (!save(instance.flags)) return false;

        auto& e = g.enemies;
        if (!save(e.next_id, e.last_id, e.enemy_count, e.timer, e.enemy_control, e.global_ints, e.global_floats,
                  e.counters, e.boss_ids, e.hud_hidden, e.damage_dealt, e.damage_dealt_bomb, e.bomb_active,
                  e.release_active)) return false;
        enemies = e.enemies;
        enemy_states.resize(enemies.size());
        size_t n = 0;
        for (const auto& owner : enemies) {
            auto& data = enemy_states[n++];
            data.state = *owner;
            data.threads.clear();
            for (const auto& thread : owner->async_threads) data.threads.push_back(*thread);
            data.grid = copy_grid(owner->distortion);
        }

        auto& l = *g.lasers;
        if (!save(l.next_handle, l.last_cancel_center, l.last_cancel_size, l.game_speed)) return false;
        lasers = l.lasers;
        laser_states.resize(lasers.size());
        for (size_t i = 0; i < lasers.size(); ++i) laser_states[i] = *lasers[i];

        // 冻结当前活动槽。帧内从空闲链取出的槽在各管理器第一次改写前登记。
        auto& b = *g.bullets;
        auto& items = *g.items;
        if (!save(b.free_head, b.active_head, b.layer_heads, b.layer_tails, b.active_count, b.safe_radius_sq,
                  b.bounce_width, b.bounce_height, b.cancel_item_counter, b.total_canceled, b.spellcard_active,
                  items.occupied, items.season_slots, items.normal_free, items.point_free, items.attract_scale,
                  items.active_count, items.spawn_count,
                  items.point_active, items.serial, items.bomb_attract, items.release_attract, items.dialogue,
                  items.focus_held, items.release_bonus)) return false;
        bullets.clear();
        vms.clear();
        curves.clear();
        // 大量消弹期间可同时存在上万个 VM。趁容器为空时预留空间，避免搬运半份快照。
        const size_t animated = a.pool_.size() - a.free_stack_.size() + a.overflow_.size();
        // active_count 不含延迟出现的消弹道具，按实际占用槽数预留。
        size_t occupied = 0, indicators = 0;
        for (size_t word = 0; word < items.occupied.size(); ++word) {
            const auto bits = items.occupied[word];
            occupied += __builtin_popcount(bits);
            if (word * 32 < ItemManager::kNormalSlots) indicators += __builtin_popcount(bits);
        }
        const size_t count = animated + b.active_count + occupied + indicators;
        if (vms.capacity() < count) vms.reserve(count + count / 4);
        if (curves.capacity() < animated) curves.reserve(animated + animated / 4);
        for (auto* bullet = b.active_head; bullet; bullet = bullet->active_next) {
            bullets.emplace_back(*bullet);
            vms.emplace_back(bullet->vm_main, curves);
            if (bullet->extra_vm_flags & 1u) vms.emplace_back(bullet->vm_extra, curves);
        }
        item_frames.clear();
        if (item_frames.capacity() < occupied) item_frames.reserve(occupied + occupied / 4);
        for (int i = items.next_active(0); i < ItemManager::kSlots; i = items.next_active(i + 1)) {
            auto& item = items.items[i];
            item_frames.emplace_back(item);
            vms.emplace_back(item.vm, curves);
            if (i < ItemManager::kNormalSlots) vms.emplace_back(items.indicators[i], curves);
        }

        free_stack = a.free_stack_;
        overflow = a.overflow_;
        if (!save(a.game_rng, a.visual_rng, a.entity_offset_delta, a.paused, a.spawn_count, a.world_count,
                  a.world_head_, a.world_tail_, a.ui_head_, a.ui_tail_, a.layer_heads_, a.id_counter_, a.pool_in_use_)) return false;
        buffers.clear();
        auto save_vm = [&](AnmVm& vm) {
            if (vm.vertex_buffer && vm.vertex_buffer_free) {
                if (!vm.clone_buffer) return false;
                buffers.push_back({&vm, {vm.clone_buffer(vm), vm.vertex_buffer_free}});
            }
            vms.emplace_back(vm, curves);
            return true;
        };
        return a.visit_active(save_vm);
    }

    void restore(GameSession& s) {
        auto& g = s.game;
        auto& a = s.animations;
        a.free_stack_ = free_stack;
        a.overflow_ = overflow;
        auto curve = curves.cbegin();
        for (const auto& vm : vms) vm.restore(curve);
        for (auto& buffer : buffers) buffer.target->vertex_buffer = buffer.data.release();
        s.menu = menu;
        s.music = music;
        s.sound = sound;
        s.spellcard = spell;
        s.effects = effects;
        s.text_into_texture = text;
        s.chains = chains;
        s.shake_chains_ = shakes;
        s.fade_chains_ = fades;
        s.screen_fades = screen_fades;
        for (size_t i = 0; i < shakes.size(); ++i) shakes[i]->callback = shake_steps[i];
        for (int i = 0; i < s.globals.player_count; ++i) {
            g.pilot(i) = pilots[i];
            auto& b = g.pilot_bombs(i);
            b.context() = bombs[i];
            if (b.main()->as_reimu()) static_cast<ReimuBomb*>(b.main())->orbs = orbs[i];
        }
        g.gui.dialogue.reset();
        g.stage->distortion = std::move(stage_grid);
        bind_grid(a, g.stage->distortion);
        g.enemies.enemies = enemies;
        size_t n = 0;
        for (auto& owner : enemies) {
            auto& data = enemy_states[n++];
            static_cast<EnemyState&>(*owner) = data.state;
            owner->async_threads.clear();
            for (const auto& thread : data.threads) owner->async_threads.push_back(std::make_unique<EclContext>(thread));
            owner->distortion = std::move(data.grid);
            bind_grid(a, owner->distortion);
        }
        g.lasers->lasers = lasers;
        for (size_t i = 0; i < lasers.size(); ++i) *lasers[i] = laser_states[i];
        for (const auto& bullet : bullets) bullet.restore();
        for (const auto& item : item_frames) item.restore();
    }

    void release() {
        frame = Netplay::INVALID_FRAME;
        chains = {};
        screen_fades.clear();
        buffers.clear();
        enemies.clear();
        lasers.clear();
        overflow.clear();
    }
};

FrameState::FrameState() {
    journal.Reset({limit, 48 * 1024 * 1024, 20000, true});
}
FrameState::~FrameState() = default;

bool FrameState::can_predict(const GameSession& s) {
    const auto& g = s.game;
    return s.game_live && s.supervisor.current == SceneId::Game && s.supervisor.requested == SceneId::Game &&
           s.globals.scene_request < 0 && !s.ending_live && !s.quit_requested && !g.chains_suspended &&
           !(g.flags & (GameManager::kLoading | GameManager::kFirstUpdate | GameManager::kMenuOpen |
                        GameManager::kStageClear | GameManager::kStageTransition)) &&
           g.timer.current > 30 && g.stage && !g.previous_stage && g.bullets && g.items && g.lasers && g.player_live &&
           !g.gui.dialogue && s.menu.mode == GameMenu::Closed;
}

bool FrameState::begin(GameSession& s, unsigned frame) {
    auto& slot = slots[frame % limit];
    if (slot && slot->frame != Netplay::INVALID_FRAME) return false;
    // 预测往往只持续一两帧。优先复用已确认或撤销的快照，避免十二个槽位逐个扩容。
    for (auto& spare : slots) {
        if (spare && spare->frame == Netplay::INVALID_FRAME &&
            (!slot || spare->vms.capacity() > slot->vms.capacity())) slot.swap(spare);
    }
    if (!slot) slot = std::make_unique<Snapshot>();
    if (!journal.BeginFrame(frame) || !journal.BeginReadOnlyCapture() ||
        !slot->store(s, Capture{journal}) || !journal.EndReadOnlyCapture()) return false;
    slot->frame = frame;
    // 逻辑队列正常推进，真实声道只在输入确认后消费一次。
    s.sound.output = nullptr;
    s.music.output = nullptr;
    s.animations.journal = s.game.bullets->journal = s.game.items->journal = &journal;
    return true;
}

bool FrameState::end(GameSession& s) {
    auto& slot = slots[journal.OpenFrame() % limit];
    s.sound.output = slot->sound.output;
    s.music.output = slot->music.output;
    s.animations.journal = s.game.bullets->journal = s.game.items->journal = nullptr;
    return journal.EndFrame();
}

void FrameState::confirm(unsigned frame) {
    journal.DiscardBefore(frame + 1);
    auto& slot = slots[frame % limit];
    if (slot && slot->frame == frame) {
        slot->music.step();
        slot->sound.process();
        slot->music.tick_fade();
        slot->release();
    }
}

bool FrameState::restore(GameSession& s, unsigned frame) {
    auto& slot = slots[frame % limit];
    if (!slot || slot->frame != frame) return false;
    // 先拆除预测帧的网格和缓冲，再还原 VM 链与各自的拥有者。
    s.game.stage->distortion.reset();
    for (auto& e : s.game.enemies.enemies) e->distortion.reset();
    s.animations.clear_vertex_buffers();
    if (!journal.UndoTo(frame)) return false;
    slot->restore(s);
    for (auto& item : slots)
        if (item && item->frame != Netplay::INVALID_FRAME && item->frame >= frame) item->release();
    return true;
}
}
