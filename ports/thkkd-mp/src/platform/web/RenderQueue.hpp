#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <vector>

namespace kaikeidou {

struct GraphMeta {
    std::uint32_t tex_id = 0;
    float width = 0.0f;
    float height = 0.0f;
    float u0 = 0.0f;
    float v0 = 0.0f;
    float du = 1.0f;
    float dv = 1.0f;
    std::uint8_t has_alpha = 1;
    std::uint8_t is_video = 0;
    std::uint8_t valid = 0;
};

// 52 bytes per instanced quad / SDF circle / line / box.
struct RenderInstance {
    float x, y;
    float w, h;
    float angle;
    float u0, v0, du, dv;
    std::uint32_t rgba;
    std::uint32_t meta; // bit 0 = opaque, bits 1..3 = kind (0=sprite, 1=box, 2=circleFill, 3=circleStroke)
    float dx, dy;
};
static_assert(sizeof(RenderInstance) == 52, "RenderInstance size");

// 40 bytes per vertex for ModiGraph / Triangle / Polygon3D.
struct FreeVertex {
    float x, y;
    float w, nz;
    float u, v;
    std::uint32_t rgba;
    std::uint32_t meta; // bit 0 = opaque, bits 1..3 = kind (0=textured, 1=solid)
    float dx, dy;
};
static_assert(sizeof(FreeVertex) == 40, "FreeVertex size");

// 52 bytes per text command interleaved in exact layer order.
struct TextCmd {
    std::int32_t x, y;
    std::uint32_t rgba;
    std::uint32_t edge_rgba;
    std::uint32_t font;
    std::uint32_t text_off;
    std::uint32_t text_len;
    std::uint32_t flags; // bit 0: vertical, bits 1..7: blend_mode
    std::int16_t area_x1, area_y1, area_x2, area_y2;
    float dx, dy;
    std::int32_t default_size;
};
static_assert(sizeof(TextCmd) == 52, "TextCmd size");

// 28 bytes per batch.
struct RenderBatch {
    std::uint32_t kind;    // 0 = instanced quads, 1 = free triangles, 2 = text cmd
    std::uint32_t tex_id;  // 1 = white texture, >=2 = user texture
    std::uint32_t blend;   // 0/1 = alpha, 2 = add, 3 = reverse_sub, 4 = mul
    std::uint32_t area_xy; // sx | (sy << 16) in GL coords
    std::uint32_t area_wh; // sw | (sh << 16)
    std::uint32_t first;
    std::uint32_t count;
};
static_assert(sizeof(RenderBatch) == 28, "RenderBatch size");

struct RenderFrameHeader {
    std::uint32_t batch_count = 0;
    std::uint32_t instance_count = 0;
    std::uint32_t free_vertex_count = 0;
    std::uint32_t text_cmd_count = 0;
    std::uint32_t text_bytes = 0;
    std::uint32_t batches_ptr = 0;
    std::uint32_t instances_ptr = 0;
    std::uint32_t free_verts_ptr = 0;
    std::uint32_t text_cmds_ptr = 0;
    std::uint32_t text_arena_ptr = 0;
    std::uint32_t fps_shown = 0;
    std::uint32_t frame_serial = 0;
    std::uint32_t high_refresh = 1;
};

class RenderQueue {
public:
    static constexpr std::uint32_t kWhiteTexId = 1;
    enum InstanceKind : std::uint32_t {
        KIND_SPRITE = 0,
        KIND_SOLID = 1,
        KIND_CIRCLE_FILL = 2,
        KIND_CIRCLE_STROKE = 3,
    };
    enum BatchKind : std::uint32_t {
        BATCH_INSTANCES = 0,
        BATCH_FREE_TRIS = 1,
        BATCH_TEXT = 2,
    };

    struct SavedState {
        int mode, alpha;
        std::uint8_t br, bg, bb;
        int x1, y1, x2, y2;
        float seat_alpha;
    };

    RenderFrameHeader header{};
    std::vector<GraphMeta> graphs{256};
    std::vector<RenderInstance> instances;
    std::vector<FreeVertex> free_verts;
    std::vector<TextCmd> text_cmds;
    std::vector<char> text_arena;
    std::vector<RenderBatch> batches;

