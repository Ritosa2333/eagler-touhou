#include "TitleRenderer.hpp"

#include <eagler/input/NativeTouch.hpp>
#include <eagler/presentation/SdlGameViewport.hpp>
#include <algorithm>
#include <array>
#include <nlohmann/json.hpp>
#include <cmath>
#include <stdexcept>
#include <string>
#include <vector>

namespace th128::sdl {
namespace {
using Bytes = std::span<const std::uint8_t>;
using runtime::DrawRecord;
constexpr auto vertexSource = R"(#version 300 es
layout(location=0) in vec2 position;
layout(location=1) in vec2 uv;
layout(location=2) in vec4 diffuse;
out vec2 texCoord;
out vec4 tint;
void main() {
    gl_Position=vec4(position.x/320.0-1.0,1.0-position.y/240.0,0.0,1.0);
    texCoord=uv;
    tint=diffuse;
}
)";
constexpr auto fragmentSource = R"(#version 300 es
precision highp float;
uniform sampler2D image;
in vec2 texCoord;
in vec4 tint;
out vec4 color;
void main() {
    color=texture(image,texCoord)*tint;
    if(color.a<1.0/255.0)discard;
}
)";
GLuint shader(GLenum type, const char *text) {
    const auto id = glCreateShader(type);
    glShaderSource(id, 1, &text, nullptr);
    glCompileShader(id);
    GLint success = 0;
    glGetShaderiv(id, GL_COMPILE_STATUS, &success);
    if (!success) {
        char log[1024]{};
        glGetShaderInfoLog(id, sizeof log, nullptr, log);
        glDeleteShader(id);
        throw std::runtime_error(log);
    }
    return id;
}
std::uint32_t half(Bytes data, std::size_t at) {
    return std::uint32_t(data[at]) | (std::uint32_t(data[at + 1]) << 8);
}
std::uint32_t word(Bytes data, std::size_t at) { return half(data, at) | (half(data, at + 2) << 16); }
// Use the color and channel expansion of tools/th128_assets/formats.py. The
// native application reads THTX in place without a second PNG asset package.
std::vector<std::uint8_t> decode(Bytes pixels, unsigned format, std::size_t count) {
    const auto depth = format == 7                      ? 1u
                       : format == 3 || format == 5     ? 2u
                       : format == 1 || format == 65535 ? 4u
                                                        : 0u;
    if (!depth || count > pixels.size() / depth)
        throw std::runtime_error("Invalid THTX payload");
    std::vector<std::uint8_t> rgba(count * 4);
    for (std::size_t i = 0; i < count; ++i) {
        auto *out = rgba.data() + 4 * i;
        if (depth == 4) {
            out[0] = pixels[4 * i + (format == 1 ? 2 : 0)];
            out[1] = pixels[4 * i + 1];
            out[2] = pixels[4 * i + (format == 1 ? 0 : 2)];
            out[3] = pixels[4 * i + 3];
        } else if (depth == 1) {
            out[0] = out[1] = out[2] = pixels[i];
            out[3] = 255;
        } else {
            const unsigned value = half(pixels, 2 * i);
            if (format == 5) {
                out[0] = ((value >> 8) & 15) * 17;
                out[1] = ((value >> 4) & 15) * 17;
                out[2] = (value & 15) * 17;
                out[3] = (value >> 12) * 17;
            } else {
                const unsigned r = value >> 11, g = (value >> 5) & 63, b = value & 31;
                out[0] = (r << 3) | (r >> 2);
                out[1] = (g << 2) | (g >> 4);
                out[2] = (b << 3) | (b >> 2);
                out[3] = 255;
            }
        }
    }
    return rgba;
}

