#pragma once
#include <eagler/wasm/Export.hpp>
#include <SDL3/SDL.h>
#ifdef __ANDROID__
#include <eagler/presentation/AndroidDisplayTiming.hpp>
#endif
#include "GraphicsState.hpp"
#include <GLES3/gl3.h>
#include <array>
#include <cstdint>
#include <map>
#include <vector>
#include <string>

// Semantic GLES renderer shared by the two games. Matrices and vertices stay
// in C++; only resource decoding knows the original file format codes.
struct ImDrawData;
namespace touhou::sdl {
using u32=uint32_t;using i32=int32_t;using u8=uint8_t;
using namespace touhou::graphics;
struct Surface {u32 handle=0,width=0,height=0;PixelFormat format=PixelFormat::Bgra8;u32 pitch=0;u8* data=nullptr;u32 size=0,version=0,renderScale=1;};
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
#ifdef __ANDROID__
    eagler::presentation::AndroidDisplayTiming display_timing;
#endif
    // Opt in after validating the host's texture-edit flush boundaries.
    bool staged_uploads=false;
    bool additive_batches=false;
    // Defer depth clears until a draw actually consumes depth. Opt-in hosts
    // must route depth operations through this renderer (no external GL writes).
    bool lazy_depth_clears=false;
    Renderer(int version,Resolve,void*);~Renderer();
    bool initialize();void flush();void discard();bool commit();
    bool presentation_pending()const noexcept{return pending!=0;}
    PipelineState& pipeline() override { return state.pipeline; }
    void transform(MatrixKind,const void*);void viewport(const Viewport&);
    void draw(Topology primitive,u32 count,const void*,u32 stride,const void* indices=nullptr,IndexType indexFormat=IndexType::UInt16);
    void draw_batch(u32 count,const void*,u32 stride);
    void draw_quads(u32 count,const void*,u32 stride);
    void clear(u32 flags,u32 color,float depth,u32 stencil,const i32* rects=nullptr,u32 count=0);
    void copy(u32 source,const i32* rect,u32 target,const i32* point);
    bool resample(u32,const i32*,u32,const i32*,const float*,u32,u32);
    void changed(u32,u32,const std::array<u32,4>&);void read(u32);void release(u32);void present(u32);void prepare(u32);
#if TH_ENABLE_THPRAC
    void render_imgui(const ImDrawData*,u32 target);
#endif
    const char* error()const{return failure.c_str();}
    int version;Resolve resolve;void* owner;
private:
    struct GPU {GLuint texture=0,framebuffer=0;u32 version=~0u,dirtyBase=~0u,renderScale=1;std::array<u32,4> dirty{};bool rendered=false;GLuint attached=~0u;std::array<GLint,4> sampler{};};
    struct DepthClear {u32 target;std::array<i32,4> rect;float value;};
    struct Depth {GLuint buffer=0;bool stencil=false;std::vector<DepthClear> pending;};
    struct Uniform {GLint location=-1;std::array<float,16> value{};int count=-1;};
    struct Program {GLuint id=0;std::array<Uniform,28> uniforms{};};
    struct Stream {GLuint id=0;u32 size=0,used=0,frame=~0u;};
    SDL_Window* window=nullptr;SDL_GLContext context=nullptr;
    std::map<u32,GPU> surfaces;std::map<u32,Depth> depths;std::map<std::array<u32,10>,Program> programs;
    GLuint vertex=0,currentProgram=0,boundTexture=~0u,readFramebuffer=~0u,drawFramebuffer=~0u;
    struct Layout {GLuint vao=0,elements=0;u32 instanceBase=~0u;};
    std::map<std::array<u32,6>,Layout> layouts;
    GLuint currentLayout=0,boundArrayBuffer=~0u;
#if TH_ENABLE_THPRAC
    GLuint imguiProgram=0,imguiVao=0,imguiVbo=0,imguiEbo=0,imguiFontTexture=0;
    GLint imguiProjMtx=-1,imguiTexture=-1;
#endif
    GLuint resampleProgram=0,resampleVao=0,weightTexture=0;
    Program generic{};bool warming=true,buildingGeneric=false;Program* program=nullptr;
    std::array<u32,10> selectedProgramKey{2}; // The texture field in a valid key is 0 or 1.
    Stream vertices{},indices{},instances{};GLuint quadIndices=0;u32 quadIndexCapacity=0;State batchState{};
    std::vector<u8> batchBytes,batchScratch,quad,worlds,pixels;Topology batchTopology=Topology::Triangles;bool batching=false,instancing=false;
    u32 batchCount=0,pending=0;std::string failure;
    struct QueuedDraw {State state;Topology topology;u32 count,offset,size,instanceOffset,instanceSize;bool quads=false;};
    std::vector<QueuedDraw> queuedDraws;std::vector<u8> vertexArena,instanceArena,compactVertices,compactInstances;
    struct MergeGroup {size_t first,last;};
    struct MergeSlot {u32 fingerprint;size_t group;};
    std::vector<MergeGroup> mergeGroups;std::vector<size_t> mergeNext;
    std::vector<MergeSlot> mergeSlots;
    std::vector<QueuedDraw> orderedDraws;
    bool draining=false;u32 vertexUploadBase=0,drawOffset=0,instanceOffset=0;
    void flush_batch();void drain();
    GPU& surface(u32);GPU& target(u32,u32);void issue(const State&,Topology,u32,const void*,u32,const void*,IndexType,const void*,u32,bool quads=false);
    void bind_texture(GLuint);void bind_framebuffer(GLenum,GLuint);void bind_array_buffer(GLuint);
    void flush_depth(u32,u32 preferredTarget=0);void queue_depth(float,const i32*,u32);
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
