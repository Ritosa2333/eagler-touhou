#include "GraphicsDevice.hpp"

#include <SDL3/SDL.h>
#include <algorithm>
#include <cstring>

namespace th16::sdl {

namespace {
constexpr u32 kLogicalWidth = 640;
constexpr u32 kLogicalHeight = 480;
}

touhou::sdl::Surface GraphicsDevice::resolve(void* owner, u32 id) {
    auto& device = *static_cast<GraphicsDevice*>(owner);
    auto it = device.textures.find(id);
    if (it == device.textures.end()) return {};
    auto& t = it->second;
    const u32 bytes_per_pixel = t.format == touhou::graphics::PixelFormat::Argb4444 ? 2 : 4;
    return {id, t.width, t.height, t.format, t.width * bytes_per_pixel, t.pixels.empty() ? nullptr : t.pixels.data(),
            u32(t.pixels.size()), t.revision, t.renderScale};
}

bool GraphicsDevice::initialize(u32 render_scale) {
    using namespace touhou::graphics;
    const bool reuse = touhou::sdl::current() == &backend;
    if (reuse) {
        backend.discard();
        for (const auto& entry : textures) backend.release(entry.first);
        backend.state = {};
        backend.stats = {};
        resources.clear();
        textures.clear();
        recent_resource_ = nullptr;
        recent_handles_ = nullptr;
        next_handle = 3;
        cleared_depth_ = {};
        skip_backbuffer_color_ = false;
        error.clear();
    }
    render_scale_ = render_scale;
    for (u32 id : {screen, depth}) {
        auto& t = textures[id];
        t.renderScale = render_scale_;
        t.identity = id == screen ? "device:screen" : "device:depth";
        t.width = kLogicalWidth;
        t.height = kLogicalHeight;
        t.format = id == screen ? PixelFormat::Bgra8 : PixelFormat::Depth16;
    }
    SDL_SetHint(SDL_HINT_EMSCRIPTEN_KEYBOARD_ELEMENT, "#canvas");
    if (!reuse && !backend.initialize()) {
        error = backend.error();
        return false;
    }
    SDL_SetWindowTitle(SDL_GL_GetCurrentWindow(), "Touhou 16");
    if (render_scale_ != 1) {
        SDL_SetWindowSize(SDL_GL_GetCurrentWindow(), kLogicalWidth * render_scale_, kLogicalHeight * render_scale_);
    }
    backend.state.target = screen;
    backend.state.depth = depth;
    // 0x45ba80：设备创建后的渲染状态起点（与 harness RecordingDevice 一致）
    apply_original_device_defaults(backend.pipeline());
    return true;
}

bool GraphicsDevice::preload(AnmResource& file) {
    if (resources.count(&file)) return true;
    std::vector<u32> handles;
    handles.reserve(file.entries.size());
    const bool reloads_on_page_change = file.name == "help.anm";
    for (u32 index = 0; index < file.entries.size(); ++index) {
        auto& entry = file.entries[index];
        const bool render_target = entry.name.size() >= 2 && entry.name[0] == '@' && entry.name[1] == 'R';
        // 0x46cd30：其余无 THTX 的 '@' entry 按头部宽高建空纹理（0x459240 文字目标）
        const bool blank = !render_target && !entry.texture.present() && !entry.name.empty() && entry.name[0] == '@';
        if (!render_target && !blank && !entry.texture.present()) { handles.push_back(0); continue; }
        const bool static_image = !reloads_on_page_change && !entry.name.empty() && entry.name[0] != '@';
        const u32 id = next_handle++;
        Texture& t = textures[id];
        if (blank) {
            t.width = entry.width;
            t.height = entry.height;
            // Text painters already produce A4R4G4B4. Keep the packed pixels so
            // the renderer can upload dirty rectangles instead of the full atlas.
            t.format = touhou::graphics::PixelFormat::Argb4444;
            t.pixels.assign(size_t(t.width) * t.height * sizeof(u16), 0);
        } else if (render_target) {
            // 0x46d3b0：'@R' 头部宽高改写为后备缓冲尺寸（DAT_004d9d2c/30），D3DXCreateTexture(USAGE_RENDERTARGET)；
            // 这里建一块空表面，内容全部来自之后的帧缓冲绘制
            t.width = animations != nullptr ? animations->render_target_width : kLogicalWidth;
            t.height = animations != nullptr ? animations->render_target_height : kLogicalHeight;
            t.renderScale = render_scale_;
        } else {
            // 原版 D3DXCreateTexture 按 entry 声明尺寸建纹理（0x46cb60），THTX 内容贴在左上；
            // GetLevelDesc 回读的是声明尺寸，ANM UV 亦按此计算——这里把解码像素衬到声明尺寸以对齐采样。
            const u32 dst_w = entry.width ? entry.width : entry.texture.width;
            const u32 dst_h = entry.height ? entry.height : entry.texture.height;
            const u32 src_w = entry.texture.width, src_h = entry.texture.height;
            t.width = dst_w;
            t.height = dst_h;
            if (static_image && src_w == dst_w && src_h == dst_h) {
                t.pixels.swap(entry.texture.bgra);
            } else {
                t.pixels.assign(size_t(dst_w) * dst_h * 4, 0);
                const u32 copy_w = std::min(src_w, dst_w), copy_h = std::min(src_h, dst_h);
                for (u32 y = 0; y < copy_h; ++y) {
                    std::memcpy(t.pixels.data() + size_t(y) * dst_w * 4,
                                entry.texture.bgra.data() + size_t(y) * src_w * 4,
                                size_t(copy_w) * 4);
                }
            }
        }
        t.identity = "anm:" + file.name + ":entry:" + std::to_string(index);
        handles.push_back(id);
        backend.prepare(id);
        if (static_image) {
            std::vector<u8>().swap(entry.texture.bgra);
            std::vector<u8>().swap(t.pixels);
        }
    }
    resources.emplace(&file, std::move(handles));
    return true;
}

void GraphicsDevice::unload(const AnmResource& file) {
    if (recent_resource_ == &file) {
        recent_resource_ = nullptr;
        recent_handles_ = nullptr;
    }
    auto it = resources.find(&file);
    if (it == resources.end()) return;
    backend.flush();
    for (u32 id : it->second) if (id) { backend.release(id); textures.erase(id); }
    resources.erase(it);
}

u32 GraphicsDevice::texture(const AnmResource& file, u32 entry) {
    // Consecutive draws from the same bank share its handle table until unload.
    if (recent_resource_ != &file) {
        const auto it = resources.find(&file);
        if (it == resources.end()) return 0;
        recent_resource_ = &file;
        recent_handles_ = &it->second;
    }
    return entry < recent_handles_->size() ? (*recent_handles_)[entry] : 0;
}

u32 GraphicsDevice::handle_of(TextureRef ref) {
    if (!ref.valid() || animations == nullptr) return 0;
    const AnmFile* file = animations->file(ref.slot);
    if (file == nullptr || file->resource == nullptr || ref.entry < 0) return 0;
    return texture(*file->resource, u32(ref.entry));
}

void GraphicsDevice::select_target(TextureRef target) {
    const u32 handle = target.valid() ? handle_of(target) : screen;
    if (handle == 0) { error = "render target texture was not preloaded"; return; }
    backend.flush();
    backend.state.target = handle;
    // D3D SetRenderTarget 的隐含行为：视口复位为目标全幅
    const Texture& t = textures.at(handle);
    backend.viewport({0, 0, t.width, t.height, 0, 1});
}

void GraphicsDevice::clear(u32 flags, u32 argb, const ScreenRect* rect) {
    if (skipping_backbuffer_color()) flags &= ~kClearColor;

    if ((flags & kClearDepth) != 0) {
        const auto& viewport = backend.state.viewport;
        const ScreenRect area = rect != nullptr ? *rect : ScreenRect{
            i32(viewport.x), i32(viewport.y), i32(viewport.x + viewport.width), i32(viewport.y + viewport.height)};
        if (cleared_depth_.left <= area.left && cleared_depth_.top <= area.top &&
            cleared_depth_.right >= area.right && cleared_depth_.bottom >= area.bottom) {
            flags &= ~kClearDepth;
        } else {
            cleared_depth_ = area;
        }
    }
    if (flags == 0) return;
    if (rect != nullptr) {
        const i32 box[4] = {rect->left, rect->top, rect->right, rect->bottom};
        backend.clear(flags, argb, 1.0f, 0, box, 1);
    } else {
        backend.clear(flags, argb, 1.0f, 0);
    }
}

void GraphicsDevice::begin_field_composition(TextureRef target, u32 argb, const ScreenRect& field) {
    // The backbuffer is first used at priority 0x38, which clears its color.
    // Both targets share the same depth buffer, so clear depth on the field FBO.
    select_target(target);
    clear(kClearDepth, 0, nullptr);
    clear(kClearColor, argb, &field);
}

void GraphicsDevice::set_viewport(const Viewport& viewport) {
    backend.viewport({u32(viewport.x), u32(viewport.y), u32(viewport.width), u32(viewport.height), 0, 1});
}

void GraphicsDevice::draw(Topology topology, VertexLayout layout, u32 primitive_count, const void* vertices, u32 stride) {
    submit(topology, layout, primitive_count, vertices, stride, false);
}

void GraphicsDevice::draw_quads(u32 count, const ScreenColorUvVertex* vertices) {
    submit(Topology::Triangles, VertexLayout::ScreenColorUv, count * 2, vertices, sizeof(*vertices), true);
}

void GraphicsDevice::submit(Topology topology, VertexLayout layout, u32 primitive_count,
                            const void* vertices, u32 stride, bool quads) {
    // D3D records a zero-primitive strip at laser startup. WebGL has no pixels to submit.
    if (primitive_count == 0) return;
    auto& state = backend.pipeline();
    const bool depth_test = state.depthTest;
    const bool writes_depth = depth_test && state.depthWrite;
    if (skipping_backbuffer_color() && !writes_depth) return;
    if (writes_depth) cleared_depth_ = {};
    // A draw that always passes the depth test and never writes depth can
    // submit with depth testing disabled. The game still sees its D3D state.
    if (!state.depthWrite && state.depthCompare == touhou::graphics::Compare::Always) state.depthTest = false;
    backend.state.layout = touhou::graphics::attributes(layout);
    if (quads) backend.draw_quads(primitive_count / 2, vertices, stride);
    else backend.draw(topology, primitive_count, vertices, stride);
    state.depthTest = depth_test;
}

void GraphicsDevice::draw_alpha_mask(const ScreenRect& rect) {
    // The screen shader adds half a logical pixel. Start at the pixel edge so
    // the mask includes every physical row and column at any render scale.
    draw_alpha_mask_quad(rect, -0.5f);
}

void GraphicsDevice::write_texture_argb4444(u32 handle, i32 left, i32 top, const u16* pixels, i32 width, i32 height) {
    auto it = textures.find(handle);
    if (it == textures.end() || pixels == nullptr || width <= 0 || height <= 0) return;
    Texture& t = it->second;
    using touhou::graphics::PixelFormat;
    if (t.pixels.empty()) return;
    const i32 x0 = std::max(left, 0);
    const i32 y0 = std::max(top, 0);
    const i32 x1 = std::min(left + width, i32(t.width));
    const i32 y1 = std::min(top + height, i32(t.height));
    if (x0 >= x1 || y0 >= y1) return;
    backend.flush();
    if (t.format == PixelFormat::Argb4444) {
        for (i32 y = y0; y < y1; ++y) {
            const u16* src = pixels + size_t(y - top) * width + (x0 - left);
            u8* dst = t.pixels.data() + (size_t(y) * t.width + x0) * sizeof(u16);
            std::memcpy(dst, src, size_t(x1 - x0) * sizeof(u16));
        }
        backend.changed(handle, t.revision, {u32(x0), u32(y0), u32(x1), u32(y1)});
        ++t.revision;
        return;
    }
    if (t.format != PixelFormat::Bgra8) return;
    for (i32 y = y0; y < y1; ++y) {
        const u16* src = pixels + size_t(y - top) * width + (x0 - left);
        u8* dst = t.pixels.data() + (size_t(y) * t.width + x0) * 4;
        for (i32 x = x0; x < x1; ++x, ++src, dst += 4) {
            const u16 p = *src;
            dst[0] = u8((p & 15u) * 17u);
            dst[1] = u8(((p >> 4) & 15u) * 17u);
            dst[2] = u8(((p >> 8) & 15u) * 17u);
            dst[3] = u8(((p >> 12) & 15u) * 17u);
        }
    }
    ++t.revision;
}

}  // namespace th16::sdl
