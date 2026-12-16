#include "game_internal.hpp"
#include <cassert>
#include <iostream>

extern "C" int th03_room_short_knockback;

using namespace th03::detail;

DeterministicState begin_nonfatal_hit(std::uint8_t mode, std::uint8_t seat) {
	DeterministicState state{};
	state.game_mode = mode;
	auto &player = state.players[seat];
	player.center_x = th03::exact::Subpixel::from_raw(100 << 4);
	player.center_y = th03::exact::Subpixel::from_raw(100 << 4);
	player.speed_aligned_x = 64;
	player.halfhearts = 4;
	player.move_lock_time = 64;
	player.knockback_time = 64;
	player.knockback_active = true;
	player.invincibility_time = 110;
	state.input_player[seat] = 4; // Hold left opposite the seeded knockback.
	return state;
}

void step(DeterministicState &state, bool short_knockback) {
	th03_room_short_knockback = short_knockback;
	gameplay_frame_suffix_through_feedback_boundary(state);
}

int main() {
	for(std::uint8_t seat : {0, 1}) {
		auto room = begin_nonfatal_hit(game_mode_vs_1p_2p, seat);
		auto idle = room;
		idle.input_player[seat] = 0;
		auto solo = begin_nonfatal_hit(game_mode_story, seat);
		auto legacy = room;
		const auto &p = room.players[seat];
		for(int tick = 1; tick <= 110; ++tick) {
			const int before = p.center_x.raw();
			step(room, false);
			step(idle, false);
			step(solo, false);
			assert(p.invincibility_time == 110 - tick);
			assert(p.halfhearts == 4);
			assert(p.center_x.raw() == solo.players[seat].center_x.raw());
			if(tick <= 64) {
				assert(p.move_lock_time == 64 - tick);
				assert(p.knockback_time == 64 - tick);
				assert(p.center_x.raw() == idle.players[seat].center_x.raw());
				assert(p.center_y.raw() == idle.players[seat].center_y.raw());
				// ReC98 th03_main.asm: length starts at 0x40, decays by 2.
				assert(p.center_x.raw() == before + (tick <= 32 ? 64 - 2 * tick : 0));
			} else if(tick == 65) {
				assert(p.center_x.raw() == before - p.speed_aligned_x);
			}
			if(tick <= 5) {
				step(legacy, true);
				assert(legacy.players[seat].center_x.raw() ==
					(tick == 5 ? before - p.speed_aligned_x : p.center_x.raw()));
			}
		}
	}
	std::cout << "TH03: both seats steer on tick 65, invincibility expires on tick 110; legacy replay steers on tick 5\n";
}
