#include "FontPainter.hpp"
#include <eagler/text/Cp932Table.hpp>

#include "GraphicsDevice.hpp"
#include "RuntimePaths.hpp"
#include "../game/Localization.hpp"

#include <algorithm>
#include <cstring>
#include <string_view>

#if defined(TH16_HAS_TTF)
#include <SDL3/SDL.h>
#include <SDL3_ttf/SDL_ttf.h>
#endif

namespace th16::sdl {
namespace {

enum class Face { Gothic, Mincho, Meiryo };

struct FontSpec {
    i32 height;
    i32 weight;
    Face face;
};

// 0x458db0：句柄 DAT_004df90c/910/914/918/91c/920/924/928/908 按 0x459240 的 switch 序排成字体号 0..8
constexpr FontSpec kGothicTable[9] = {
    {0x20, 400, Face::Gothic}, {0x20, 600, Face::Mincho}, {0x0f, 700, Face::Gothic},
    {0x0f, 700, Face::Mincho}, {0x28, 400, Face::Gothic}, {0x28, 600, Face::Mincho},
    {0x0f, 700, Face::Gothic}, {0x0f, 700, Face::Mincho}, {0x1c, 400, Face::Gothic},
};
constexpr FontSpec kMeiryoTable[9] = {
    {0x30, 400, Face::Meiryo}, {0x20, 600, Face::Mincho}, {0x10, 400, Face::Meiryo},
    {0x0f, 700, Face::Mincho}, {0x3c, 400, Face::Meiryo}, {0x28, 600, Face::Mincho},
    {0x10, 400, Face::Meiryo}, {0x0f, 700, Face::Mincho}, {0x2a, 400, Face::Meiryo},
};
// 字体号越界时 0x459240 用 DAT_004df904
constexpr FontSpec kGothicDefault = {0x18, 400, Face::Gothic};
constexpr FontSpec kMeiryoDefault = {0x24, 400, Face::Meiryo};

std::string display_localized(std::string_view text, bool& centered) {
    std::string visible;
    while (!text.empty()) {
        const auto start = text.find('<');
        visible.append(text.substr(0, start));
        if (start == std::string_view::npos) break;
        text.remove_prefix(start);
        const auto end = text.find('>');
        const auto delimiter = text.find('$');
        const auto command = text.substr(1, delimiter == std::string_view::npos ? 0 : delimiter - 1);
        if (end == std::string_view::npos || delimiter >= end ||
            (command != "ts" && command != "r" && command != "l" && command != "c" && command != "i")) {
            visible += '<';
            text.remove_prefix(1);
            continue;
        }
        auto value = text.substr(delimiter + 1, end - delimiter - 1);
        if (command != "ts") visible.append(value.substr(0, value.find('$')));
        if (command == "r") visible += ' ';
        if (command == "c" && start == 0 && end + 1 == text.size()) centered = true;
        text.remove_prefix(end + 1);
    }
    return visible;
}

}  // namespace

#if defined(TH16_HAS_TTF)
struct FontPainter::Faces final : TextGlyphSource {
    TTF_Font* fonts[10] = {};
    TTF_Font* localized_fonts[10] = {};
    TTF_Font* localized_fallbacks[10] = {};
    bool has_meiryo = false;
    bool english = false;
    std::vector<u16> encoding;
    TTF_Font* raster_font = nullptr;
    float raster_size = 0;
    std::string raster_text;
    SDL_Surface* raster_surface = nullptr;

    ~Faces() override {
        SDL_DestroySurface(raster_surface);
        for (TTF_Font* f : fonts)
            if (f) TTF_CloseFont(f);
        for (TTF_Font* f : localized_fonts)
            if (f) TTF_CloseFont(f);
        for (TTF_Font* f : localized_fallbacks)
            if (f) TTF_CloseFont(f);
        TTF_Quit();
    }