    int mode = 0;
    int alpha = 255;
    int default_font_size = 16;
    std::uint8_t bright_r = 255, bright_g = 255, bright_b = 255;
    int area_x1 = 0, area_y1 = 0, area_x2 = 640, area_y2 = 480;
    std::uint32_t packed_area_xy = 0;
    std::uint32_t packed_area_wh = 640u | (480u << 16);
    float motion_dx = 0.0f, motion_dy = 0.0f;
    float seat_alpha = 1.0f;
    bool has_viewport = false;
    std::array<float, 16> viewport{{320,0,0,0, 0,-240,0,0, 0,0,1,0, 320,240,0,1}};

    // Multiplayer HUD assets & overlay state
    std::uint32_t hud_bg_handle = 0;
    std::uint32_t frame03_tex_id = 0;
    std::uint32_t star_life_handle = 0;
    std::uint32_t star_bomb_handle = 0;
    std::uint32_t mp_label_font = 0xfffffffeu;
    std::uint32_t mp_title_font = 0xfffffffdu;
    bool mp_view_active = false;
    bool mp_hud_drawing = false;

    RenderQueue() {
        instances.reserve(4096);
        batches.reserve(128);
        free_verts.reserve(256);
        text_cmds.reserve(64);
        text_arena.reserve(2048);
        sync_header();
    }

    SavedState save_state() const noexcept {
        return {mode, alpha, bright_r, bright_g, bright_b, area_x1, area_y1, area_x2, area_y2, seat_alpha};
    }

    void restore_state(const SavedState& s) noexcept {
        mode = s.mode;
        alpha = s.alpha;
        bright_r = s.br; bright_g = s.bg; bright_b = s.bb;
        set_area(s.x1, s.y1, s.x2, s.y2);
        seat_alpha = s.seat_alpha;
    }

    void set_graph_meta(std::uint32_t handle, std::uint32_t tex_id, float w, float h,
                        float u0, float v0, float du, float dv,
                        std::uint8_t has_alpha, std::uint8_t is_video) {
        if (handle >= graphs.size()) graphs.resize(handle + 64);
        auto& g = graphs[handle];
        g.tex_id = tex_id;
        g.width = w;
        g.height = h;
        g.u0 = u0;
        g.v0 = v0;
        g.du = du;
        g.dv = dv;
        g.has_alpha = has_alpha;
        g.is_video = is_video;
        g.valid = tex_id != 0 ? 1 : 0;
    }

    void remove_graph_meta(std::uint32_t handle) {
        if (handle < graphs.size()) graphs[handle] = GraphMeta{};
    }

    void clear_graphs() {
        std::fill(graphs.begin(), graphs.end(), GraphMeta{});
        has_viewport = false;
        default_font_size = 16;
        viewport = {{320,0,0,0, 0,-240,0,0, 0,0,1,0, 320,240,0,1}};
        hud_bg_handle = 0;
        frame03_tex_id = 0;
        star_life_handle = 0;
        star_bomb_handle = 0;
        mp_view_active = false;
        mp_hud_drawing = false;
    }

    void set_default_font_size(int sz) noexcept {
        default_font_size = sz > 0 ? sz : 1;
    }

    void begin_frame() {
        instances.clear();
        free_verts.clear();
        text_cmds.clear();
        text_arena.clear();
        batches.clear();
        mode = 0;
        alpha = 255;
        bright_r = bright_g = bright_b = 255;
        set_area(0, 0, 640, 480);
        motion_dx = 0.0f;
        motion_dy = 0.0f;
        seat_alpha = 1.0f;
        mp_hud_drawing = false;
        header.fps_shown = 0;
    }

    void end_frame() {
        ++header.frame_serial;
        sync_header();
    }

