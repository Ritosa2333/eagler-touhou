#pragma once

#include <array>
#include <cstdint>

namespace th03::peer_poses {
inline constexpr int units_per_frame = 8;
struct Pose {
	int x = 0;
	int y = 0;
	std::uint16_t frame_in_round = 0;
	std::uint8_t round = 0;
	std::uint8_t cel = 0;
	bool alive = false;
};
struct Entry { int frame = -1; Pose pose; };
inline std::array<Entry, 64> history{};
inline int seat = -1, frame = 0, cursor = -1;
inline int drawing = -1, shown = -1;

inline void select(int opponent) {
	seat = opponent;
	history = {};
	drawing = shown = -1;
}

inline void begin_frame(int next_frame, int next_cursor) {
	frame = next_frame;
	cursor = next_cursor;
	if(seat < 0) return;
	auto &entry = history[static_cast<unsigned>(frame) % history.size()];
	// A replay can turn a previously drawn tick into a held vblank.
	if(entry.frame == frame) entry.frame = -1;
}

inline Pose record(Pose actual) {
	const auto size = static_cast<unsigned>(history.size());
	history[static_cast<unsigned>(frame) % size] = {frame, actual};
	if(cursor < 0 || !actual.alive) return actual;
	const auto base = cursor / units_per_frame;
	const auto fraction = cursor % units_per_frame;
	const auto same_round = [&](const Entry &entry, int at) {
		return entry.frame == at && entry.pose.alive && entry.pose.round == actual.round &&
			entry.pose.frame_in_round <= actual.frame_in_round;
	};
	const auto &before = history[static_cast<unsigned>(base) % size];
	if(!same_round(before, base)) {
		// Native slowdowns consume vblanks without a new pose. Keep the last
		// confirmed image across those holes instead of jumping to live input.
		for(int at = base - 1; at >= 0 && frame - at < static_cast<int>(size); --at) {
			const auto &entry = history[static_cast<unsigned>(at) % size];
			if(entry.frame == at) {
				if(same_round(entry, at)) return entry.pose;
				break;
			}
		}
		return actual;
	}
	auto displayed = before.pose;
	if(fraction) {
		const auto &after = history[(static_cast<unsigned>(base) + 1) % size];
		if(same_round(after, base + 1)) {
			const auto lerp = [fraction](int a, int b) {
				return (a * (units_per_frame - fraction) + b * fraction + units_per_frame / 2) / units_per_frame;
			};
			displayed.x = lerp(before.pose.x, after.pose.x);
			displayed.y = lerp(before.pose.y, after.pose.y);
		}
	}
	return displayed;
}
}
