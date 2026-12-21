#pragma once

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <memory>
#include <span>
#include <unordered_map>
#include <utility>
#include <vector>

#include "th03/eagler_options.hpp"
#include "th03/peer_poses.hpp"
#include "th03/present/cels.hpp"
#include "th03/present/source_surface.hpp"

namespace th03::eagler_visual {
using namespace present;

// Display history is local to a Wasm instance. Its checkpoints are separate
// from simulation snapshots and never feed inputs, collisions or replays.
inline constexpr int width = graphics_width;
inline constexpr int height = graphics_height / 2;
inline constexpr std::size_t area = width * height;
enum class Kind : unsigned { background, shot, enemy, fireball, bullet, bullet16, boss };
enum class Blend { opaque, portrait, flash };
struct Pose { Point position; unsigned type; int age; };
struct Group {
	std::size_t first, end;
	int dx, dy;
	Blend blend;
	int left, right;
	int pellet_origin = -1;
};
struct Frame {
	std::shared_ptr<std::array<Index4, area>> base;
	std::vector<std::uint32_t> writes;
	std::vector<Group> groups;
	std::unordered_map<unsigned, Pose> poses;
	std::vector<unsigned> respawned;
	Page page = Page::zero;
	bool portrait = false;
	bool flash = false;
	bool moving = false;
	void clear_commands() {
		writes.clear(); groups.clear(); poses.clear(); respawned.clear();
		portrait = flash = moving = false;
	}
};
struct Checkpoint {
	Frame drawing;
	std::shared_ptr<const Frame> shown;
	bool recording = false;
	int peer_drawing = -1, peer_shown = -1;
};
inline const Raster *owner = nullptr;
inline Frame drawing;
inline std::shared_ptr<const Frame> shown;
inline std::vector<std::shared_ptr<Frame>> frame_pool;
inline bool recording = false;
inline unsigned publication = 0;
// Set only by an intermediate stock Warning sample that changes no pixels.
inline bool held_warning = false;

inline bool active(const Raster &raster, Page page) noexcept
{
	return recording && owner == &raster && drawing.page == page;
}

inline void begin(const Raster &raster)
{
	recording = false;
	peer_poses::drawing = -1;
	if(owner != &raster || (!eagler_options::smooth_motion && !eagler_options::reduced_flash)) return;
	drawing.clear_commands();
	drawing.page = raster.access_page();
	const auto pixels = raster.graphics(drawing.page);
	if(drawing.base.use_count() != 1)
		drawing.base = std::make_shared_for_overwrite<std::array<Index4, area>>();
	std::copy_n(pixels.begin(), area, drawing.base->begin());
	recording = true;
}

inline void start(const Raster &raster, bool capture = true)
{
	owner = &raster;
	peer_poses::drawing = peer_poses::shown = -1;
	shown.reset();
	drawing.clear_commands();
	recording = false;
	++publication;
	if(capture) begin(raster);
}

inline void reset()
{
	owner = nullptr;
	recording = false;
	++publication;
	shown.reset();
	drawing = {};
	frame_pool.clear();
}

inline void capture(Checkpoint &checkpoint)
{
	checkpoint.drawing = drawing;
	checkpoint.shown = shown;
	checkpoint.recording = recording;
	checkpoint.peer_drawing = peer_poses::drawing;
	checkpoint.peer_shown = peer_poses::shown;
}

inline void restore(const Raster &raster, const Checkpoint &checkpoint)
{
	owner = &raster;
	drawing = checkpoint.drawing;
	shown = checkpoint.shown;
	recording = checkpoint.recording;
	peer_poses::drawing = checkpoint.peer_drawing;
	peer_poses::shown = checkpoint.peer_shown;
}

inline void publish(const Raster &raster)
{
	if(owner != &raster) return;
	peer_poses::shown = peer_poses::drawing;
	if(recording) {
		// Keep published commands immutable while a rollback slot references
		// them, and reuse the backing vectors once the slot is released.
		shown.reset();
		auto reusable = std::find_if(frame_pool.begin(), frame_pool.end(),
			[](const auto &frame) { return frame.use_count() == 1; });
		if(reusable == frame_pool.end()) {
			frame_pool.push_back(std::make_shared<Frame>());
			reusable = frame_pool.end() - 1;
		}
		std::swap(drawing, **reusable);
		shown = *reusable;
	} else shown.reset();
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
	if(eagler_options::smooth_motion && active(raster, raster.access_page()))
		drawing.respawned.push_back(key(kind, slot));
}

class Sprite {
	Group group_{};
	bool capture_ = false;

public:
	Sprite(const Raster &raster, Kind kind, std::size_t slot, unsigned type, int age, Point position,
		bool interpolate = true)
	{
		if(!eagler_options::smooth_motion || !active(raster, raster.access_page())) return;
		const auto id = key(kind, slot);
		drawing.poses.insert_or_assign(id, Pose{position, type, age});
		const int side = position.x < width / 2 ? 0 : width / 2;
		const bool background = kind == Kind::background;
		group_ = {drawing.writes.size(), 0, 0, 0, Blend::opaque,
			background ? 0 : side, background ? width : side + width / 2};
		// Keep the same silhouette even on a spawn or a stationary tick.
		// Transfer pellets use a different, hollow native mask.
		if(kind == Kind::bullet && (type & 255U) == 1U &&
			position.x >= side && position.x + 8 <= side + width / 2 &&
			position.y >= 0 && position.y + 4 <= height) {
			group_.pellet_origin = position.y * width + position.x;
			capture_ = true;
		}
		if(!interpolate || !shown || (kind == Kind::shot &&
			std::find(drawing.respawned.begin(), drawing.respawned.end(), id) != drawing.respawned.end())) return;
		const auto previous = shown->poses.find(id);
		if(previous == shown->poses.end() || previous->second.type != type) return;
		const auto &p = previous->second;
		// A recycled slot restarts its age. Modulo wrap by one also occurs
		// on the original 8-bit timers. Fixed-age effects keep their pose.
		if(age >= 0 && (age == 0 || (age != p.age && age != ((p.age + 1) & 255)))) return;
		const int dx = p.position.x - position.x, dy = p.position.y - position.y;
		if((dx == 0 && dy == 0) || std::abs(dx) > 20 || std::abs(dy) > 12) return;
		// Skip interpolation at the hardware wrap and retain field clipping
		// on foreground sprites. The background can use the whole width.
		if(position.x < 0 || position.x >= width || p.position.x < 0 || p.position.x >= width) return;
		if(!background && (p.position.x < width / 2) != (side == 0)) return;
		group_.dx = dx;
		group_.dy = dy;
		capture_ = true;
	}