    // CreateFontA 正高度为单元高（ascent + descent）：先按高度开，再按实测单元高换算 em
    static TTF_Font* open(const std::string& path, const FontSpec& spec) {
        if (path.empty()) return nullptr;
        TTF_Font* font = TTF_OpenFont(path.c_str(), float(spec.height));
        if (font == nullptr) return nullptr;
        const int cell = TTF_GetFontAscent(font) - TTF_GetFontDescent(font);
        if (cell > 0 && cell != spec.height) TTF_SetFontSize(font, float(spec.height) * float(spec.height) / float(cell));
        TTF_SetFontKerning(font, false);
        TTF_SetFontHinting(font, TTF_HINTING_NORMAL);
        if (spec.weight >= 600) TTF_SetFontStyle(font, TTF_STYLE_BOLD);
        return font;
    }

    bool initialize(std::string& error) {
        if (!TTF_Init()) {
            error = "TTF_Init failed";
            return false;
        }
        const std::string gothic = paths::font_path("msgothic.ttc");
        const std::string mincho = paths::font_path("msmincho.ttc");
        const std::string meiryo = paths::font_path("meiryo.ttc");
        const std::string localized = paths::font_path("thcrap.otf");
        size_t locale_size = 0;
        if (void* locale = SDL_LoadFile((paths::language_root() + "/runtime-language.txt").c_str(), &locale_size)) {
            english = std::string_view(static_cast<const char*>(locale), locale_size) == "lang_en";
            SDL_free(locale);
        }
        if (gothic.empty() && meiryo.empty()) {
            error = "no msgothic.ttc / meiryo.ttc for text-into-texture";
            return false;
        }
        has_meiryo = !meiryo.empty();
        const FontSpec* table = has_meiryo ? kMeiryoTable : kGothicTable;
        for (int i = 0; i < 10; ++i) {
            const FontSpec& spec = i < 9 ? table[i] : (has_meiryo ? kMeiryoDefault : kGothicDefault);
            const std::string& path = spec.face == Face::Meiryo ? meiryo
                                      : spec.face == Face::Mincho && !mincho.empty() ? mincho
                                                                                      : gothic;
            fonts[i] = open(path.empty() ? gothic : path, spec);
            if (!localized.empty()) {
                localized_fonts[i] = TTF_OpenFont(localized.c_str(), 32);
                if (localized_fonts[i] != nullptr && !gothic.empty()) {
                    localized_fallbacks[i] = TTF_OpenFont(gothic.c_str(), 32);
                    if (localized_fallbacks[i] != nullptr) TTF_AddFallbackFont(localized_fonts[i], localized_fallbacks[i]);
                }
            }
        }
        encoding.assign(65536, 0x30fb);
        for (u32 c = 0; c < 0x80; ++c) encoding[c] = u16(c);
        const auto load = [&](const std::string& path, size_t expected) {
            size_t size = 0;
            void* bytes = SDL_LoadFile(path.c_str(), &size);
            if (!bytes) return false;
            if (size == expected) {
                const u8* b = static_cast<const u8*>(bytes);
                for (size_t i = 0; i < encoding.size(); ++i) encoding[i] = u16(b[i * 2] | (b[i * 2 + 1] << 8));
            }
            SDL_free(bytes);
            return size == expected;
        };
#ifndef __EMSCRIPTEN__
        if (paths::mapping.empty() && eagler::text::ReadCp932Table([&](const char* name, size_t expected) {
                return load(paths::assets + name, expected);
            })) return true;
#endif
        load(paths::code_page_map(), eagler::text::cp932Bytes);
        return true;
    }

    bool meiryo() const override { return has_meiryo; }