struct Vertex {
    float x, y, u, v, r, g, b, a;
};
std::array<Vertex, 4> quad(const DrawRecord &record) {
    if (record.mode != 0 && record.mode != 1)
        throw std::runtime_error("Unsupported title ANM geometry");
    const float w = record.width * record.sx, h = record.height * record.sy;
    auto start = [&](int anchor, float pos, float size) {
        if (record.mode != 0)
            pos = 0;
        if (anchor == 1)
            return pos;
        if (anchor == 2)
            return pos - size;
        return record.mode == 0 ? std::floor(pos - size / 2) : pos - size / 2;
    };
    const auto x = start(record.anchorX, record.x, w), y = start(record.anchorY, record.y, h);
    const float c = std::cos(record.rotation), s = std::sin(record.rotation);
    const auto color = record.primary;
    std::array<Vertex, 4> result{};
    for (int i = 0; i < 4; ++i) {
        const auto right = (i & 1) != 0, bottom = (i & 2) != 0;
        const float dx = x + (right ? w : 0), dy = y + (bottom ? h : 0);
        auto &v = result[i];
        if (record.mode == 0) {
            v.x = std::nearbyint(right && record.anchorX == 2 ? record.x : dx);
            v.y = std::nearbyint(bottom && record.anchorY == 2 ? record.y : dy);
        } else {
            v.x = record.x + dx * c - dy * s;
            v.y = record.y + dx * s + dy * c;
        }
        v.u = record.u0 + record.u + (right ? (record.u1 - record.u0) * record.uvScaleX : 0);
        v.v = record.v0 + record.v + (bottom ? (record.v1 - record.v0) * record.uvScaleY : 0);
        v.r = float((color >> 16) & 255) / 255;
        v.g = float((color >> 8) & 255) / 255;
        v.b = float(color & 255) / 255;
        v.a = float(color >> 24) / 255;
    }
    return result;
}
} // namespace

