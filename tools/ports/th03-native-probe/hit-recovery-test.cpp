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
		auto stock = room;
		auto solo = begin_nonfatal_hit(game_mode_story, seat);
		auto &p = room.players[seat];
		const auto &original = stock.players[seat];
		for(int tick = 0; tick < 5; ++tick) {
			const int before = p.center_x.raw();
			step(room, true);
			step(stock, false);
			step(solo, true);
			if(tick < 4) {
				assert(p.center_x.raw() > before);
				assert(p.center_x.raw() == original.center_x.raw());
			} else {
				assert(p.center_x.raw() == before - p.speed_aligned_x);
				assert(original.center_x.raw() > before);
			}
			assert(solo.players[seat].center_x.raw() == original.center_x.raw());
			assert(p.knockback_time == original.knockback_time);
			assert(p.move_lock_time == original.move_lock_time);
			assert(p.invincibility_time == original.invincibility_time);
			assert(p.halfhearts == original.halfhearts);
		}
	}
	std::cout << "TH03 hit recovery: both human seats steer on tick 5; stock motion and damage timers preserved\n";
}
