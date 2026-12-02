#pragma once

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <span>
#include <unordered_map>
#include <utility>
#include <vector>

#include "th03/eagler_options.hpp"
#include "th03/present/cels.hpp"
#include "th03/present/source_surface.hpp"

namespace th03::eagler_visual {
using namespace present;

// Display history is local to a Wasm instance. It is never packed into a
// rollback snapshot or used to produce an input, collision, or replay sample.
inline constexpr int width = graphics_width;
inline constexpr int height = graphics_height / 2;
inline constexpr std::size_t area = width * height;
enum class Kind : unsigned { background, shot, enemy, fireball, bullet, bullet16, boss };
enum class Blend { opaque, portrait, bomb };
struct Pose { Point position; unsigned type; int age; };
struct Group {
	std::size_t first, end;
	int dx, dy;
	Blend blend;
	int left, right;
};
struct Frame {
	std::vector<Index4> base;
	std::vector<std::uint32_t> writes;
	std::vector<Group> groups;
	std::unordered_map<unsigned, Pose> poses;
	Page page = Page::zero;
	bool portrait = false;
	bool bomb = false;
	bool moving = false;
	void clear() {
		base.clear(); writes.clear(); groups.clear(); poses.clear();
		portrait = bomb = moving = false;
	}
};
inline const Raster *owner = nullptr;
inline Frame drawing, shown;
inline bool recording = false;
inline unsigned publication = 0;

inline bool active(const Raster &raster, Page page) noexcept
{
	return recording && owner == &raster && drawing.page == page;
}

inline void begin(const Raster &raster)
{
	recording = false;
	if(owner != &raster || (!eagler_options::smooth_motion && !eagler_options::reduced_flash)) return;
	drawing.clear();
	drawing.page = raster.access_page();
	const auto pixels = raster.graphics(drawing.page);
	drawing.base.assign(pixels.begin(), pixels.begin() + area);
	recording = true;
}

inline void start(const Raster &raster, bool capture = true)
{
	owner = &raster;
	shown.clear();
	drawing.clear();
	recording = false;
	++publication;
	if(capture) begin(raster);
}

inline void reset()
{
	owner = nullptr;
	recording = false;
	++publication;
	shown.clear();
	drawing.clear();
}

inline void publish(const Raster &raster)
{
	if(owner != &raster) return;
	if(recording) std::swap(drawing, shown);
	else shown.clear();
	recording = false;
	++publication;
}

inline void write(const Raster &raster, Page page, std::size_t offset, Index4 color)
{
	if(offset >= area || !active(raster, page)) return;
	drawing.writes.push_back(static_cast<std::uint32_t>(offset << 4) | color);
}

inline void store(const Raster &raster, Page page, std::vector<Index4> &pixels,
	std::size_t offset, Index4 color)
{
	write(raster, page, offset, color);
	pixels[offset] = color;
}

inline void fill(const Raster &raster, Page page, std::size_t first, std::size_t last, Index4 color)
{
	if(!active(raster, page) || first >= area) return;
	for(auto i = first; i < std::min(last, area); ++i)
		drawing.writes.push_back(static_cast<std::uint32_t>(i << 4) | color);
}

inline unsigned key(Kind kind, std::size_t slot) noexcept
{
	return (static_cast<unsigned>(kind) << 16) | static_cast<unsigned>(slot);
}

inline void respawn(const Raster &raster, Kind kind, std::size_t slot)
{
	if(owner == &raster) shown.poses.erase(key(kind, slot));
}

class Sprite {
	Group group_{};
	bool capture_ = false;

public:
	Sprite(const Raster &raster, Kind kind, std::size_t slot, unsigned type, int age, Point position)
	{
		if(!eagler_options::smooth_motion || !active(raster, raster.access_page())) return;
		const auto id = key(kind, slot);
		drawing.poses.insert_or_assign(id, Pose{position, type, age});
		const auto previous = shown.poses.find(id);
		if(previous == shown.poses.end() || previous->second.type != type) return;
		const auto &p = previous->second;
		// A recycled slot restarts its age. Modulo wrap by one also occurs
		// on the original 8-bit timers. Fixed-age effects keep their pose.
		if(age >= 0 && (age == 0 || (age != p.age && age != ((p.age + 1) & 255)))) return;
		const int dx = p.position.x - position.x, dy = p.position.y - position.y;
		if((dx == 0 && dy == 0) || std::abs(dx) > 20 || std::abs(dy) > 12) return;
		// Skip interpolation at the hardware wrap and retain field clipping
		// on foreground sprites. The background can use the whole width.
		if(position.x < 0 || position.x >= width || p.position.x < 0 || p.position.x >= width) return;
		const int side = position.x < width / 2 ? 0 : width / 2;
		const bool background = kind == Kind::background;
		if(!background && (p.position.x < width / 2) != (side == 0)) return;
		group_ = {drawing.writes.size(), 0, dx, dy, Blend::opaque,
			background ? 0 : side, background ? width : side + width / 2};
		capture_ = true;
	}

