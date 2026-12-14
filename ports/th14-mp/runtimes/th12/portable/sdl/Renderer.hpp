#pragma once
#include <eagler/wasm/Export.hpp>
#include <SDL3/SDL.h>
#include "GraphicsState.hpp"
#include <GLES3/gl3.h>
#include <array>
#include <cstdint>
#include <map>
#include <vector>
#include <string>
#if defined(TH_NATIVE_PLATFORM) && defined(PORT_TITLE) && PORT_TITLE == 14
#include <memory>
#endif
#if defined(PORT_TITLE) && PORT_TITLE == 14 && defined(TH14_ENABLE_THPRAC)
struct ImDrawData;
#endif

// Semantic GLES renderer shared by the two games. Matrices and vertices stay
// in C++; only resource decoding knows the original file format codes.
namespace touhou::sdl {
class WebGpuRenderer;
using u32=uint32_t;using i32=int32_t;using u8=uint8_t;
using namespace touhou::graphics;
struct Surface {u32 handle=0,width=0,height=0;PixelFormat format=PixelFormat::Bgra8;u32 pitch=0;u8* data=nullptr;u32 size=0,version=0;};
struct Viewport {u32 x=0,y=0,width=640,height=480;float min=0,max=1;};
struct Statistics {u32 calls=0,batches=0,uploadBytes=0,readBytes=0,frames=0,presentations=0,bufferReplacements=0,bufferSubUpdates=0,vertexUploadBytes=0,directBytes=0,copiedBytes=0,layoutSetups=0,textureBinds=0,framebufferBinds=0,programCompiles=0,genericBatches=0,resamples=0;};
struct State {
    PipelineState pipeline{};
    std::array<std::array<float,16>,4> matrix{};
    Viewport viewport{};u32 texture=0,target=0,depth=0,stride=0;VertexAttributes layout{};
    State();
};
class Renderer : public StateCommands {
public:
    using Resolve=Surface(*)(void*,u32);
    Statistics stats{};State state{};bool defer=false;
    Renderer(int version,Resolve,void*);~Renderer();
    bool initialize();void flush();void discard();bool commit();
#if defined(PORT_TITLE) && PORT_TITLE == 14 && defined(TH14_ENABLE_THPRAC)
    void render_imgui(const ::ImDrawData*,u32);
#endif
#if defined(__EMSCRIPTEN__) && defined(PORT_TITLE) && PORT_TITLE == 14
    bool browser_draw_backpressured();
#endif
    PipelineState& pipeline() override { return state.pipeline; }
    void transform(MatrixKind,const void*);void viewport(const Viewport&);
    void draw(Topology primitive,u32 count,const void*,u32 stride,const void* indices=nullptr,IndexType indexFormat=IndexType::UInt16);
    void draw_batch(u32 count,const void*,u32 stride);
#if defined(TH_NATIVE_PLATFORM) && defined(PORT_TITLE) && PORT_TITLE == 14
    void draw_quads(u32 count,const void*,u32 stride);
#endif
    void clear(u32 flags,u32 color,float depth,u32 stencil,const i32* rects=nullptr,u32 count=0);
    void copy(u32 source,const i32* rect,u32 target,const i32* point);
    bool resample(u32,const i32*,u32,const i32*,const float*,u32,u32);
    void read(u32);void release(u32);void present(u32);void prepare(u32);
    const char* error()const{return failure.c_str();}
    const float* alpha_boundaries()const{return alphaBoundaries.data();}
    SDL_Window* native_window()const{return window;}
    int version;Resolve resolve;void* owner;
private:
#if defined(TH_NATIVE_PLATFORM) && defined(PORT_TITLE) && PORT_TITLE == 14
    struct NativeQuadCrop;
    std::unique_ptr<NativeQuadCrop> nativeQuadCrop;
#endif
#ifdef TH14_WEBGPU_BACKEND
    WebGpuRenderer* webGpu=nullptr;
#endif
    struct GPU {
        GLuint texture=0,framebuffer=0;
        u32 version=~0u;
        bool rendered=false;
        GLuint attached=~0u;
        std::array<GLint,4> sampler{};
#if defined(PORT_TITLE) && PORT_TITLE == 14
        struct ColorClear {
            std::array<i32,4> rect{};
            u32 color=0;
            bool pending=false,dither=false;
        } colorClear;
#endif
    };
    struct Depth {GLuint buffer=0;bool stencil=false;};
    struct Uniform {GLint location=-1;std::array<float,16> value{};int count=-1;};
    using ProgramKey = std::array<u32,10>;
    struct Program {GLuint id=0;std::array<Uniform,28> uniforms{};};
    struct Stream {GLuint id=0;u32 size=0,used=0,frame=~0u;};
    SDL_Window* window=nullptr;SDL_GLContext context=nullptr;
    std::map<u32,GPU> surfaces;std::map<u32,Depth> depths;std::map<ProgramKey,Program> programs;
    GLuint vertex=0,currentProgram=0,boundTexture=~0u,readFramebuffer=~0u,drawFramebuffer=~0u;
    std::map<std::array<u32,6>,GLuint> layouts;GLuint currentLayout=0;
    GLuint resampleProgram=0,resampleVao=0,weightTexture=0;
#if defined(PORT_TITLE) && PORT_TITLE == 14 && defined(TH14_ENABLE_THPRAC)
    GLuint imguiProgram=0,imguiVao=0,imguiVbo=0,imguiEbo=0,imguiFontTexture=0;
    GLint imguiProjMtx=-1,imguiTexture=-1;
#endif
    Program generic{};bool warming=true,buildingGeneric=false,parallelStartupCompile=false;Program* program=nullptr;
#ifdef TH14_ASYNC_GLES_STARTUP
    Program genericDepth{};
    ProgramKey linkingKey{};
    GLuint linkingProgram=0;
    bool linkQueued=false,synchronousLinkSlow=false;
    void finish_linking_program();
#endif
    std::array<float,256> alphaBoundaries{};
    Stream vertices{},indices{},instances{};State batchState{};
    std::vector<u8> batchBytes,quad,worlds,pixels;bool batching=false,instancing=false;
#if defined(PORT_TITLE) && PORT_TITLE == 14
    Topology batchTopology=Topology::Triangles;
    std::vector<u8> triangleScratch;
#endif
    u32 batchCount=0,pending=0;std::string failure;
#if defined(__EMSCRIPTEN__) && defined(PORT_TITLE) && PORT_TITLE == 14
    GLsync previousBrowserFrame=nullptr,latestBrowserFrame=nullptr;
    void fence_browser_frame();
#endif
    GPU& surface(u32,bool resolveColor=true);
    GPU& target(u32,u32,bool resolveColor=true);
#if defined(PORT_TITLE) && PORT_TITLE == 14
    void resolve_color_clear(GPU&);
#endif
    void issue(const State&,Topology,u32,const void*,u32,const void*,IndexType,const void*,u32,
               bool clippedGeometry=false,bool expandedInstances=false);
    void bind_texture(GLuint);void bind_framebuffer(GLenum,GLuint);
    GLuint link_program(const ProgramKey&);
    Program program_uniforms(GLuint);
    void select(const State&);void uniform(int,int,const float*);void integer(int,int);
    u32 upload(Stream&,GLenum,const void*,u32,u32);
};
Renderer* current();void set_current(Renderer*);
}

extern "C" {
EAGLER_WASM_EXPORT("sdl_stats") const touhou::sdl::Statistics* sdl_stats();
EAGLER_WASM_EXPORT("sdl_defer") void sdl_defer(int);
EAGLER_WASM_EXPORT("sdl_commit") int sdl_commit();
EAGLER_WASM_EXPORT("sdl_error") const char* sdl_error();
EAGLER_WASM_EXPORT("sdl_version") int sdl_version();
EAGLER_WASM_EXPORT("sdl_ticks") double sdl_ticks();
}
