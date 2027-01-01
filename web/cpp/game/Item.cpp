// th16 ItemManager——道具池、生成、每帧运动 / 吸引 / 拾取结算（锚点见 Item.hpp 头注释）。
#include "Item.hpp"
#include <eagler/gameplay/CooperativeRules.hpp>
#include <eagler/netplay/RollbackJournal.hpp>

#include "AnmManager.hpp"
#include "AnmRenderer.hpp"
#include "Bomb.hpp"
#include "GameGlobals.hpp"
#include "Gui.hpp"
#include "Motion.hpp"
#include "Player.hpp"
#include "ScorePopup.hpp"
#include "Rng.hpp"

#include <cmath>
#include <cstring>

namespace th16 {

namespace {

constexpr float kHalfPi = 1.5707964f;  // 0x494534

// DAT_004917f8：道具种类 → bullet.anm {主脚本, 副脚本}（0 / 0xf 无脚本）
constexpr i32 kItemScripts[17][2] = {
    {-1, -1}, {112, 134}, {113, 135}, {114, 136}, {115, 137}, {116, 138}, {117, 139}, {118, 140}, {119, 141},
    {120, -1}, {121, -1}, {122, -1}, {123, -1}, {124, -1}, {125, -1}, {-1, -1}, {129, -1},
};
// DAT_004917bc[9..0xe]：季节得点值
constexpr float kSeasonValues[6] = {5.0f, 10.0f, 20.0f, 30.0f, 40.0f, 50.0f};
constexpr int kAppearEffectScript = 0x65;   // effect.anm 出现特效
constexpr int kSeasonItemScriptBase = 0x81; // 0x430c90：季节量表道具脚本 = 0x81 + 子季节

inline bool is_season_value(i32 type) { return type >= kItemSeasonValue0 && type <= kItemSeasonValue5; }
inline i32 point_line(i32 shot) { return shot == 3 ? 148 : 128; }
inline bool in_rect(const Vec3& p, const Vec3& lo, const Vec3& hi) {
    return lo.x <= p.x && lo.y <= p.y && p.x <= hi.x && p.y <= hi.y;
}

}  // namespace

// ---------------------------------------------------------------------------------------------
// 0x42f440 / 0x42f0b0 / 0x42f260 / 0x4184a0

void ItemManager::create(AnmManager& anm_manager, AnmFile* bullet_anm, AnmFile* effect, GameGlobals& g, Player* pl,
                         Rng& game_rng) {
    animations = &anm_manager;
    anm = bullet_anm;
    effect_anm = effect;
    globals = &g;
    player = pl;
    rng = &game_rng;
    items.resize(kSlots);
    indicators.resize(kNormalSlots);
    reset();
}

void ItemManager::reset() {
    // 0x4184a0：memset 全池（VM 亦清零），两条空闲链按下标顺序头插 → 下标最大的槽最先分配
    spawn_count = 0;
    serial = 0;
    attract_seats = 0;
    point_active = 0;
    active_count = 0;
    occupied.fill(0);
    season_slots.fill(0);
    normal_free = nullptr;
    point_free = nullptr;
    for (int i = 0; i < kSlots; ++i) {
        Item& it = items[size_t(i)];
        it = Item{};
        // 原版 memset 整池为 0（VM 的精灵号、缩放等亦为 0，与模板复制前的快照一致）
        it.vm.clear();
        it.index = i;
        it.vm.owner = &it;
        if (i < kNormalSlots) {
            indicators[i].clear();
            indicators[i].owner = &it;
        }
        push_front(i < kNormalSlots ? normal_free : point_free, it);
    }
    attract_scale = 1.0f;
    sfx_queue.clear();
}

void ItemManager::push_front(Item*& head, Item& it) {
    it.next = head;
    head = &it;
}

Item* ItemManager::pop_front(Item*& head) {
    Item* it = head;
    if (!it) return nullptr;
    // 预测帧只改写取出的槽，空闲链的后继没有变化。
    if (journal) {
        journal->Touch(it, sizeof(*it));
        if (it->index < kNormalSlots) journal->Touch(&indicators[it->index], sizeof(AnmVm));
    }
    head = it->next;
    it->next = nullptr;
    it->recipient = it->life_donor = -1;
    occupied[it->index / 32] |= 1u << (it->index % 32);
    return it;
}

void ItemManager::release(Item& it) {
    // 0x430d90：state = 0 并回到所属空闲链头
    it.state = 0;
    occupied[it.index / 32] &= ~(1u << (it.index % 32));
    if (it.type == kItemSeason) season_slots[it.index / 32] &= ~(1u << (it.index % 32));
    push_front(it.index < kNormalSlots ? normal_free : point_free, it);
}

// ---------------------------------------------------------------------------------------------
// 0x430960

Item* ItemManager::spawn(i32 type, const Vec3& pos, float angle, float speed, i32 flag, int season_owner) {
    spawn_count = spawn_count + 1;
    if (!is_season_value(type) && type != kItemSeason) {
        Item* it = pop_front(normal_free);
        if (it == nullptr) return nullptr;
        it->state = 1;
        it->pos = pos;
        if (it->pos.x <= -192.0f) it->pos.x = -192.0f;
        else if (it->pos.x >= 192.0f) it->pos.x = 192.0f;
        if (type == kItemBombFragmentAlt) globals->bomb_fragment_items = globals->bomb_fragment_items + 1;
        const i32 kind = type == kItemBombFragmentAlt ? i32(kItemBombFragment) : type;
        const Vec3 v = polar(angle, speed);
        it->velocity = {v.x, v.y, 0.0f};
        it->timer.set(0);
        it->speed = 0;
        it->attract_speed = 0;
        it->counter = 0;
        it->type = kind;
        spawn_effect(*it);
        it->offscreen_indicator = 0;
        if (anm != nullptr && kind >= 0 && kind <= 16) {
            bind_script(it->vm, kItemScripts[kind][0]);
            bind_script(indicators[it->index], kItemScripts[kind][1]);
        }
        it->flag = flag;
        it->vm.color[0] = it->vm.color[1] = it->vm.color[2] = it->vm.color[3] = 255;   // +0x530 = -1
        return it;
    }
    Item* it = pop_front(point_free);
    if (it == nullptr) return nullptr;
    it->serial = serial;
    // 出现延迟：按得点池活动数分档，对生成计数取模（+0x1c972e4 原版恒 0 → 常走 % 4）
    if (point_active < 0x100) it->counter = spawn_count % 4;
    else if (point_active < 0x200) it->counter = spawn_count % 8 + 4;
    else if (point_active < 0x400) it->counter = spawn_count % 16 + 8;
    else it->counter = spawn_count % 32 + 0x10;
    it->state = 6;
    it->type = type;
    if (type == kItemSeason) {
        season_slots[it->index / 32] |= 1u << (it->index % 32);
        if (globals->private_season_items) {
            if (season_owner < 0) {
                for (int n = 0; n < globals->player_count; ++n) {
                    season_owner = serial;
                    serial = (serial + 1) % globals->player_count;
                    if (!globals->stock(season_owner).eliminated) break;
                }
            }
            it->recipient = i8(season_owner);
        }
    }
    it->offscreen_indicator = type;
    it->pos = pos;
    it->direction = PolarDirection(angle);
    it->velocity = it->direction.scaled(speed);
    it->timer.reset();
    it->angle = angle;
    it->speed = speed;
    it->flag = flag;
    return it;
}

void ItemManager::spawn_effect(Item& it) {
    // 0x430d10
    const i32 t = it.type;
    if (t == kItemLifeFragment || t == kItemBombFragment || t == kItemBombFragmentAlt || t == kItemLife || t == kItemBomb) {
        if (effect_anm != nullptr && animations != nullptr) animations->spawn_effect(*effect_anm, kAppearEffectScript, -1, it.pos, 0.0f);
        play_sfx((t == kItemLifeFragment || t == kItemLife) ? 0x4a : 0x30);
    }
}

void ItemManager::bind_script(AnmVm& vm, int script) {
    // 0x40d460：0x407b20 模板复制 + parent / root 清零 + 0x45f980 首帧
    if (animations == nullptr || anm == nullptr || script < 0 || size_t(script) >= anm->templates.size()) return;
    animations->init_from_template(*anm, vm, script);
    animations->run(vm);
}

void ItemManager::appear(Item& it) {
    // 0x430c90：得点池道具延迟结束
    int script;
    if (it.type == kItemSeason) {
        it.state = 3;
        const int season = it.recipient >= 0 ? globals->stock(it.recipient).season : globals->season;
        script = kSeasonItemScriptBase + season;
    } else {
        script = kItemScripts[it.type][0];
        it.state = 2;
    }
    if (animations != nullptr && anm != nullptr && script >= 0 && size_t(script) < anm->templates.size()) {
        animations->init_from_template(*anm, it.vm, script);
        it.vm.parent = nullptr;
        it.vm.root = nullptr;
        animations->run(it.vm);
    }
}

// ---------------------------------------------------------------------------------------------
// 0x42f4e0

float ItemManager::angle_to_player(const Vec3& from) const {
    const float dy = player->pos.y - from.y;
    const float dx = player->pos.x - from.x;
    if (dy == 0.0f && dx == 0.0f) return kHalfPi;
    return atan2_f(dy, dx);
}

void ItemManager::update(float gs) {
    point_active = 0;
    active_count = 0;
    const float scale = attract_scale;
    Player* primary = player;
    // 道具结算不会移动自机、改变机体或复活出局玩家。每帧只筛一次可拾取的座位。
    struct Collector {
        Player* pilot;
        int seat;
        bool above_line;
    };
    Collector collectors[GameGlobals::kMaxPlayers];
    int count = 0;
    bool team_above_line = false;
    globals->for_each_player(primary, [&](Player& pilot, int seat) {
        if (pilot.state == Player::kRespawnWait || pilot.state == Player::kDying) return;
        const bool above = pilot.pos.y < float(point_line(globals->stock(seat).shot));
        collectors[count++] = {&pilot, seat, above};
        team_above_line |= above;
    });

    for (int i = next_active(0); i < kSlots; i = next_active(i + 1)) {
        Item& it = items[i];
        if (it.state == 6) {
            it.counter = it.counter - 1;
            if (it.counter >= 0) continue;
            appear(it);
            continue;   // 出现当帧不推进 VM / 计时
        }

        const bool personal = it.type == kItemSeason && globals->private_season_items;
        const bool resource = globals->player_count > 1 && (it.type == kItemPower || it.type == kItemBigPower ||
                              it.type == kItemFullPower || (it.type == kItemSeason && !personal));
        auto distance2 = [&](int j) {
            const Vec3& pos = collectors[j].pilot->pos;
            const float dx = pos.x - it.pos.x, dy = pos.y - it.pos.y;
            return dx * dx + dy * dy;
        };
        int best = 0;
        bool player_can_collect = count != 0;
        if (it.recipient >= 0) {
            while (best < count && collectors[best].seat != it.recipient) ++best;
            if (best == count) {
                if (it.life_donor >= 0 || (personal && globals->stock(it.recipient).eliminated)) {
                    release(it);
                    continue;
                }
                if (personal) player_can_collect = false;
                else it.recipient = -1;
                if (!personal || it.state == 4 || it.state == 5) {
                    it.state = 1;
                    it.velocity = {};
                }
                best = 0;
            }
        }
        if (count > 1 && it.recipient < 0) {
            int priority = -1;
            float distance = 0;
            for (int j = 0; j < count; ++j) {
                const Player& pilot = *collectors[j].pilot;
                const float squared = distance2(j);
                const bool contact = in_rect(it.pos, pilot.item_rect_min, pilot.item_rect_max);
                const int rank = contact ? 2 : collectors[j].above_line ? 1 : 0;
                if (rank > priority || (rank == priority && squared < distance)) {
                    priority = rank;
                    distance = squared;
                    best = j;
                }
            }
        }
        player = player_can_collect ? collectors[best].pilot : primary;
        const bool bomb_attract = personal ? (attract_seats & (1u << it.recipient)) != 0 : attract_seats != 0;
        const bool force_attract = (!personal || player_can_collect) && (bomb_attract || dialogue);
        const bool above_line = player_can_collect && (resource ? team_above_line : collectors[best].above_line);
        auto assign_resource = [&](bool automatic) {
            if (!resource || !player_can_collect) return false;
            auto needs = [&](int j) {
                const auto& stock = globals->stock(collectors[j].seat);
                return it.type == kItemSeason ? stock.season_gauge < stock.season_gauge_max
                                              : stock.power < stock.power_max;
            };
            const int previous = best;
            if (count > 1 && ((automatic && it.recipient < 0) || !needs(best))) {
                const int target = eagler::cooperative::NearestPowerRecipient(count,
                    [&](int j) { return automatic || needs(j); }, needs, distance2);
                if (target >= 0) best = target;
            }
            it.recipient = collectors[best].seat;
            player = collectors[best].pilot;
            return previous != best;
        };
        if (it.state == 4 || it.state == 5) assign_resource(true);
        const float attract_base = player->sht.graze;
        enum Flow { kSkip, kCollide, kFalling, kAttract };
        Flow flow = kCollide;

        // 状态 4 本体（LAB_0042fbda）：吸向自机；之后统一做自机决死检查
        auto attract_step = [&]() {
            if (!is_season_value(it.type)) globals->collect_indicator = 8;
            const float a = angle_to_player(it.pos);
            const Vec3 v = polar(a, it.attract_speed);
            it.velocity.x = v.x;
            it.velocity.y = v.y;
            it.pos.x = it.velocity.x * gs + it.pos.x;
            it.pos.y = it.velocity.y * gs + it.pos.y;
            it.pos.z = it.velocity.z * gs + it.pos.z;
            if (it.attract_speed < kMaxAttractSpeed) it.attract_speed = it.attract_speed + kAttractAccel;
        };
        // 0x42f4e0 状态 1 本体（LAB_0042f981）：自机低于收点线 / 炸弹 / 解放 / 对话 → 吸引；否则下落
        auto falling_step = [&]() -> Flow {
            if (it.counter > 0) {
                it.counter = it.counter - 1;
                if (it.counter < 1) spawn_effect(it);
                return kSkip;
            }
            if (above_line || force_attract) return kAttract;
            const float vz = it.velocity.z * gs;
            const float vx = it.velocity.x * gs;
            it.pos.y = it.velocity.y * gs * scale + it.pos.y;
            it.pos.z = vz * scale + it.pos.z;
            it.pos.x = it.pos.x + vx * scale;
            it.velocity.y = gs * kGravity * scale + it.velocity.y;
            if (it.timer.current > 0x1f) {
                if (scale >= 1.0f) {
                    it.vm.color[1] = 0xff;
                    it.vm.color[2] = 0xff;
                } else {
                    // 慢放吸引时主 VM 随机抖动（DAT_004a6d80）；th16 无此路径
                    const float r1 = rng->signed_unit();
                    const float r2 = rng->signed_unit();
                    it.vm.pos = {r2, r1, 0.0f};
                    it.vm.color[1] = 0xa0;
                    it.vm.color[2] = 0xff;
                }
                it.vm.color[3] = 0xff;
                it.vm.color[0] = 0xff;
            }
            if (0.0f <= it.velocity.y) it.velocity.x = 0;
            if (kMaxFallSpeed < it.velocity.y) it.velocity.y = kMaxFallSpeed;
            if (kBottomLimit < it.pos.y || kSideLimit <= std::fabs(it.pos.x)) {
                release(it);
                return kSkip;
            }
            return kCollide;
        };

        switch (it.state) {
        case 1:
            flow = falling_step();
            break;
        case 2: {
            it.pos.x = it.velocity.x * gs + it.pos.x;
            it.pos.y = it.pos.y + it.velocity.y * gs;
            it.pos.z = it.pos.z + it.velocity.z * gs;
            it.velocity.y = gs * kGravity + it.velocity.y;
            if (it.velocity.y < 0.0f) {
                if (it.pos.y <= kBottomLimit && std::fabs(it.pos.x) < kSideLimit) { flow = kCollide; break; }
                release(it);
                flow = kSkip;
                break;
            }
            it.attract_speed = attract_base;
            if (it.type == kItemSeason) {
                it.state = 1;
                flow = falling_step();
            } else {
                flow = kAttract;
            }
            break;
        }
        case 3: {
            const float vz = it.velocity.z * gs;
            const float vy = it.velocity.y * gs;
            it.pos.x = it.velocity.x * gs + it.pos.x;
            it.pos.z = vz + it.pos.z;
            it.pos.y = it.pos.y + vy;
            it.velocity.y = gs * kGravity + it.velocity.y;
            const float speed = it.speed - kGravity;
            it.speed = speed;
            const Vec3 v = it.direction.scaled(speed);
            it.velocity.x = v.x;
            it.velocity.y = v.y;
            if (bomb_attract) it.flag = 1;
            if (it.speed <= 0.0f) {
                it.velocity = {0.0f, 0.0f, 0.0f};
                it.speed = 0;
                it.angle = kHalfPi;
                it.attract_speed = attract_base;
                it.state = it.flag != 0 ? 4 : 1;
                flow = falling_step();
                break;
            }
            if (it.pos.y <= kBottomLimit && std::fabs(it.pos.x) < kSideLimit) { flow = kCollide; break; }
            release(it);
            flow = kSkip;
            break;
        }
        case 4:
            attract_step();
            if (player->state == Player::kDying) { it.state = 1; it.velocity.x = 0; it.velocity.y = 0; }
            flow = kCollide;
            break;
        case 5: {
            if (above_line || force_attract) { flow = kAttract; break; }
            const float a = angle_to_player(it.pos);
            const Vec3 v = polar(a, it.attract_speed);
            it.velocity.x = v.x;
            it.velocity.y = v.y;
            it.pos.x = it.velocity.x * gs + it.pos.x;
            it.pos.y = it.velocity.y * gs + it.pos.y;
            it.pos.z = it.velocity.z * gs + it.pos.z;
            if (it.attract_speed < kMaxAttractSpeed) it.attract_speed = it.attract_speed + kAttractAccel;
            if (player->state == Player::kDying) { it.state = 1; it.velocity.x = 0; it.velocity.y = 0; }
            flow = kCollide;
            break;
        }
        default:
            flow = kCollide;
            break;
        }
        if (flow == kAttract) {
            // LAB_0042fbc1 / LAB_0042fbd0：从状态 1/2/5 转入吸引：重置吸引初速、状态 4，并立即走一步
            assign_resource(true);
            it.attract_speed = player->sht.graze;
            it.state = 4;
            attract_step();
            if (player->state == Player::kDying) { it.state = 1; it.velocity.x = 0; it.velocity.y = 0; }
            flow = kCollide;
        }
        if (flow == kSkip) continue;

        // LAB_0042fd1d：拾取 / 吸引圈判定
        if (globals->player_count > 1 ? player_can_collect : player->state != Player::kRespawnWait) {
            const bool contact = in_rect(it.pos, player->item_rect_min, player->item_rect_max);
            if (contact && assign_resource(false)) {
                it.state = 4;
                it.attract_speed = player->sht.graze;
            } else if (contact) {
                PilotScope scope(*globals, player_can_collect ? collectors[best].seat : 0);
                collect(it);
                if (visible(it)) play_sfx(0x25, it.pos.x);
                release(it);
                continue;
            }
            if (it.state != 5 && it.state != 4 && it.state != 3) {
                const bool focused = globals->player_count > 1 ? player->focus != 0 : focus_held;
                const bool inside = focused ? in_rect(it.pos, player->graze_rect_min, player->graze_rect_max)
                                               : in_rect(it.pos, player->item_rect2_min, player->item_rect2_max);
                if (inside && !is_season_value(it.type)) {
                    assign_resource(false);
                    it.state = 5;
                    it.attract_speed = player->sht.graze / 3.0f;
                }
            }
        }
        if ((it.vm.flags_lo & 1u) != 0) animations->run(it.vm);
        if (i < kNormalSlots && (indicators[i].flags_lo & 1u)) animations->run(indicators[i]);
        it.timer.tick(gs);
        active_count = active_count + 1;
    }
    player = primary;
    if (attract_scale < 1.0f) attract_scale = attract_scale + 0.1f;
}

// ---------------------------------------------------------------------------------------------
// 拾取结算

void ItemManager::popup(const Vec3& pos, i32 value, u32 color) {
    if (score_popups != nullptr) score_popups->push(pos, value, color);
}

void ItemManager::record_collect(i32 value) {
    globals->collect_count = globals->collect_count + 1;
    globals->collect_sum = globals->collect_sum + value;
    globals->collect_pos = player->pos;
}

void ItemManager::add_score(i32 value) {
    globals->add_score(value, [this] {
        if (gui != nullptr) gui->celebrate_extend();
        else play_sfx(0x11);
    });
}

void ItemManager::notify_full_power() {
    if (gui != nullptr) gui->show_notice(Gui::Notice::FullPower, 0);   // 0x42bcf0(0, 2)
}

i32 ItemManager::full_point_value() const {
    const i32 q = globals->point_value / 100;
    i32 v = ((q - q % 10) / 10) * 10;
    return v < 1 ? 10 : v;
}

i32 ItemManager::scaled_point_value(float player_y, i32 line) const {
    // 0x430100 / 0x430620：按自机高度在 [line, line+450] 间线性折算得点值（整数运算，向零取整）
    const i32 q = globals->point_value / 100;
    const i32 a = (q % 10 - q) * 3;
    const i32 b = (q - q % 10) * 3;
    i32 v = (((a / 4) * (i32(player_y) - line)) / 0x1c2 + b / 4) / 10 * 10;
    return v < 1 ? 10 : v;
}

void ItemManager::collect_power(Item& it) {
    // 0x430100
    const float py = player->pos.y;
    const i32 line = point_line(globals->shot);
    i32 value;
    if (globals->power < globals->power_max) {
        const i32 previous = globals->power;
        globals->power += globals->player_count;
        if (globals->power > globals->power_max) { globals->power = globals->power_max; notify_full_power(); }
        if (previous / globals->power_per_level != globals->power / globals->power_per_level) {
            player->setup_options(*animations, *globals);
            popup(it.pos, -1, 0xffffff40u);
            play_sfx(0xd, it.pos.x);
        }
        value = 100;
    } else if (py <= float(line) || it.state == 4) {
        value = full_point_value();
        popup(it.pos, value, 0xffffff00u);
        record_collect(value);
        popup(it.pos, value, 0xffffffffu);
    } else {
        value = scaled_point_value(py, line);
        popup(it.pos, value, 0xffffffffu);
        popup(it.pos, value, 0xffffffffu);
    }
    add_score(value);
    if (py <= float(line) || it.state == 4) record_collect(value);
}

void ItemManager::collect_point(Item& it) {
    // 0x430620
    const i32 line = point_line(globals->shot);
    if (float(line) < player->pos.y && it.state != 4) {
        const i32 value = scaled_point_value(player->pos.y, line);
        popup(it.pos, value, 0xffffffffu);
        add_score(value);
    } else {
        const i32 value = full_point_value();
        popup(it.pos, value, 0xffffff00u);
        record_collect(value);
        add_score(value);
    }
    globals->point_items = globals->point_items + 1;
}

void ItemManager::collect_big_power(Item& it) {
    // 0x4304a0
    const float py = player->pos.y;
    const i32 per = globals->power_per_level;
    i32 value;
    if (globals->power < globals->power_max) {
        globals->power = globals->power + per;
        value = 100;
        if (globals->power > globals->power_max) { globals->power = globals->power_max; notify_full_power(); }
        if ((globals->power - per) / globals->power_per_level != globals->power / globals->power_per_level) {
            player->setup_options(*animations, *globals);
            play_sfx(0xd, it.pos.x);
            popup(it.pos, -1, 0xffffff40u);
        }
    } else {
        value = 20000;
        add_score(20000);
        popup(it.pos, 20000, 0xff808080u);
        play_sfx(0xd, it.pos.x);
    }
    add_score(value);
    if (py <= float(point_line(globals->shot)) || it.state == 4) record_collect(value);
}

void ItemManager::collect_full_power(Item& it) {
    // 0x4303a0
    if (globals->power >= globals->power_max) {
        globals->point_value = globals->point_value + 10000;
        if (globals->point_value > globals->point_value_max) globals->point_value = globals->point_value_max;
        popup(it.pos, 100, 0xff40ff40u);
        play_sfx(0xd, it.pos.x);
        if (globals->power >= globals->power_max) return;
    }
    const i32 max = globals->power_max;
    globals->power = globals->power + max;
    if (globals->power > max) { globals->power = max; notify_full_power(); }
    if ((globals->power - max) / globals->power_per_level != globals->power / globals->power_per_level) {
        player->setup_options(*animations, *globals);
        popup(it.pos, -1, 0xffffff40u);
        play_sfx(0xd, it.pos.x);
    }
}

void ItemManager::collect_bomb(bool fragment) {
    if (globals->challenge) return;
    bool gained_bomb = false;
    for (int seat = 0; seat < globals->player_count; ++seat) {
        if (globals->stock(seat).eliminated) continue;
        PilotScope selected(*globals, seat);
        if (fragment && globals->bombs >= 8) {
            globals->bomb_fragments = 0;
            continue;
        }
        if (!fragment || ++globals->bomb_fragments >= 5) {
            if (fragment) globals->bomb_fragments = 0;
            if (globals->bombs < 8) {
                ++globals->bombs;
                gained_bomb = true;
            } else globals->bombs = 8;
        }
        if (gui != nullptr) gui->refresh_bombs_display(globals->bombs, globals->bomb_fragments);
    }
    if (gained_bomb) play_sfx(0x2e);
}

void ItemManager::add_point_value(float value) {
    // 0x430dc0
    globals->point_value = globals->point_value + i32(value * 100.0f);
    if (globals->point_value > globals->point_value_max) globals->point_value = globals->point_value_max;
}

bool ItemManager::add_season_gauge() {
    // 0x43de50：量表封顶，返回是否跨过子机阈值
    if (globals->season_gauge_max <= globals->season_gauge) return false;
    const i32 before = globals->season_option_count();
    i32 next = globals->season_gauge + globals->player_count;
    if (globals->season_gauge_max < next) next = globals->season_gauge_max;
    globals->season_gauge = next;
    return before != globals->season_option_count();
}

void ItemManager::collect(Item& it) {
    switch (it.type) {
    case kItemPower: collect_power(it); break;
    case kItemPoint: collect_point(it); break;
    case kItemBigPower: collect_big_power(it); break;
    case kItemLife:
        if (it.life_donor >= 0) {
            auto& donor = globals->stock(it.life_donor);
            if (globals->lives >= 8 || donor.eliminated || donor.lives <= 0) break;
            --donor.lives;
            ++globals->lives;
        } else if (!globals->extend_players()) break;
        if (gui != nullptr) gui->celebrate_extend();
        else play_sfx(0x11);
        break;
    case kItemBombFragment:
    case kItemBomb: collect_bomb(it.type == kItemBombFragment); break;
    case kItemFullPower: collect_full_power(it); break;
    case kItemSeason:
        if (add_season_gauge()) {
            player->setup_options(*animations, *globals);
            if (visible(it)) popup(it.pos, -1, 0xffffff40u);
            if (gui == nullptr || gui->viewer < 0 || globals->active_seat == gui->viewer)
                play_sfx(0x3f, it.pos.x);
        }
        add_score(10);
        if (gui != nullptr) gui->refresh_season_gauge();   // 0x42c600
        break;
    default:
        if (is_season_value(it.type)) {
            const float value = kSeasonValues[it.type - kItemSeasonValue0];
            add_point_value(value);
            if (globals->player_count > 1 && player->season_release) player->season_release->release_bonus += value;
            else if (release_bonus != nullptr) *release_bonus = *release_bonus + value;
            const i32 q = globals->point_value / 100;
            add_score(((q - q % 10) / 100) * 10);
        }
        break;
    }
}

// ---------------------------------------------------------------------------------------------
bool ItemManager::visible(const Item& it) const {
    return it.type != kItemSeason || !globals->private_season_items || !gui ||
           gui->viewer < 0 || gui->viewer == it.recipient;
}

// 0x4307a0
void ItemManager::draw(AnmRenderer& renderer, bool season_pass) {
    for (int word = 0; word < int(occupied.size()); ++word) {
        u32 bits = season_pass ? season_slots[word] : occupied[word] & ~season_slots[word];
        for (; bits; bits &= bits - 1) {
            const int i = word * 32 + __builtin_ctz(bits);
            Item& it = items[i];
            if ((it.vm.flags_lo & 1u) == 0 || it.counter >= 1 || !visible(it)) continue;
            it.vm.entity_offset = it.pos;
            if (i < kNormalSlots) indicators[i].entity_offset = it.pos;
            if (it.vm.pos.y >= -8.0f) {
                renderer.draw_vm(it.vm);
                it.offscreen_indicator = 0;
                continue;
            }
            if (i < kNormalSlots && (indicators[i].flags_lo & 1u)) {
                auto& indicator = indicators[i];
                const float y = indicator.pos.y;
                indicator.pos.y = 8.0f;
                indicator.color[3] = (y + 8.0f < 32.0f) ? u8(i32((y + 8.0f) * 0.03125f * 255.0f)) : 0xff;
                renderer.draw_vm(indicator);
            }
            it.offscreen_indicator = 1;
        }
    }
}

}  // namespace th16
