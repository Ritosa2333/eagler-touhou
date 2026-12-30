#include "AnmIdx.hpp"
#include "AnmManager.hpp"
#include "FileSystem.hpp"
#include "GameErrorContext.hpp"
#include "Localization.hpp"
#include "Supervisor.hpp"
#include "TextHelper.hpp"
#include <SDL3_image/SDL_image.h>

#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

// Keep the manager, localization, animation and upload paths intact. Only the
// disk, image decoder, software surfaces and graphics device stop at this test.
Supervisor g_Supervisor{};
GameErrorContext g_GameErrorContext;
const char *GameErrorContext::Log(const char *, ...) { return nullptr; }
const char *GameErrorContext::Fatal(const char *, ...) { return nullptr; }
u32 g_LastFileSize;
bool g_LastFileWasRuntimeOverride;
static int opens;

static u8 *readFixture(const char *data)
{
    g_LastFileSize = std::strlen(data);
    auto bytes = static_cast<u8 *>(std::malloc(g_LastFileSize));
    std::memcpy(bytes, data, g_LastFileSize);
    return bytes;
}

u8 *FileSystem::OpenRuntimeOverride(const char *path)
{
    assert(std::strcmp(path, "localization/options.json") == 0);
    return readFixture(R"({"fontFile":"font.ttf"})");
}

u8 *FileSystem::OpenFile(const char *path, i32)
{
    ++opens;
    if (std::strcmp(path, "ti_bosstitle.png") == 0) return readFixture("T");
    if (std::strcmp(path, "ti_bossname.png") == 0) return readFixture("N");
    return nullptr;
}

SDL_Surface *SDLCALL SDL_CreateSurface(int width, int height, SDL_PixelFormat format)
{
    auto surface = new SDL_Surface{};
    surface->w = width;
    surface->h = height;
    surface->format = format;
    surface->pitch = width * 4;
    surface->pixels = std::calloc(height, surface->pitch);
    return surface;
}

SDL_Surface *SDLCALL SDL_CreateSurfaceFrom(int, int, SDL_PixelFormat, void *, int) { std::abort(); }

void SDLCALL SDL_DestroySurface(SDL_Surface *s)
{
    std::free(s->pixels);
    delete s;
}

SDL_IOStream *SDLCALL SDL_IOFromMem(void *data, size_t) { return static_cast<SDL_IOStream *>(data); }

SDL_Surface *SDLCALL IMG_Load_IO(SDL_IOStream *data, bool)
{
    auto surface = SDL_CreateSurface(384, 64, SDL_PIXELFORMAT_RGBA32);
    *static_cast<u8 *>(surface->pixels) = *reinterpret_cast<u8 *>(data);
    return surface;
}

SDL_Surface *SDLCALL SDL_ConvertSurface(SDL_Surface *s, SDL_PixelFormat format)
{
    auto copy = SDL_CreateSurface(s->w, s->h, format);
    std::memcpy(copy->pixels, s->pixels, s->h * s->pitch);
    return copy;
}

bool SDLCALL SDL_FillSurfaceRect(SDL_Surface *, const SDL_Rect *, Uint32) { return true; }
bool SDLCALL SDL_StretchSurface(SDL_Surface *src, const SDL_Rect *, SDL_Surface *dst, const SDL_Rect *, SDL_ScaleMode)
{
    *static_cast<u8 *>(dst->pixels) = *static_cast<u8 *>(src->pixels);
    return true;
}

bool SDLCALL SDL_SetSurfaceColorKey(SDL_Surface *, bool, Uint32) { std::abort(); }
const SDL_PixelFormatDetails *SDLCALL SDL_GetPixelFormatDetails(SDL_PixelFormat) { std::abort(); }
Uint32 SDLCALL SDL_MapRGB(const SDL_PixelFormatDetails *, const SDL_Palette *, Uint8, Uint8, Uint8) { std::abort(); }

struct Device final : ZunGraphics
{
    u32 next = 7;
    u32 bound = 0;
    u32 drawn = 0;
    u32 uploaded = 0;
    int binds = 0, releases = 0;
    std::vector<u32> deleted;

    GfxTextureHandle CreateTexture() override { return next++; }
    void BindTexture(GfxTextureHandle handle) override { bound = handle.id; ++binds; }
    void DeleteTexture(GfxTextureHandle handle) override
    {
        ++releases;
        if (!handle.id) return;
        assert(g_AnmManager->currentTexture.id != handle.id);
        if (bound == handle.id) bound = 0;
        deleted.push_back(handle.id);
    }
    void SetTextureImage(u32, u32, PixelFormat, PixelDataType, const void *) override {}
    void SetTextureSubImage(i32 x, i32 y, i32 width, i32 height, const void *pixels) override
    {
        assert(drawn == 32 && bound == 7 && g_AnmManager->currentTexture.id == bound);
        assert(x == 0 && y == 2 && width == 4 && height == 3);
        assert(*static_cast<const u8 *>(pixels) == 0x71);
        uploaded = bound;
    }
    void DrawPrimitiveUP(PrimitiveType, i32 count, const void *, i32) override
    {
        assert(count == 2);
        drawn = bound;
    }
    void SetTextureArg(TextureArg) override {}
    void SetColorOp(TextureOpComponent, ColorOp) override {}
    void Exit() override {}
    RendererType GetType() override { return {}; }
    void BeginFrame() override {}
    void EndFrame() override {}
    void SetFogRange(f32, f32) override {}
    void SetFogColor(ZunColor) override {}
    void SetTextureFactor(ZunColor) override {}
    void SetTransformMatrix(TransformMatrix, const ZunMatrix &) override {}
    void SetTextureFilter() override {}
    void GetViewport(ZunViewport &) override {}
    void SetViewport(const ZunViewport &) override {}
    void Enable(Capabilities) override {}
    void Disable(Capabilities) override {}
    void SetBlendMode(BlendMode, BlendMode) override {}
    void SetDepthMask(bool) override {}
    void SetDepthFunc(DepthFunc) override {}
    void SetClearDepth(f32) override {}
    void SetClearColor(ZunColor) override {}
    void SetAlphaTestRef(u8) override {}
    void Clear(u32) override {}
    void ReadPixels(i32, i32, i32, i32, void *) override {}
    void DrawPrimitive(PrimitiveType, i32, i32) override {}
    void SwapBuffers() override {}
};