    void sync_header() {
        header.batch_count = static_cast<std::uint32_t>(batches.size());
        header.instance_count = static_cast<std::uint32_t>(instances.size());
        header.free_vertex_count = static_cast<std::uint32_t>(free_verts.size());
        header.text_cmd_count = static_cast<std::uint32_t>(text_cmds.size());
        header.text_bytes = static_cast<std::uint32_t>(text_arena.size());
        header.batches_ptr = static_cast<std::uint32_t>(reinterpret_cast<std::uintptr_t>(batches.data()));
        header.instances_ptr = static_cast<std::uint32_t>(reinterpret_cast<std::uintptr_t>(instances.data()));
        header.free_verts_ptr = static_cast<std::uint32_t>(reinterpret_cast<std::uintptr_t>(free_verts.data()));
        header.text_cmds_ptr = static_cast<std::uint32_t>(reinterpret_cast<std::uintptr_t>(text_cmds.data()));
        header.text_arena_ptr = static_cast<std::uint32_t>(reinterpret_cast<std::uintptr_t>(text_arena.data()));
    }

    void set_motion(float dx, float dy) noexcept { motion_dx = dx; motion_dy = dy; }
    void clear_motion() noexcept { motion_dx = 0.0f; motion_dy = 0.0f; }

    void set_blend(int m, int param) noexcept {
        mode = m;
        alpha = param < 0 ? 0 : (param > 255 ? 255 : param);
    }

    void set_bright(int r, int g, int b) noexcept {
        bright_r = static_cast<std::uint8_t>(r < 0 ? 0 : (r > 255 ? 255 : r));
        bright_g = static_cast<std::uint8_t>(g < 0 ? 0 : (g > 255 ? 255 : g));
        bright_b = static_cast<std::uint8_t>(b < 0 ? 0 : (b > 255 ? 255 : b));
    }

    void set_area(int x1, int y1, int x2, int y2) noexcept {
        area_x1 = x1; area_y1 = y1; area_x2 = x2; area_y2 = y2;
        const std::uint32_t sx = static_cast<std::uint32_t>(std::max(0, x1));
        const std::uint32_t sy = static_cast<std::uint32_t>(std::max(0, 480 - y2));
        const std::uint32_t sw = static_cast<std::uint32_t>(std::max(0, x2 - x1));
        const std::uint32_t sh = static_cast<std::uint32_t>(std::max(0, y2 - y1));
        packed_area_xy = (sx & 0xffffu) | ((sy & 0xffffu) << 16);
        packed_area_wh = (sw & 0xffffu) | ((sh & 0xffffu) << 16);
    }

    void set_viewport(const float* m16) noexcept {
        for (int i = 0; i < 16; ++i) viewport[i] = m16[i];
        has_viewport = true;
    }

    std::uint32_t scaled_alpha(std::uint32_t a) const noexcept {
        if (seat_alpha < 0.999f) {
            return static_cast<std::uint32_t>(static_cast<float>(a) * seat_alpha + 0.5f);
        }
        return a;
    }

    std::uint32_t current_rgba(std::uint32_t color_rgb = 0xffffffu) const noexcept {
        const std::uint32_t r = (static_cast<std::uint32_t>(bright_r) * ((color_rgb >> 16) & 255u) + 127u) / 255u;
        const std::uint32_t g = (static_cast<std::uint32_t>(bright_g) * ((color_rgb >> 8) & 255u) + 127u) / 255u;
        const std::uint32_t b = (static_cast<std::uint32_t>(bright_b) * (color_rgb & 255u) + 127u) / 255u;
        const std::uint32_t a = scaled_alpha((mode == 0) ? 255u : static_cast<std::uint32_t>(alpha));
        return r | (g << 8) | (b << 16) | (a << 24);
    }

    std::uint32_t white_tint_rgba() const noexcept {
        const std::uint32_t a = scaled_alpha((mode == 0) ? 255u : static_cast<std::uint32_t>(alpha));
        return static_cast<std::uint32_t>(bright_r)
             | (static_cast<std::uint32_t>(bright_g) << 8)
             | (static_cast<std::uint32_t>(bright_b) << 16)
             | (a << 24);
    }

    bool compute_transparent(const GraphMeta& g, int requested) const noexcept {
        return requested != 0 || (g.has_alpha != 0 && (mode == 1 || mode == 2 || mode == 3));
    }

