#include "game/GameSessionResources.hpp"
#include "game/RuntimeHost.hpp"

#include <cassert>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <tuple>

using namespace th11;

// Read only from the supplied archive, without language pack overrides.
namespace th11::RuntimeHost {
std::string AssetPath(const char* path) { return path; }
bool FileExists(const char*) { return false; }
bool ReadFile(const char*, std::vector<u8>&, std::size_t, bool*) { return false; }
}

namespace {
struct Effects : StageResourceEffects {
    bool core_ready() const override { return false; }
    bool defer_initial_stage_decode() const override { return true; }
};

void compare(const AnmResource& a, const AnmResource& b) {
    assert(a.scripts.size() == b.scripts.size() && !a.scripts.empty());
    for (size_t n = 0; n < a.scripts.size(); ++n) {
        assert(a.scripts[n].source_id == b.scripts[n].source_id);
        assert(a.scripts[n].bytes == b.scripts[n].bytes);
    }
    const auto sprite = [](const AnmSprite& s) {
        return std::tie(s.source_id, s.texture, s.x, s.y, s.width, s.height, s.u0, s.v0, s.u1, s.v1);
    };
    assert(a.sprites.size() == b.sprites.size());
    for (size_t n = 0; n < a.sprites.size(); ++n)
        assert(sprite(a.sprites[n]) == sprite(b.sprites[n]));
    const auto texture = [](const AnmTexture& t) {
        return std::tie(t.name, t.kind, t.width, t.height, t.format, t.pixel_width, t.pixel_height,
                        t.pixel_format, t.source_x, t.source_y, t.priority, t.half_resolution,
                        t.first_script, t.script_count, t.pixels);
    };
    assert(a.textures.size() == b.textures.size());
    for (size_t n = 0; n < a.textures.size(); ++n)
        assert(texture(a.textures[n]) == texture(b.textures[n]));
}
}

int main(int argc, char** argv) {
    if (argc > 2) return 1;
    std::vector<u8> bytes;
    GameResources source;
    if (argc == 2) {
        std::ifstream archive(argv[1], std::ios::binary);
        bytes.assign(std::istreambuf_iterator<char>(archive), std::istreambuf_iterator<char>());
        if (bytes.empty() || !source.open_archive(bytes.data(), u32(bytes.size()))) {
            std::fprintf(stderr, "Cannot open %s as th14.dat\n", argv[1]);
            return 1;
        }
    }
    Effects effects;
    GameSessionResources session;
    session.effects = &effects;
    assert(session.load_core(source));
    assert(session.core.ascii.scripts.empty() && session.core.text.scripts.empty());
    if (argc == 1) {
        assert(!session.load_core_bootstrap() && !session.error.empty());
        return 0;
    }
    AnmResource signature, ascii, text;
    assert(source.open_anm("ascii_1280.anm", ascii));
    assert(source.open_anm("text.anm", text));
    assert(source.open_anm("sig.anm", signature));
    assert(session.load_core_bootstrap());
    compare(session.core.ascii, ascii);
    compare(session.core.text, text);
}
