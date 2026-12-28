#include "GraphicsDevice.hpp"
#include "RuntimeHost.hpp"
#include "WorldState.hpp"
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <memory>

namespace {
using Device = th09::sdl::GraphicsDevice;
using Checkpoint = th09::multiplayer::WorldState;
using th09::u32;
using th09::u8;

u32 queuedTexture;
std::vector<u8> submitted;

void require(bool ok, const char* what) {
    if (!ok) {
        std::fprintf(stderr, "%s\n", what);
        std::exit(1);
    }
}

auto surface(Device& device, u32 id) {
    return device.backend.resolve(device.backend.owner, id);
}

void writeText(Device& device, u32 id, u8 value) {
    auto& pixels = device.pixels(id)->pixels;
    const auto previous = pixels;
    queuedTexture = id;
    submitted.clear();
    device.before_text(id);
    std::fill(pixels.begin(), pixels.end(), value);
    device.changed(id);
    require(submitted == previous, "pending draw lost its original pixels");
}

void expectPixels(Device& device, u32 id, u8 value) {
    const auto image = surface(device, id);
    require(image.size == 8 && std::all_of(image.data, image.data + image.size,
        [value](u8 byte) { return byte == value; }), "wrong texture after rollback");
}
}

namespace th09::RuntimeHost {
bool ReadFile(const char*, std::vector<u8>&) { return false; }
void Log(const char*, ...) {}
}

namespace touhou::sdl {
State::State() = default;
Renderer::Renderer(int v, Resolve r, void* p) : version(v), resolve(r), owner(p) {}
Renderer::~Renderer() = default;
bool Renderer::initialize(const char*) { return true; }
void Renderer::flush() {
    const auto image = resolve(owner, queuedTexture);
    if (image.data) submitted.assign(image.data, image.data + image.size);
}
void Renderer::clear(u32, u32, float, u32, const i32*, u32) {}
void Renderer::transform(MatrixKind, const void*) {}
void Renderer::viewport(const Viewport&) {}
void Renderer::prepare(u32) {}
void Renderer::present(u32) {}
void Renderer::release(u32) {}
void Renderer::draw(Topology, u32, const void*, u32, const void*, IndexType) {}
void Renderer::draw_batch(u32, const void*, u32) {}
}

int main() {
    Device device;
    th09::AnmTextureSource source;
    source.empty = true;
    source.width = 2;
    source.height = 1;
    const auto left = device.create(source, nullptr, 0).handle;
    const auto right = device.create(source, nullptr, 0).handle;
    require(left && right && left != right, "two text textures required");
    writeText(device, left, 11);
    writeText(device, right, 22);
    const auto first = std::make_unique<Checkpoint>();
    const auto second = std::make_unique<Checkpoint>();

    require(first->Begin(), "first frame");
    device.checkpoint = first.get();
    writeText(device, left, 33);
    writeText(device, left, 44);
    device.checkpoint = nullptr;
    require(first->Seal(), "seal first frame");
    expectPixels(device, left, 44);
    expectPixels(device, right, 22);

    require(second->Begin(), "second frame");
    device.checkpoint = second.get();
    writeText(device, right, 55);
    writeText(device, left, 66);
    device.checkpoint = nullptr;
    require(second->Seal(), "seal second frame");
    const auto leftVersion = surface(device, left).version;
    const auto rightVersion = surface(device, right).version;
    Checkpoint* history[] = {second.get(), first.get()};
    require(Checkpoint::RestoreAll(history, 2), "restore both frames");
    expectPixels(device, left, 11);
    expectPixels(device, right, 22);
    require(surface(device, left).version != leftVersion &&
            surface(device, right).version != rightVersion, "renderer kept a stale texture");

    writeText(device, right, 77);
    require(first->Begin(), "reuse first frame");
    device.checkpoint = first.get();
    writeText(device, right, 88);
    device.checkpoint = nullptr;
    require(first->Restore(), "restore unsealed frame");
    expectPixels(device, right, 77);
    expectPixels(device, left, 11);
}