    void push_instance(std::uint32_t tex_id, const RenderInstance& inst) {
        if (mp_view_active && !mp_hud_drawing) {
            const float half_w = std::abs(inst.w) * 0.5f;
            const float half_h = std::abs(inst.h) * 0.5f;
            if ((inst.x - half_w) >= 415.5f && (inst.y - half_h) >= 85.5f && (inst.y + half_h) <= 464.5f) {
                return;
            }
        }
        const std::uint32_t idx = static_cast<std::uint32_t>(instances.size());
        instances.push_back(inst);
        const std::uint32_t bm = static_cast<std::uint32_t>(mode);
        if (!batches.empty()) {
            auto& back = batches.back();
            if (back.kind == BATCH_INSTANCES && back.tex_id == tex_id && back.blend == bm &&
                back.area_xy == packed_area_xy && back.area_wh == packed_area_wh) {
                ++back.count;
                return;
            }
        }
        batches.push_back({BATCH_INSTANCES, tex_id, bm, packed_area_xy, packed_area_wh, idx, 1});
    }

    void push_free_tri(std::uint32_t tex_id, const FreeVertex& v0, const FreeVertex& v1, const FreeVertex& v2) {
        const std::uint32_t idx = static_cast<std::uint32_t>(free_verts.size());
        free_verts.push_back(v0);
        free_verts.push_back(v1);
        free_verts.push_back(v2);
        const std::uint32_t bm = static_cast<std::uint32_t>(mode);
        if (!batches.empty()) {
            auto& back = batches.back();
            if (back.kind == BATCH_FREE_TRIS && back.tex_id == tex_id && back.blend == bm &&
                back.area_xy == packed_area_xy && back.area_wh == packed_area_wh) {
                back.count += 3;
                return;
            }
        }
        batches.push_back({BATCH_FREE_TRIS, tex_id, bm, packed_area_xy, packed_area_wh, idx, 3});
    }

    const GraphMeta* lookup_graph(std::uint32_t handle) const noexcept {
        if (handle >= graphs.size()) return nullptr;
        const auto& g = graphs[handle];
        return g.valid ? &g : nullptr;
    }

    void draw_graph(int x, int y, std::uint32_t handle, int trans) {
        const GraphMeta* g = lookup_graph(handle);
        if (!g) return;
        if (mp_view_active && hud_bg_handle && frame03_tex_id && g->tex_id == frame03_tex_id) {
            if (const GraphMeta* bg = lookup_graph(hud_bg_handle)) {
                RenderInstance inst{};
                inst.x = 528.0f;
                inst.y = 240.0f;
                inst.w = 224.0f;
                inst.h = 480.0f;
                inst.angle = 0.0f;
                inst.u0 = bg->u0; inst.v0 = bg->v0; inst.du = bg->du; inst.dv = bg->dv;
                inst.rgba = white_tint_rgba();
                inst.meta = 1u | (KIND_SPRITE << 1);
                inst.dx = motion_dx; inst.dy = motion_dy;
                push_instance(bg->tex_id, inst);
                draw_string(440, 50, "Score", 5, 0xf0f0f0u, mp_title_font, 0u, 0u);
                return;
            }
        }
        const std::uint32_t opaque = compute_transparent(*g, trans) ? 0u : 1u;
        RenderInstance inst{};
        inst.x = static_cast<float>(x) + g->width * 0.5f;
        inst.y = static_cast<float>(y) + g->height * 0.5f;
        inst.w = g->width;
        inst.h = g->height;
        inst.angle = 0.0f;
        inst.u0 = g->u0; inst.v0 = g->v0; inst.du = g->du; inst.dv = g->dv;
        inst.rgba = white_tint_rgba();
        inst.meta = opaque | (KIND_SPRITE << 1);
        inst.dx = motion_dx; inst.dy = motion_dy;
        push_instance(g->tex_id, inst);
    }