	explicit Sprite(const Raster &raster, Blend blend = Blend::portrait)
	{
		if(blend == Blend::opaque || !eagler_options::reduced_flash || !active(raster, raster.access_page())) return;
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
		drawing.flash |= group_.blend == Blend::flash;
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
// Most native rows are doubled. Only smooth pellets need independent
// coverage for the two output scanlines. Keep both in draw order.
struct Scanlines {
	Color upper, lower;
	void fill(Color color) { upper = lower = color; }
	Color at(int y) const { return y & 1 ? lower : upper; }
};
inline std::array<Scanlines, area> plate;
inline std::array<Scanlines, area> flash_backdrop;
inline std::array<Sample, area> coverage;
inline std::vector<std::size_t> touched;

inline int floor256(int value) noexcept
{
	return (value >= 0 ? value : value - 255) / 256;
}

// Blit an object's translated pixel mask as a single source-over operation.
// The mask samples coverage, so it never blends two complete game frames.
inline void move(const Frame &frame, const Group &group, int sx, int sy,
	const std::array<Color, 16> &palette)
{
	const int dx = floor256(sx), dy = floor256(sy);
	const int fx = sx - dx * 256, fy = sy - dy * 256;
	for(auto i = group.first; i < group.end; ++i) {
		const auto op = frame.writes[i];
		const auto offset = static_cast<int>(op >> 4);
		const auto color = palette[op & 15];
		const int x = offset % width, y = offset / width + dy;
		// The original sprite can occasionally have a pixel outside the play
		// field (source hardware wrapping); don't move that pixel across it.
		if(x < group.left || x >= group.right) { plate[static_cast<std::size_t>(offset)].fill(color); continue; }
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
		const auto over = [&](Color base) {
			return Color{(c.r + keep * base.r + 32768) >> 16, (c.g + keep * base.g + 32768) >> 16,
				(c.b + keep * base.b + 32768) >> 16};
		};
		dst = {over(dst.upper), over(dst.lower)};
		coverage[p] = {};
	}
	touched.clear();
}

// TH04's radial filter, evaluated in display pixels. The TH03 mask is
// 4+8+8+4 dots with doubled scanlines, so its displayed area is 48.
inline void draw_pellet(const Group &group, int phase, Color color)
{
	const float shift = static_cast<float>(256 - phase) / 256.0f;
	const float cx = static_cast<float>(group.pellet_origin % width + 4) + static_cast<float>(group.dx) * shift;
	const float cy = static_cast<float>((group.pellet_origin / width + 2) * 2) + static_cast<float>(2 * group.dy) * shift;
	const int left = std::max(group.left, static_cast<int>(cx) - 5);
	const int right = std::min(group.right, static_cast<int>(cx) + 6);
	const int top = std::max(0, static_cast<int>(cy) - 5);
	const int bottom = std::min(height * 2, static_cast<int>(cy) + 6);
	for(int y = top; y < bottom; ++y) {
		const float dy = static_cast<float>(y) + 0.5f - cy;
		for(int x = left; x < right; ++x) {
			const float dx = static_cast<float>(x) + 0.5f - cx;
			const float d = 48.0f / 3.14159265f - (dx * dx + dy * dy);
			if(d <= -9.0f) continue;
			const float t = std::min(1.0f, (d + 9.0f) / 18.0f);
			const int a = static_cast<int>(256.0f * t * t * (3.0f - 2.0f * t) + 0.5f);
			auto &pair = plate[static_cast<std::size_t>((y / 2) * width + x)];
			auto &dst = y & 1 ? pair.lower : pair.upper;
			const auto over = [a](int base, int src) { return (base * (256 - a) + src * a + 128) >> 8; };
			dst = {over(dst.r, color.r), over(dst.g, color.g), over(dst.b, color.b)};
		}
	}
}

inline constexpr int flash_opacity = 2; // tenths

inline Color mix(Color base, Color effect, int opacity) noexcept
{
	const int keep = 10 - opacity;
	return {(base.r * keep + effect.r * opacity + 5) / 10,
		(base.g * keep + effect.g * opacity + 5) / 10,
		(base.b * keep + effect.b * opacity + 5) / 10};
}

inline Color rgb(assets::Rgb4 color) noexcept
{
	return {17 * color.r, 17 * color.g, 17 * color.b};
}

inline std::array<Color, 16> rgb(const assets::Palette16Rgb4 &source)
{
	std::array<Color, 16> palette;
	for(std::size_t i = 0; i < palette.size(); ++i) {
		palette[i] = rgb(source.colors[i]);
	}
	return palette;
}

inline void render_palette(const SourceSurface &surface, std::span<std::byte> output,
	const std::array<Color, 16> &palette)
{
	for(std::size_t i = 0; i < surface.pixels.size(); ++i) {
		if(surface.pixels[i].layer != ComposedPixelLayer::graphics) continue;
		const auto color = palette[surface.pixels[i].value];
		output[i * 4] = static_cast<std::byte>(color.r);
		output[i * 4 + 1] = static_cast<std::byte>(color.g);
		output[i * 4 + 2] = static_cast<std::byte>(color.b);
	}
}

inline void compose_plate(const Frame &frame, const std::array<Color, 16> &palette,
	bool smooth, int phase, bool include_flash)
{
	for(std::size_t i = 0; i < area; ++i) plate[i].fill(palette[(*frame.base)[i]]);
	const auto draw = [&](std::size_t first, std::size_t end, bool translucent) {
		for(auto i = first; i < end; ++i) {
			const auto op = frame.writes[i];
			const auto color = palette[op & 15];
			auto &dst = plate[op >> 4];
			if(translucent) dst = {mix(dst.upper, color, 8), mix(dst.lower, color, 8)};
			else dst.fill(color);
		}
	};
	std::size_t at = 0;
	for(const auto &group : frame.groups) {
		draw(at, group.first, false);
		if(group.blend != Blend::flash || include_flash) {
			if(smooth && group.pellet_origin >= 0)
				draw_pellet(group, phase, palette[frame.writes[group.first] & 15]);
			else if(smooth && group.blend == Blend::opaque)
				move(frame, group, group.dx * (256 - phase), group.dy * (256 - phase), palette);
			else draw(group.first, group.end, group.blend == Blend::portrait);
		}
		at = group.end;
	}
	draw(at, frame.writes.size(), false);
}

inline void render(const SourceSurface &surface, std::span<std::byte> output, int phase)
{
	const bool reduced = eagler_options::reduced_flash;
	if(surface.eagler_selection && reduced) {
		// Compare the palette actually shown, not the tone queued for the next
		// VBlank. Leave the dark fade when exiting selection untouched.
		auto palette = rgb(surface.graphics_palette);
		const auto normal = rgb(surface.reduced_flash_palette);
		bool lit = false;
		for(std::size_t i = 0; i < palette.size(); ++i) {
			const auto base = normal[i], effect = palette[i];
			if(effect.r <= base.r && effect.g <= base.g && effect.b <= base.b) continue;
			palette[i] = mix(base, effect, flash_opacity);
			lit = true;
		}
		if(lit) render_palette(surface, output, palette);
		return;
	}
	const auto *raster = surface.eagler_raster;
	const bool playfield = raster && owner == raster && surface.raster_mode == RasterMode::zoomed_200_upper;
	const Frame *frame = playfield && shown && shown->page == surface.shown_page ? shown.get() : nullptr;
	if(!frame && playfield && active(*raster, surface.shown_page) && (drawing.portrait || drawing.flash)) frame = &drawing;
	const bool smooth = frame && phase < 256 && frame == shown.get() && frame->moving && eagler_options::smooth_motion;
	const bool bright_tone = reduced && !surface.reduced_flash_applied && surface.palette_tone > 100;
	const bool flash_palette = reduced && (surface.eagler_flash_backdrop || bright_tone);
	const bool flash = reduced && (flash_palette || (frame && frame->flash));
	if(!smooth && !flash && !(frame && frame->portrait)) return;
	if(!smooth && frame && !frame->flash && !frame->portrait) frame = nullptr;
	auto palette = rgb(surface.graphics_palette);
	const auto backdrop = surface.eagler_flash_backdrop ? rgb(*surface.eagler_flash_backdrop) :
		bright_tone ? rgb(surface.reduced_flash_palette) : palette;
	for(std::size_t i = 0; i < surface.eagler_bomb_opening.size(); ++i) {
		if(!surface.eagler_bomb_opening[i]) continue;
		const auto color = surface.graphics_palette.colors[i];
		const int keep = std::clamp(std::min({color.r, color.g, color.b}) - 11, 0, 4);
		const auto soften = [keep](int lit, int base) { return (lit * (8 - keep) + base * keep + 4) / 8; };
		palette[i] = {soften(palette[i].r, backdrop[i].r), soften(palette[i].g, backdrop[i].g),
			soften(palette[i].b, backdrop[i].b)};
	}
	if(!playfield) {
		if(flash_palette) {
			auto colors = palette;
			for(std::size_t i = 0; i < colors.size(); ++i)
				colors[i] = mix(backdrop[i], palette[i], flash_opacity);
			render_palette(surface, output, colors);
		}
		return;
	}
	if(frame) {
		// Composite all flash draws and palette changes together. Overlapping
		// flashes never stack opacity, and later foreground writes stay on top.
		if(flash) {
			compose_plate(*frame, backdrop, smooth, phase, false);
			flash_backdrop = plate;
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
			const auto fx = frame ? plate[raw + column].at(y) : palette[index];
			const auto composed = flash ?
				mix(frame ? flash_backdrop[raw + column].at(y) : backdrop[index], fx, flash_opacity) : fx;
			output[i * 4] = static_cast<std::byte>(composed.r);
			output[i * 4 + 1] = static_cast<std::byte>(composed.g);
			output[i * 4 + 2] = static_cast<std::byte>(composed.b);
		}
	}
}
}
