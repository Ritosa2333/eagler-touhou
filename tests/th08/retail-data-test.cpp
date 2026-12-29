#include "AnmLibrary.hpp"
#include <algorithm>
#include <cassert>
#include <cstdio>
#include <cstdlib>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#include "TextureJournal.hpp"
// The menu runs before a rollback journal is bound.
namespace th08::multiplayer {
bool TextureJournal::Touch(u32, bool) { std::abort(); }
bool TextureJournal::MayMutate() { std::abort(); }
} // namespace th08::multiplayer
#endif
using namespace th08;

namespace {
struct BoundedSource final : ArchiveSource {
    explicit BoundedSource(const std::vector<u8> &bytes) : input(bytes), length(bytes.size()) {}
    const std::vector<u8> &input;
    u32 length, largest = 0;
    bool fail_read = false;
    u32 size() const override { return length; }
    bool read(u32 offset, u8 *out, u32 count) override {
        largest = std::max(largest, count);
        if (offset > length || count > length - offset || (fail_read && offset != 0))
            return false;
        std::memcpy(out, input.data() + offset, count);
        return true;
    }
};

void compare_stream(Archive &memory, BoundedSource &file) {
    Archive stream;
    assert(stream.open(file));
    assert(!memory.contents().empty() && memory.contents().size() == stream.contents().size());
    unsigned long long compared = 0;
    for (const auto &entry : memory.contents()) {
        for (bool decrypt : {false, true}) {
            std::vector<u8> a, b;
            assert(memory.read(entry.name.c_str(), a, decrypt));
            assert(stream.read(entry.name.c_str(), b, decrypt));
            assert(a == b);
            compared += a.size();
        }
    }
    assert(file.largest < file.size());
    const auto *name = memory.contents().front().name.c_str();
    // Allow the header through, fail the payload and then the index itself.
    file.fail_read = true;
    std::vector<u8> output{1, 2, 3};
    assert(!stream.read(name, output) && output.empty());
    assert(!stream.open(file) && stream.contents().empty() && !stream.read(name, output));
    file.fail_read = false;
    file.length = 8;
    assert(!stream.open(file));
    file.length = file.input.size();
    assert(stream.open(file) && stream.read(name, output));
    std::printf("%zu entries, %llu bytes compared, largest read %u\n", memory.contents().size(), compared,
                file.largest);
}
u32 checks = 0;
bool same(AnmLibrary &original, TextureStore &source, AnmLibrary &cached, TextureStore &target) {
    const auto *a = original.get(20);
    const auto *b = cached.get(20);
    if (!a || !b)
        return false;
    if (a->spriteCount != b->spriteCount || a->scriptCount != b->scriptCount ||
        a->totalEntries != b->totalEntries || a->numberEntriesToBeLoaded != b->numberEntriesToBeLoaded)
        return false;
    for (u32 i = 0; i < a->spriteCount; ++i) {
        auto x = a->sprites[i], y = b->sprites[i];
        x.texture = y.texture = 0;
        if (std::memcmp(&x, &y, sizeof(x)))
            return false;
        ++checks;
    }
    for (u32 i = 0; i < a->scriptCount; ++i) {
        if (reinterpret_cast<const u8 *>(a->scripts[i]) - static_cast<const u8 *>(a->rawData) !=
            reinterpret_cast<const u8 *>(b->scripts[i]) - static_cast<const u8 *>(b->rawData))
            return false;
        ++checks;
    }
    const auto *x = static_cast<const AnmTextureEntry *>(a->textures);
    const auto *y = static_cast<const AnmTextureEntry *>(b->textures);
    for (i32 i = 0; i < a->totalEntries; ++i) {
        const auto *p = source.get(x[i].texture);
        const auto *q = target.get(y[i].texture);
        if (bool(p) != bool(q))
            return false;
        if (p && (p->image.format != q->image.format || p->image.width != q->image.width ||
                  p->image.height != q->image.height || p->image.pixels != q->image.pixels ||
                  p->priority != q->priority || p->render_target != q->render_target))
            return false;
        ++checks;
    }
    return true;
}
} // namespace

int main() {
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
#endif
    std::vector<u8> input;
    u8 block[65536];
    while (auto n = std::fread(block, 1, sizeof block, stdin)) {
        assert(input.size() + n <= 64 * 1024 * 1024);
        input.insert(input.end(), block, block + n);
    }
    assert(std::feof(stdin) && !std::ferror(stdin));
    Archive archive;
    assert(archive.open(input.data(), input.size()));
    BoundedSource file(input);
    compare_stream(archive, file);
    arithmetic_mode(Precision::Single, Rounding::NearestEven);
    std::vector<std::vector<u8>> files;
    for (const char *name : {"title01.anm", "result00.anm", "resulttext.anm", "music00.anm"}) {
        assert(archive.read(name, files.emplace_back()));
    }
    for (bool reduced : {false, true}) {
        TextureStore source, target;
        AnmLibrary original(source), cached(target);
        original.force_16bit = cached.force_16bit = reduced;
        for (const auto &bytes : files)
            if (!cached.preload(bytes.data(), bytes.size()))
                return 1;
        if (cached.preload_count() != 4)
            return 2;
        const u32 resident_count = target.live_count();
        if (!resident_count)
            return 7;
        for (const auto &bytes : files)
            for (u32 round = 0; round < 3; ++round) {
                const bool deferred = round == 1;
                if (!original.load(20, bytes.data(), bytes.size(), deferred) ||
                    !cached.load(20, bytes.data(), bytes.size(), deferred) ||
                    !same(original, source, cached, target))
                    return 3;
                while (cached.get(20)->numberEntriesToBeLoaded) {
                    if (!original.postload(20) || !cached.postload(20) ||
                        !same(original, source, cached, target))
                        return 4;
                }
                auto *changed = cached.get(20);
                if (changed->spriteCount)
                    changed->sprites[0].widthPx = -123;
                static_cast<u8 *>(changed->rawData)[0] ^= 0xff;
                const auto *textures = static_cast<const AnmTextureEntry *>(changed->textures);
                for (i32 i = 0; i < changed->totalEntries; ++i) {
                    auto *texture = target.get(textures[i].texture);
                    if (texture && !texture->image.pixels.empty())
                        texture->image.pixels[0] ^= 0x80;
                }
                // A second live instance cannot alias writable texture contents.
                if (!cached.load(21, bytes.data(), bytes.size()))
                    return 8;
                const auto *other = static_cast<const AnmTextureEntry *>(cached.get(21)->textures);
                for (i32 i = 0; i < changed->totalEntries; ++i)
                    if (textures[i].texture == other[i].texture)
                        return 9;
                cached.release(21);
                cached.release(20);
                original.release(20);
                if (source.live_count() || target.live_count() != resident_count)
                    return 5;
            }
        if (cached.preload_hits() != 24 || !cached.resident_hits())
            return 6;
        cached.clear_preloads();
        if (target.live_count())
            return 10;
    }
    std::printf("{\"passed\":true,\"comparisons\":%u,\"formats\":2,\"animations\":4,\"loads\":24}\n",
                checks);
    return 0;
}