    void draw_rota_graph_f(float x, float y, double scale, double angle, std::uint32_t handle, int trans, int turn) {
        const GraphMeta* g = lookup_graph(handle);
        if (!g || !std::isfinite(scale) || !std::isfinite(angle) || scale == 0.0) return;
        const std::uint32_t opaque = compute_transparent(*g, trans) ? 0u : 1u;
        const float sc = static_cast<float>(scale);
        RenderInstance inst{};
        inst.x = x;
        inst.y = y;
        inst.w = g->width * sc;
        inst.h = g->height * sc;
        inst.angle = static_cast<float>(angle);
        if (turn) {
            inst.u0 = g->u0 + g->du;
            inst.du = -g->du;
        } else {
            inst.u0 = g->u0;
            inst.du = g->du;
        }
        inst.v0 = g->v0;
        inst.dv = g->dv;
        inst.rgba = white_tint_rgba();
        inst.meta = opaque | (KIND_SPRITE << 1);
        inst.dx = motion_dx; inst.dy = motion_dy;
        push_instance(g->tex_id, inst);
    }

    void draw_rota_graph(int x, int y, double scale, double angle, std::uint32_t handle, int trans, int turn) {
        draw_rota_graph_f(static_cast<float>(x), static_cast<float>(y), scale, angle, handle, trans, turn);
    }

    void draw_modi_graph_f(float x1, float y1, float x2, float y2,
                           float x3, float y3, float x4, float y4,
                           std::uint32_t handle, int trans) {
        const GraphMeta* g = lookup_graph(handle);
        if (!g) return;
        const std::uint32_t opaque = compute_transparent(*g, trans) ? 0u : 1u;
        const std::uint32_t rgba = white_tint_rgba();
        if (y1 == y2 && x1 == x4 && x2 == x3 && y3 == y4) {
            RenderInstance inst{};
            inst.x = (x1 + x2) * 0.5f;
            inst.y = (y1 + y3) * 0.5f;
            inst.w = x2 - x1;
            inst.h = y3 - y1;
            inst.angle = 0.0f;
            inst.u0 = g->u0; inst.v0 = g->v0; inst.du = g->du; inst.dv = g->dv;
            inst.rgba = rgba;
            inst.meta = opaque | (KIND_SPRITE << 1);
            inst.dx = motion_dx; inst.dy = motion_dy;
            push_instance(g->tex_id, inst);
            return;
        }
        const float u0 = g->u0, v0 = g->v0, u1 = g->u0 + g->du, v1 = g->v0 + g->dv;
        FreeVertex p0{x1, y1, 1.0f, 0.5f, u0, v0, rgba, opaque, motion_dx, motion_dy};
        FreeVertex p1{x2, y2, 1.0f, 0.5f, u1, v0, rgba, opaque, motion_dx, motion_dy};
        FreeVertex p2{x3, y3, 1.0f, 0.5f, u1, v1, rgba, opaque, motion_dx, motion_dy};
        FreeVertex p3{x4, y4, 1.0f, 0.5f, u0, v1, rgba, opaque, motion_dx, motion_dy};
        push_free_tri(g->tex_id, p0, p1, p2);
        push_free_tri(g->tex_id, p0, p2, p3);
    }

    void draw_line(int x1, int y1, int x2, int y2, std::uint32_t color_rgb, int thickness = 1) {
        const float dx = static_cast<float>(x2 - x1);
        const float dy = static_cast<float>(y2 - y1);
        const float len = std::hypot(dx, dy);
        if (len <= 0.0f) return;
        const float w_th = static_cast<float>(thickness > 0 ? thickness : 1);
        RenderInstance inst{};
        inst.x = static_cast<float>(x1 + x2) * 0.5f;
        inst.y = static_cast<float>(y1 + y2) * 0.5f;
        inst.w = len;
        inst.h = w_th;
        inst.angle = std::atan2(dy, dx);
        inst.u0 = 0.0f; inst.v0 = 0.0f; inst.du = 1.0f; inst.dv = 1.0f;
        inst.rgba = current_rgba(color_rgb);
        inst.meta = (KIND_SOLID << 1);
        inst.dx = motion_dx; inst.dy = motion_dy;
        push_instance(kWhiteTexId, inst);
    }