	explicit Sprite(const Raster &raster, Blend blend = Blend::portrait)
	{
		if(!eagler_options::reduced_flash || !active(raster, raster.access_page())) return;
		group_ = {drawing.writes.size(), 0, 0, 0, blend, 0, width};
		capture_ = true;
	}

	~Sprite()
	{
		if(!capture_) return;
		group_.end = drawing.writes.size();
		if(group_.first == group_.end) return;
		drawing.groups.push_back(group_);
		drawing.portrait |= group_.blend == Blend::portrait;
		drawing.bomb |= group_.blend == Blend::bomb;
		drawing.moving |= group_.blend == Blend::opaque;
	}
};

inline bool portrait(Raster &raster, std::int32_t x, std::uint16_t y,
	const assets::MrsImage &image)
{
	const Sprite capture(raster);
	return mrs_put_8(raster, x, y, image);
}

struct Color { int r, g, b; };
struct Sample { int r = 0, g = 0, b = 0, a = 0; };
inline std::array<Color, area> plate;
inline std::array<Color, area> bomb_backdrop;
inline std::array<Sample, area> coverage;
inline std::vector<std::size_t> touched;

inline int floor256(int value) noexcept
{
	return (value >= 0 ? value : value - 255) / 256;
}

// Blit an object's translated pixel mask as a single source-over operation.
// The mask samples coverage, so it never blends two complete game frames.
inline void move(const Frame &frame, const Group &group, int remaining,
	const std::array<Color, 16> &palette)
{
	const int sx = group.dx * remaining, sy = group.dy * remaining;
	const int dx = floor256(sx), dy = floor256(sy);
	const int fx = sx - dx * 256, fy = sy - dy * 256;
	for(auto i = group.first; i < group.end; ++i) {
		const auto op = frame.writes[i];
		const auto offset = static_cast<int>(op >> 4);
		const auto color = palette[op & 15];
		const int x = offset % width, y = offset / width + dy;
		// The original sprite can occasionally have a pixel outside the play
		// field (source hardware wrapping); don't move that pixel across it.
		if(x < group.left || x >= group.right) { plate[static_cast<std::size_t>(offset)] = color; continue; }
		for(int yy = 0; yy < 2; ++yy) {
			if(y + yy < 0 || y + yy >= height) continue;
			const int wy = yy ? fy : 256 - fy;
			for(int xx = 0; xx < 2; ++xx) {
				const int px = x + dx + xx;
				if(px < group.left || px >= group.right) continue;
				const int weight = wy * (xx ? fx : 256 - fx);
				if(weight == 0) continue;
				const auto p = static_cast<std::size_t>((y + yy) * width + px);
				auto &sample = coverage[p];
				if(!sample.a) touched.push_back(p);
				const int a = std::min(weight, 65536 - sample.a);
				sample.r += color.r * a; sample.g += color.g * a; sample.b += color.b * a;
				sample.a += a;
			}
		}
	}
	for(const auto p : touched) {
		const auto c = coverage[p];
		auto &dst = plate[p];
		const int keep = 65536 - c.a;
		dst = {(c.r + keep * dst.r + 32768) >> 16, (c.g + keep * dst.g + 32768) >> 16,
			(c.b + keep * dst.b + 32768) >> 16};
		coverage[p] = {};
	}
	touched.clear();
}

inline std::array<Color, 16> rgb(const assets::Palette16Rgb4 &source,
	const std::array<std::optional<assets::Rgb4>, 2> &opening)
{
	std::array<Color, 16> palette;
	for(std::size_t i = 0; i < palette.size(); ++i) {
		const auto c = source.colors[i];
		palette[i] = {17 * c.r, 17 * c.g, 17 * c.b};
	}
	for(std::size_t i = 0; i < opening.size(); ++i) {
		if(!opening[i]) continue;
		const auto base = *opening[i], color = source.colors[i];
		// Ramp in from the near-white range; full white is exactly half
		// authored flash and half the original playfield color.
		const int keep = std::clamp(std::min({color.r, color.g, color.b}) - 11, 0, 4);
		const auto blend = [keep](int lit, int original) {
			return (17 * (lit * (8 - keep) + original * keep) + 4) / 8;
		};
		palette[i] = {blend(color.r, base.r), blend(color.g, base.g), blend(color.b, base.b)};
	}
	return palette;
}

inline Color mix(Color base, Color effect, int opacity) noexcept
{
	const int keep = 10 - opacity;
	return {(base.r * keep + effect.r * opacity + 5) / 10,
		(base.g * keep + effect.g * opacity + 5) / 10,
		(base.b * keep + effect.b * opacity + 5) / 10};
}

inline void compose_plate(const Frame &frame, const std::array<Color, 16> &palette,
	bool smooth, int phase, bool include_bomb)
{
	for(std::size_t i = 0; i < area; ++i) plate[i] = palette[frame.base[i]];
	const auto draw = [&](std::size_t first, std::size_t end, bool translucent) {
		for(auto i = first; i < end; ++i) {
			const auto op = frame.writes[i];
			const auto color = palette[op & 15];
			auto &dst = plate[op >> 4];
			dst = translucent ? mix(dst, color, 8) : color;
		}
	};
	std::size_t at = 0;
	for(const auto &group : frame.groups) {
		draw(at, group.first, false);
		if(group.blend != Blend::bomb || include_bomb) {
			if(smooth && group.blend == Blend::opaque) move(frame, group, 256 - phase, palette);
			else draw(group.first, group.end, group.blend == Blend::portrait);
		}
		at = group.end;
	}
	draw(at, frame.writes.size(), false);
}

inline void render(const SourceSurface &surface, std::span<std::byte> output, int phase)
{
	const auto *raster = surface.eagler_raster;
	if(!raster || owner != raster || surface.raster_mode != RasterMode::zoomed_200_upper) return;
	const Frame *frame = shown.page == surface.shown_page && !shown.base.empty() ? &shown : nullptr;
	if(!frame && active(*raster, surface.shown_page) && (drawing.portrait || drawing.bomb)) frame = &drawing;
	const bool smooth = frame && phase < 256 && frame == &shown && frame->moving && eagler_options::smooth_motion;
	const bool bomb = surface.eagler_bomb_backdrop.has_value() || (frame && frame->bomb);
	if(!smooth && !bomb && !(frame && frame->portrait)) {
		if(!surface.eagler_bomb_opening[0] && !surface.eagler_bomb_opening[1]) return;
		frame = nullptr;
	}
	const auto palette = rgb(surface.graphics_palette, surface.eagler_bomb_opening);
	const auto backdrop = surface.eagler_bomb_backdrop ?
		rgb(*surface.eagler_bomb_backdrop, surface.eagler_bomb_opening) : palette;
	if(frame) {
		// Composite the late Bomb as one layer; overlaps don't stack opacity.
		if(bomb) {
			compose_plate(*frame, backdrop, smooth, phase, false);
			bomb_backdrop = plate;
		}
		compose_plate(*frame, palette, smooth, phase, true);
	}
	for(int y = 0; y < graphics_height; ++y) {
		const auto raw = static_cast<std::size_t>(((y / 2 + surface.effective_scroll_y) % height) * width);
		const auto screen = static_cast<std::size_t>(y * width);
		for(int x = 0; x < width; ++x) {
			const auto column = static_cast<std::size_t>(x);
			const auto i = screen + column;
			if(surface.pixels[i].layer != ComposedPixelLayer::graphics) continue;
			const auto index = surface.pixels[i].value;
			const auto fx = frame ? plate[raw + column] : palette[index];
			const auto composed = bomb ?
				mix(frame ? bomb_backdrop[raw + column] : backdrop[index], fx, 5) : fx;
			output[i * 4] = static_cast<std::byte>(composed.r);
			output[i * 4 + 1] = static_cast<std::byte>(composed.g);
			output[i * 4 + 2] = static_cast<std::byte>(composed.b);
		}
	}
}
}