TitleRenderer::~TitleRenderer() {
    for (auto &[key, id] : textures)
        glDeleteTextures(1, &id);
    if (program)
        glDeleteProgram(program);
    if (layout)
        glDeleteVertexArrays(1, &layout);
    if (vertices)
        glDeleteBuffers(1, &vertices);
}
void TitleRenderer::initialize() {
    program = glCreateProgram();
    for (const auto type : {GL_VERTEX_SHADER, GL_FRAGMENT_SHADER}) {
        const auto id = shader(type, type == GL_VERTEX_SHADER ? vertexSource : fragmentSource);
        glAttachShader(program, id);
        glDeleteShader(id);
    }
    glLinkProgram(program);
    GLint linked = 0;
    glGetProgramiv(program, GL_LINK_STATUS, &linked);
    if (!linked)
        throw std::runtime_error("Cannot link TH128 title renderer");
    glGenBuffers(1, &vertices);
    glGenVertexArrays(1, &layout);
    glBindVertexArray(layout);
    glBindBuffer(GL_ARRAY_BUFFER, vertices);
    for (unsigned i = 0; i < 3; ++i) {
        glEnableVertexAttribArray(i);
        glVertexAttribPointer(i, i == 2 ? 4 : 2, GL_FLOAT, GL_FALSE, sizeof(Vertex),
                              reinterpret_cast<const void *>(2 * i * sizeof(float)));
    }
}
void TitleRenderer::upload(int bank, Bytes data) {
    for (int entry = 0;; ++entry) {
        if (data.size() < 64)
            throw std::runtime_error("Truncated ANM entry");
        const auto next = word(data, 36);
        const std::size_t extent = next ? next : data.size();
        if (extent < 64 || extent > data.size())
            throw std::runtime_error("Invalid ANM entry extent");
        if (const std::size_t offset = word(data, 28)) {
            if (offset > extent - 16)
                throw std::runtime_error("Truncated ANM texture");
            const auto tx = data.subspan(offset, extent - offset);
            const auto width = half(tx, 8), height = half(tx, 10);
            if (!width || !height || width > 8192 || height > 8192 || word(tx, 12) > tx.size() - 16)
                throw std::runtime_error("Invalid ANM dimensions");
            const auto rgba = decode(tx.subspan(16, word(tx, 12)), half(tx, 6), width * height);
            auto &id = textures[{bank, entry}];
            if (!id)
                glGenTextures(1, &id);
            glBindTexture(GL_TEXTURE_2D, id);
            glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, width, height, 0, GL_RGBA, GL_UNSIGNED_BYTE,
                         rgba.data());
            if (glGetError() != GL_NO_ERROR)
                throw std::runtime_error("Cannot upload ANM texture");
        }
        if (!next)
            break;
        data = data.subspan(next);
    }
}
struct TitleRenderer::Mesh {
    GLenum type = GL_TRIANGLE_STRIP;
    bool solid = false;
    std::vector<Vertex> points;
};
int TitleRenderer::presentWorld(SDL_Window *window, const char *source) {
    // Matches nativeRecordPriority in the browser's runtime/draw.mjs.
    constexpr int priorities[] = {4,  6,  8,  9,  11, 13, 16, 17, 18, 19, 20, 23, 26, 27, 29, 31, 36,
                                  38, 40, 43, 44, 53, 54, 56, 57, 68, 69, -1, -1, 14, 41, 71, 70};
    static const std::map<std::string, int> callbacks = {{"stage-background-fade", 10},
                                                         {"hostile-bullets", 32},
                                                         {"hostile-lasers", 30},
                                                         {"player", 25},
                                                         {"items", 28},
                                                         {"frozen-bullets", 24},
                                                         {"original-percent-hud", 55},
                                                         {"original-freeze-reward-panel", 47},
                                                         {"original-spell-bonus", 47},
                                                         {"original-fps", 67},
                                                         {"original-menu-font0", 74},
                                                         {"original-pause-shade", 52},
                                                         {"original-pause-backdrop", 70},
                                                         {"original-pause-front", 68}};
    using Json = nlohmann::json;
    std::vector<DrawRecord> records;
    std::vector<Mesh> meshes;
    for (const auto &item : Json::parse(source)) {
        auto &r = records.emplace_back();
        r.bank = item.at("bank");
        r.sprite = item.at("sprite");
        r.entry = item.at("entry");
        r.layer = item.at("layer");
        r.mode = item.at("mode");
        r.blend = item.at("blend");
        r.anchorX = item.at("anchorX");
        r.anchorY = item.at("anchorY");
        r.flags2 = item.at("flags2");
        r.primary = item.at("color");
        r.script = item.at("script");
        r.width = item.at("width");
        r.height = item.at("height");
        r.x = item.at("x");
        r.y = item.at("y");
        r.rotation = item.at("rotation");
        r.sx = item.at("sx");
        r.sy = item.at("sy");
        r.u = item.at("u");
        r.v = item.at("v");
        r.uvScaleX = item.at("uvScaleX");
        r.uvScaleY = item.at("uvScaleY");
        r.u0 = item.at("u0");
        r.v0 = item.at("v0");
        r.u1 = item.at("u1");
        r.v1 = item.at("v1");
        const auto pass = item.value("drawPass", std::string{});
        if (!pass.empty() && pass != "playerShotGroup")
            r.order = callbacks.at(pass);
        else {
            if (r.layer < 0 || r.layer >= std::size(priorities) || priorities[r.layer] < 0)
                throw std::runtime_error("Unknown TH128 draw layer");
            r.order = priorities[r.layer];
            if (r.layer == 4 && ((r.bank == 36 && r.entry == 2 && r.script == 37) ||
                                 (r.bank == 5 && r.script == 1 && r.mode == 16)))
                r.order = 10;
        }
        if (item.contains("geometry")) {
            const auto &geo = item.at("geometry");
            auto &mesh = meshes.emplace_back();
            r.geometryCount = meshes.size();
            const std::string kind = geo.at("kind");
            if (kind == "circle-line") {
                mesh.type = GL_LINE_STRIP;
                mesh.solid = true;
            } else if (kind == "circle-fan") {
                mesh.type = GL_TRIANGLE_FAN;
                mesh.solid = true;
            } else if (kind != "anm-ring" && kind != "triangle-strip")
                throw std::runtime_error("Unknown TH128 mesh");
            for (const auto &row : geo.at("vertices")) {
                const std::uint32_t color = row.at("color");
                const float v = row.value("v", 0.f);
                mesh.points.push_back({row.at("x"), row.at("y"), row.value("u", 0.f),
                                       kind == "triangle-strip" ? 1 - v : v,
                                       float((color >> 16) & 255) / 255, float((color >> 8) & 255) / 255,
                                       float(color & 255) / 255, float(color >> 24) / 255});
            }
        }
    }
    std::stable_sort(records.begin(), records.end(),
                     [](const auto &a, const auto &b) { return a.order < b.order; });
    present(window, records, meshes);
    return int(records.size());
}
void TitleRenderer::present(SDL_Window *window, std::span<const DrawRecord> records) {
    present(window, records, {});
}
void TitleRenderer::present(SDL_Window *window, std::span<const DrawRecord> records,
                            std::span<const Mesh> meshes) {
    constexpr GLenum factors[][2] = {{GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA},
                                     {GL_SRC_ALPHA, GL_ONE},
                                     {GL_SRC_ALPHA, GL_ONE},
                                     {GL_ONE, GL_ZERO},
                                     {GL_ONE_MINUS_DST_COLOR, GL_ONE_MINUS_SRC_ALPHA},
                                     {GL_DST_COLOR, GL_ZERO},
                                     {GL_ONE_MINUS_SRC_COLOR, GL_ONE_MINUS_SRC_ALPHA}};
    const auto view = eagler::presentation::SdlGameViewport(window);
    glDisable(GL_SCISSOR_TEST);
    glClearColor(0, 0, 0, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    glViewport(view.x, view.drawableHeight - view.y - view.height, view.width, view.height);
    glEnable(GL_BLEND);
    glUseProgram(program);
    glBindVertexArray(layout);
    glBindBuffer(GL_ARRAY_BUFFER, vertices);
    glActiveTexture(GL_TEXTURE0);
    bool captured = meshes.empty() && std::none_of(records.begin(), records.end(), [](const auto &record) {
                        return record.bank == 6 && record.entry == 2;
                    });
    for (const auto &record : records) {
        if (record.order >= 12 && !captured) {
            auto &capture = textures[{6, 2}];
            if (!capture)
                glGenTextures(1, &capture);
            glBindTexture(GL_TEXTURE_2D, capture);
            glCopyTexImage2D(GL_TEXTURE_2D, 0, GL_RGB, view.x, view.drawableHeight - view.y - view.height,
                             view.width, view.height, 0);
            captured = true;
        }
        const Mesh *mesh =
            record.geometryCount && !meshes.empty() ? &meshes[record.geometryCount - 1] : nullptr;
        const bool solid = mesh && mesh->solid;
        if (!solid && (!(record.primary >> 24) || !record.width || !record.height))
            continue;
        if (solid && textures.find({-1, -1}) == textures.end()) {
            auto &white = textures[{-1, -1}];
            glGenTextures(1, &white);
            glBindTexture(GL_TEXTURE_2D, white);
            const std::uint32_t color = 0xffffffff;
            glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, 1, 1, 0, GL_RGBA, GL_UNSIGNED_BYTE, &color);
        }
        const auto texture =
            textures.find(solid ? std::pair{-1, -1} : std::pair{record.bank, record.entry});
        if (texture == textures.end())
            throw std::runtime_error("Missing animated texture bank " + std::to_string(record.bank) +
                                     " entry " + std::to_string(record.entry));
        if (record.blend < 0 || std::size_t(record.blend) >= std::size(factors))
            throw std::runtime_error("Unsupported title blend mode");
        glBlendEquation(record.blend == 2 ? GL_FUNC_REVERSE_SUBTRACT : GL_FUNC_ADD);
        glBlendFunc(factors[record.blend][0], factors[record.blend][1]);
        glBindTexture(GL_TEXTURE_2D, texture->second);
        const auto filter = (record.flags2 & 4) ? GL_NEAREST : GL_LINEAR;
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, filter);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, filter);
        if (mesh) {
            glBufferData(GL_ARRAY_BUFFER, mesh->points.size() * sizeof(Vertex), mesh->points.data(),
                         GL_STREAM_DRAW);
            glDrawArrays(mesh->type, 0, mesh->points.size());
            continue;
        }
        auto corners = quad(record);
        if (record.bank == 6 && record.entry == 2)
            for (auto &vertex : corners)
                vertex.v = 1 - vertex.v;
        glBufferData(GL_ARRAY_BUFFER, sizeof(corners), corners.data(), GL_STREAM_DRAW);
        glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
    }
    eagler::touch::Render(window);
    if (glGetError() != GL_NO_ERROR || !SDL_GL_SwapWindow(window))
        throw std::runtime_error("Cannot present TH128 frame");
}
} // namespace th128::sdl