    void draw_box(int x1, int y1, int x2, int y2, std::uint32_t color_rgb, int fill = 1) {
        if (!fill) {
            draw_line(x1, y1, x2, y1, color_rgb, 1);
            draw_line(x2, y1, x2, y2, color_rgb, 1);
            draw_line(x2, y2, x1, y2, color_rgb, 1);
            draw_line(x1, y2, x1, y1, color_rgb, 1);
            return;
        }
        RenderInstance inst{};
        inst.x = static_cast<float>(x1 + x2) * 0.5f;
        inst.y = static_cast<float>(y1 + y2) * 0.5f;
        inst.w = static_cast<float>(x2 - x1);
        inst.h = static_cast<float>(y2 - y1);
        inst.angle = 0.0f;
        inst.u0 = 0.0f; inst.v0 = 0.0f; inst.du = 1.0f; inst.dv = 1.0f;
        inst.rgba = current_rgba(color_rgb);
        inst.meta = (KIND_SOLID << 1);
        inst.dx = motion_dx; inst.dy = motion_dy;
        push_instance(kWhiteTexId, inst);
    }

    void draw_pixel(int x, int y, std::uint32_t color_rgb) {
        draw_box(x, y, x + 1, y + 1, color_rgb, 1);
    }

    void draw_circle(int x, int y, int r, std::uint32_t color_rgb, int fill = 1) {
        if (r < 0) return;
        const float fr = static_cast<float>(r) + 1.0f;
        RenderInstance inst{};
        inst.x = static_cast<float>(x);
        inst.y = static_cast<float>(y);
        inst.w = fr * 2.0f;
        inst.h = fr * 2.0f;
        inst.angle = static_cast<float>(r);
        inst.u0 = 0.0f; inst.v0 = 0.0f; inst.du = 1.0f; inst.dv = 1.0f;
        inst.rgba = current_rgba(color_rgb);
        inst.meta = ((fill ? KIND_CIRCLE_FILL : KIND_CIRCLE_STROKE) << 1);
        inst.dx = motion_dx; inst.dy = motion_dy;
        push_instance(kWhiteTexId, inst);
    }

    void draw_circle_rgba(int x, int y, int r, std::uint32_t rgba, int fill = 1) {
        if (r < 0) return;
        const float fr = static_cast<float>(r) + 1.0f;
        RenderInstance inst{};
        inst.x = static_cast<float>(x);
        inst.y = static_cast<float>(y);
        inst.w = fr * 2.0f;
        inst.h = fr * 2.0f;
        inst.angle = static_cast<float>(r);
        inst.u0 = 0.0f; inst.v0 = 0.0f; inst.du = 1.0f; inst.dv = 1.0f;
        inst.rgba = rgba;
        inst.meta = ((fill ? KIND_CIRCLE_FILL : KIND_CIRCLE_STROKE) << 1);
        inst.dx = motion_dx; inst.dy = motion_dy;
        push_instance(kWhiteTexId, inst);
    }

    void draw_triangle(int x1, int y1, int x2, int y2, int x3, int y3, std::uint32_t color_rgb, int fill) {
        if (!fill) {
            draw_line(x1, y1, x2, y2, color_rgb, 1);
            draw_line(x2, y2, x3, y3, color_rgb, 1);
            draw_line(x3, y3, x1, y1, color_rgb, 1);
            return;
        }
        const std::uint32_t rgba = current_rgba(color_rgb);
        FreeVertex v0{static_cast<float>(x1), static_cast<float>(y1), 1.0f, 0.5f, 0.0f, 0.0f, rgba, 0u, motion_dx, motion_dy};
        FreeVertex v1{static_cast<float>(x2), static_cast<float>(y2), 1.0f, 0.5f, 0.0f, 0.0f, rgba, 0u, motion_dx, motion_dy};
        FreeVertex v2{static_cast<float>(x3), static_cast<float>(y3), 1.0f, 0.5f, 0.0f, 0.0f, rgba, 0u, motion_dx, motion_dy};
        push_free_tri(kWhiteTexId, v0, v1, v2);
    }