int main()
{
    static AnmManager manager;
    g_AnmManager = &manager;
    Device gpu;
    g_Supervisor.gfxDevice = &gpu;
    assert(manager.CreateEmptyTexture(0, 8, 8) == ZUN_SUCCESS);
    manager.SetCurrentTexture(manager.textures[0]);
    assert(gpu.bound == 7);

    // Reserve both partners' characters and both portrait pages before loading
    // the translated boss title. The loader changes the real device binding.
    constexpr int seats[] = {ANM_FILE_PLAYER2, ANM_FILE_PLAYER3, ANM_FILE_FACE2,
                             ANM_FILE_FACE2 + 1, ANM_FILE_FACE3, ANM_FILE_FACE3 + 1};
    for (int i = 0; i < 6; ++i)
    {
        assert(seats[i] == 250 + i);
        assert(manager.CreateEmptyTexture(seats[i], 2, 2) == ZUN_SUCCESS);
    }
    gpu.next = 31;
    AnmVm title{}, name{};
    assert(Localization::ApplyBossTitleImage(&title, 1, 0));
    assert(Localization::ApplyBossNameImage(&name, 1, 0));
    assert(opens == 2 && title.visible && name.visible);
    assert(title.sprite->sourceFileIndex == 248 && name.sprite->sourceFileIndex == 249);
    assert(*static_cast<u8 *>(manager.imageDataArray[248]) == 'T');
    assert(*static_cast<u8 *>(manager.imageDataArray[249]) == 'N');
    for (int i = 0; i < 6; ++i) assert(manager.textures[seats[i]].id == 8u + i);
    assert(gpu.bound == 32 && manager.currentTexture.id == 7);

    TextHelper text;
    assert(text.AllocateBuffer(8, 8));
    *static_cast<u8 *>(text.buffer->pixels) = 0x71;
    for (int cached : {7, 32})
    {
        manager.SetTexture(cached);
        gpu.BindTexture(32);
        gpu.drawn = gpu.uploaded = 0;
        manager.spritesToDraw = 1;
        assert(text.CopyTextToTexture(2, 4, 4, 3, 3, 7));
        assert(gpu.uploaded == 7 && !manager.spritesToDraw);
    }
    manager.ReleaseTexture(248);
    assert(manager.currentTexture.id == 7 && gpu.bound == 7);
    manager.ReleaseTexture(0);
    assert(!manager.currentTexture && !gpu.bound && !manager.textures[0]);
    assert(!manager.imageDataArray[0] && !manager.textureWidths[0] &&
           !manager.textureHeights[0] && !manager.texturePitches[0]);

    // Recycled names must be rebound even when a loader used a different
    // texture in the meantime. Atlas deletion has its own invalidation path.
    gpu.next = 7;
    assert(manager.CreateEmptyTexture(0, 4, 4) == ZUN_SUCCESS);
    gpu.BindTexture(32);
    manager.SetCurrentTexture(manager.textures[0]);
    assert(gpu.bound == 7);
    gpu.next = 40;
    manager.spriteAtlasTextures[0] = gpu.CreateTexture();
    manager.SetCurrentTexture(manager.spriteAtlasTextures[0]);
    manager.ReleaseTexture(0);
    assert(!manager.currentTexture && !manager.spriteAtlasTextures[0]);
    assert((gpu.deleted == std::vector<u32>{31, 7, 40, 7}));

    const int binds = gpu.binds, releases = gpu.releases;
    AnmRawEntry entry{};
    entry.version = 2;
    entry.textureIdx = 18;
    for (int invalid : {-1, MAX_ANM_FILES})
    {
        assert(manager.LoadAnm(invalid, &entry, 0, 0) == ZUN_ERROR);
        assert(entry.textureIdx == 18);
        assert(manager.LoadTexture(invalid, "outside", 0) == ZUN_ERROR);
        assert(manager.LoadTextureAlphaChannel(invalid, "outside") == ZUN_ERROR);
        assert(manager.LoadTextureEmbedded(invalid, nullptr) == ZUN_ERROR);
        assert(manager.CreateEmptyTexture(invalid, 2, 2) == ZUN_ERROR);
        manager.ReleaseTexture(invalid);
    }
    assert(gpu.binds == binds && gpu.releases == releases && opens == 2);
    manager.ReleaseTexture(249);
    for (int slot : seats) manager.ReleaseTexture(slot);
    std::puts("TH07 localized boss images, font upload, texture reuse and multiplayer slots");
}