    bool fit(TextIntoTextureRequest& req, i32& width) {
        const i32 index = req.font >= 0 && req.font < 9 ? req.font : 9;
        TTF_Font* font = localized_fonts[index];
        if (!font) return false;
        constexpr i32 kPreferred[] = {32, 32, 15, 15, 40, 40, 15, 15, 26, 24};
        const bool warning = req.presentation == TextPresentation::MusicWarning;
        const bool music_detail = warning || req.presentation == TextPresentation::MusicDetail;
        i32 point_size = music_detail ? (english ? 24 : 30) : kPreferred[index];
        const bool right = req.presentation == TextPresentation::SpellTitle;
        bool centered = warning || req.presentation == TextPresentation::Centered;
        const std::string visible = display_localized(std::string_view(req.text).substr(kLocalizedTextPrefix.size()), centered);
        const i32 texture_width = std::min(req.right - req.left, TextDib::kWidth);
        const i32 texture_height = req.bottom - req.top;
        i32 max_width = texture_width - (right || centered ? 0 : std::max(0, req.x)) - 4;
        if (req.presentation == TextPresentation::Dialogue) max_width = std::min(max_width, kLocalizedDialogueWidth);
        const i32 max_height = std::min(texture_height - 4, std::max(req.height, 17) * 2 + 8);
        width = 0;
        if (max_width <= 0 || max_height <= 0 || visible.empty()) {
            req.text.clear();
            return true;
        }
        for (;;) {
            i32 height = 0;
            if (TTF_GetFontSize(font) != point_size &&
                (!TTF_SetFontSize(font, float(point_size)) ||
                 (localized_fallbacks[index] && !TTF_SetFontSize(localized_fallbacks[index], float(point_size))))) return false;
            if (!TTF_GetStringSize(font, visible.c_str(), visible.size(), &width, &height)) return false;
            if (width <= max_width && height <= max_height) break;
            if (point_size == 1) return false;
            const float scale = std::min(float(max_width) / std::max(1, width), float(max_height) / std::max(1, height));
            point_size = std::clamp(i32(point_size * scale), 1, point_size - 1);
        }
        if (right) req.x = texture_width - width - 4;
        else if (centered) req.x = (texture_width - width) / 2 - 2;
        req.text = localized_text(visible);
        req.spacing = 0;
        return true;
    }

    SDL_Surface* rasterize(TTF_Font* font, std::string_view bytes) {
        const float size = TTF_GetFontSize(font);
        if (raster_surface != nullptr && raster_font == font && raster_size == size && raster_text == bytes)
            return raster_surface;

        std::string utf8;
        const u8* p = reinterpret_cast<const u8*>(bytes.data());
        const u8* end = p + bytes.size();
        if (is_localized_text(bytes)) utf8.assign(bytes.substr(kLocalizedTextPrefix.size()));
        else while (p < end) {
            u32 code = *p++;
            if (((code >= 0x81 && code <= 0x9f) || (code >= 0xe0 && code <= 0xfc)) && p < end) code = (code << 8) | *p++;
            const u32 cp = encoding[code];
            if (code == 0 || cp == 0) continue;
            if (cp < 0x80) {
                utf8 += char(cp);
            } else if (cp < 0x800) {
                utf8 += char(0xc0 | (cp >> 6));
                utf8 += char(0x80 | (cp & 0x3f));
            } else {
                utf8 += char(0xe0 | (cp >> 12));
                utf8 += char(0x80 | ((cp >> 6) & 0x3f));
                utf8 += char(0x80 | (cp & 0x3f));
            }
        }
        if (utf8.empty()) return nullptr;
        SDL_Surface* surface = TTF_RenderText_Blended(font, utf8.c_str(), utf8.size(), SDL_Color{255, 255, 255, 255});
        if (surface == nullptr) return nullptr;
        SDL_Surface* rgba = SDL_ConvertSurface(surface, SDL_PIXELFORMAT_RGBA32);
        SDL_DestroySurface(surface);
        if (rgba == nullptr) return nullptr;

        SDL_DestroySurface(raster_surface);
        raster_surface = rgba;
        raster_font = font;
        raster_size = size;
        raster_text.assign(bytes);
        return raster_surface;
    }

