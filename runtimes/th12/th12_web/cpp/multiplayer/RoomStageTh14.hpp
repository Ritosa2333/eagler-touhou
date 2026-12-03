#pragma once

#include "../game/GameEconomy.hpp"
#include <eagler/gameplay/CooperativeRules.hpp>
#include <array>
#include <eagler/netplay/SpectatorStageScalars.hpp>

namespace th11 {
inline constexpr u32 th14_spectator_stage_schema = 4;

struct RoomStageTh14 {
    struct Pilot {
        GameEconomy stock;
        i32 x = 0, y = 0, weapon = 0, invulnerability = 0, bomb_cooldown = 0;
        bool ghost = false;

        template<class Codec, class T>
        static bool visit(Codec& codec, T& pilot) {
            auto& e = pilot.stock;
            auto& combo = e.th14_combo;
            return codec.Values(e.score_units, e.power, e.point_value, e.communication,
                e.lives, e.life_fragments, e.difficulty, e.rank, e.max_power,
                e.power_step, e.graze, e.max_point_value, e.th14_point_items,
                e.th14_special_drop_count, e.th14_reserved_54, e.th14_bombs,
                e.th14_bomb_fragments, e.th14_life_awards, e.th14_initial_bombs,
                e.th14_small_power, combo.total, combo.count, combo.timer,
                combo.position.x, combo.position.y, combo.position.z,
                e.th14_practice_misses, e.th14_practice_bombs) &&
                codec.Array(e.th14_practice_collections) &&
                codec.Values(pilot.x, pilot.y, pilot.weapon, pilot.invulnerability, pilot.bomb_cooldown, pilot.ghost);
        }
    };
    u32 stage = 0, seats = 0;
    u16 visual_seed = 0, script_seed = 0;
    u32 visual_calls = 0, script_calls = 0;
    i32 high_score = 0, bomb_protection = 0;
    bool sakuya_b_protection = false;
    std::array<u32, 3> menu_buttons{}, held_buttons{};
    std::array<u8, 3> life_taps{};
    std::array<Pilot, 3> pilots{};

    bool valid(u32 count, u32 difficulty) const {
        if (stage < 2 || stage > 6 || seats != count || count < 2 || count > 3 || difficulty > 3 ||
            bomb_protection < 0 || bomb_protection > 10000 || (sakuya_b_protection && !bomb_protection)) return false;
        for (u32 seat = 0; seat < count; ++seat) {
            const auto& p = pilots[seat];
            const auto& e = p.stock;
            if (e.difficulty != i32(difficulty) || e.power_step != 100 || e.max_power < 100 ||
                e.max_power > 600 || e.max_power % 100 || e.power < 0 || e.power > e.max_power ||
                p.x < -65536 || p.x > 65536 || p.y < -65536 || p.y > 131072 ||
                p.invulnerability < 0 || p.invulnerability > 10000 || p.bomb_cooldown < 0 ||
                p.bomb_cooldown > 10000 || p.weapon < 0 || p.weapon > 4 ||
                eagler::cooperative::TapCount(life_taps[seat]) >= eagler::cooperative::TransferTaps ||
                (menu_buttons[seat] & ~0x1f3u) || (held_buttons[seat] & ~0x2fbu)) return false;
        }
        return true;
    }

    template<class Codec, class T>
    static bool visit(Codec& codec, T& state) {
        if (!codec.Values(state.stage, state.seats, state.visual_seed, state.script_seed,
                state.visual_calls, state.script_calls, state.high_score,
                state.bomb_protection, state.sakuya_b_protection) ||
            state.seats < 2 || state.seats > state.pilots.size() ||
            !codec.Array(state.menu_buttons) || !codec.Array(state.held_buttons) ||
            !codec.Array(state.life_taps)) return false;
        for (u32 seat = 0; seat < state.seats; ++seat)
            if (!Pilot::visit(codec, state.pilots[seat])) return false;
        return true;
    }

    bool encode(std::vector<u8>& bytes, u32 difficulty) const {
        Netplay::SpectatorScalars::Writer codec;
        if (!valid(seats, difficulty) || !visit(codec, *this)) return false;
        bytes.insert(bytes.end(), codec.Bytes().begin(), codec.Bytes().end());
        return true;
    }

    bool decode(const std::vector<u8>& bytes, u32 expected_stage, u32 count, u32 difficulty) {
        Netplay::SpectatorScalars::Reader codec(bytes);
        RoomStageTh14 decoded;
        if (!visit(codec, decoded) || !codec.Done() || decoded.stage != expected_stage ||
            !decoded.valid(count, difficulty)) return false;
        *this = decoded;
        return true;
    }
};
}