    void draw_polygon_3d(const std::uint8_t* verts, std::uint32_t tri_count, std::uint32_t handle, int trans) {
        const GraphMeta* g = lookup_graph(handle);
        if (!g || !verts || tri_count == 0) return;
        const std::uint32_t opaque = compute_transparent(*g, trans) ? 0u : 1u;
        const std::uint32_t base_a = scaled_alpha((mode == 0) ? 255u : static_cast<std::uint32_t>(alpha));
        auto load_f32 = [](const std::uint8_t* p) {
            float v; std::memcpy(&v, p, 4); return v;
        };
        auto load_u32 = [](const std::uint8_t* p) {
            std::uint32_t v; std::memcpy(&v, p, 4); return v;
        };
        const float* m = viewport.data();
        for (std::uint32_t i = 0; i < tri_count; ++i) {
            FreeVertex tv[3]{};
            for (int j = 0; j < 3; ++j) {
                const std::uint8_t* vp = verts + (i * 3u + static_cast<std::uint32_t>(j)) * 24u;
                const float vx = load_f32(vp + 0), vy = load_f32(vp + 4), vz = load_f32(vp + 8);
                const std::uint32_t col = load_u32(vp + 12);
                const float tu = load_f32(vp + 16), tv_coord = load_f32(vp + 20);
                const float w = vz + 415.69219970703125f;
                const float nx = (vx - 320.0f) * 1.299038052558899f / w;
                const float ny = (vy - 240.0f) * 1.7320507764816284f / w;
                const float nz = (w * 1.00204f - 41.654f) / w;
                const float sx = nx * m[0] + ny * m[4] + nz * m[8] + m[12];
                const float sy = nx * m[1] + ny * m[5] + nz * m[9] + m[13];
                const std::uint32_t r = (static_cast<std::uint32_t>(bright_r) * ((col >> 16) & 255u) + 127u) / 255u;
                const std::uint32_t gr = (static_cast<std::uint32_t>(bright_g) * ((col >> 8) & 255u) + 127u) / 255u;
                const std::uint32_t b = (static_cast<std::uint32_t>(bright_b) * (col & 255u) + 127u) / 255u;
                const std::uint32_t a = (base_a * ((col >> 24) & 255u) + 127u) / 255u;
                tv[j] = FreeVertex{
                    sx, sy, w, nz,
                    g->u0 + tu * g->du, g->v0 + tv_coord * g->dv,
                    r | (gr << 8) | (b << 16) | (a << 24),
                    opaque,
                    motion_dx, motion_dy
                };
            }
            push_free_tri(g->tex_id, tv[0], tv[1], tv[2]);
        }
    }

    static bool is_fps_text(int x, int y, const char* str, std::size_t len) noexcept {
        if (x != 572 || y != 465 || len < 4) return false;
        const char* p = str + len - 3;
        return (p[0] == 'F' || p[0] == 'f') && (p[1] == 'P' || p[1] == 'p') && (p[2] == 'S' || p[2] == 's');
    }

    void draw_string(int x, int y, const char* str, std::size_t len, std::uint32_t color_rgb,
                     std::uint32_t font, std::uint32_t edge_rgb, std::uint32_t vertical, bool is_utf8 = false) {
        if (!str || len == 0) return;
        if (is_fps_text(x, y, str, len)) {
            header.fps_shown = 1;
            return;
        }
        if (mp_view_active && !mp_hud_drawing && x >= 416 && y >= 86 && y < 464) {
            return;
        }
        const std::uint32_t off = static_cast<std::uint32_t>(text_arena.size());
        text_arena.insert(text_arena.end(), str, str + len);
        const std::uint32_t cmd_idx = static_cast<std::uint32_t>(text_cmds.size());
        const std::uint32_t rgba = current_rgba(color_rgb);
        const std::uint32_t edge_rgba = current_rgba(edge_rgb);
        text_cmds.push_back({
            x, y, rgba, edge_rgba, font, off, static_cast<std::uint32_t>(len),
            (vertical ? 1u : 0u) | (static_cast<std::uint32_t>(mode) << 1) | (is_utf8 ? 256u : 0u),
            static_cast<std::int16_t>(area_x1), static_cast<std::int16_t>(area_y1),
            static_cast<std::int16_t>(area_x2), static_cast<std::int16_t>(area_y2),
            motion_dx, motion_dy, default_font_size
        });
        batches.push_back({BATCH_TEXT, 0u, static_cast<std::uint32_t>(mode), packed_area_xy, packed_area_wh, cmd_idx, 1u});
    }
};

} // namespace kaikeidou