    void text_out(TextDib& dib, i32 font, i32 x, i32 y, u32 colorref, const char* bytes, i32 len) override {
        const int index = font >= 0 && font < 9 ? font : 9;
        const std::string_view text(bytes, len > 0 ? size_t(len) : 0);
        TTF_Font* f = is_localized_text(text) && localized_fonts[index] ? localized_fonts[index] : fonts[index];
        if (f == nullptr || len <= 0) return;
        // The shadow and foreground reuse the same glyph coverage at different offsets and colors.
        const SDL_Surface* rgba = rasterize(f, std::string_view(bytes, size_t(len)));
        if (rgba == nullptr) return;
        const u8* src = static_cast<const u8*>(rgba->pixels);
        for (int gy = 0; gy < rgba->h; ++gy) {
            const i32 dy = y + gy;
            if (dy < 0 || dy >= TextDib::kAllocRows) continue;
            for (int gx = 0; gx < rgba->w; ++gx) {
                const i32 dx = x + gx;
                if (dx < 0 || dx >= TextDib::kWidth) continue;
                const u8 coverage = src[gy * rgba->pitch + gx * 4 + 3];
                if (coverage == 0) continue;
                u16& pixel = dib.pixels[size_t(dy) * TextDib::kWidth + size_t(dx)];
                pixel = text_dib_blend(pixel, colorref, coverage);
            }
        }
    }
};
#else
struct FontPainter::Faces final : TextGlyphSource {
    bool initialize(std::string&) { return true; }
    bool meiryo() const override { return false; }
    void text_out(TextDib&, i32, i32, i32, u32, const char*, i32) override {}
};
#endif

FontPainter::FontPainter() = default;
FontPainter::~FontPainter() = default;

bool FontPainter::initialize() {
    if (faces_) return true;
    if (tried_) return false;
    tried_ = true;
    auto faces = std::make_unique<Faces>();
    if (!faces->initialize(error)) return false;
    faces_ = std::move(faces);
    return true;
}

i32 FontPainter::measure_dialogue(std::string_view text, i32 font, i32 width, i32 height) {
#if defined(TH16_HAS_TTF)
    if (is_localized_text(text) && initialize()) {
        TextIntoTextureRequest req;
        req.text.assign(text);
        req.font = font;
        req.height = text_font_height(font);
        req.right = width;
        req.bottom = height;
        req.presentation = TextPresentation::Dialogue;
        i32 measured = 0;
        if (faces_->fit(req, measured)) return measured;
    }
#endif
    return -1;
}

bool FontPainter::flush(GraphicsDevice& graphics, AnmManager& animations, std::vector<TextIntoTextureRequest>& queue) {
    if (queue.empty()) return true;
    initialize();
    struct NoGlyphs final : TextGlyphSource {
        bool meiryo() const override { return false; }
        void text_out(TextDib&, i32, i32, i32, u32, const char*, i32) override {}
    } no_glyphs;
    TextGlyphSource& glyphs = faces_ ? static_cast<TextGlyphSource&>(*faces_) : no_glyphs;
    for (const TextIntoTextureRequest& req : queue) {
        AnmVm* vm = animations.find(req.vm_id);
        if (vm == nullptr) continue;
        const i32 slot = vm->sprite_source_slot >= 0 ? vm->sprite_source_slot : vm->file_slot;
        AnmFile* file = animations.file(slot);
        if (file == nullptr || file->resource == nullptr || vm->sprite_index < 0 ||
            u32(vm->sprite_index) >= file->sprites.size())
            continue;
        const AnmRuntimeSprite& spr = file->sprites[u32(vm->sprite_index)];
        const u32 handle = graphics.texture(*file->resource, u32(spr.entry_index));
        if (handle == 0) continue;
        i32 w = 0, h = 0;
#if defined(TH16_HAS_TTF)
        if (faces_ && is_localized_text(req.text)) {
            auto fitted = req;
            i32 measured = 0;
            if (!faces_->fit(fitted, measured)) fitted.text.clear();
            text_raster_paint(fitted, glyphs, dib_, rect_, w, h);
        } else
#endif
        text_raster_paint(req, glyphs, dib_, rect_, w, h);
        graphics.write_texture_argb4444(handle, req.left, req.top, rect_.data(), w, h);
    }
    queue.clear();
    return true;
}

}  // namespace th16::sdl
