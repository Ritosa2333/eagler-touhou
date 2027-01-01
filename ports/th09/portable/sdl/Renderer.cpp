#if TH09_NATIVE_OVERLAY
#include "../../desktop/DesktopOverlay.hpp"
#endif
#include "Renderer.hpp"
#include <eagler/presentation/SdlWindowSwap.hpp>
#include <eagler/presentation/SdlGameViewport.hpp>
#ifdef __ANDROID__
#include <eagler/presentation/AndroidSurface.hpp>
#endif
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#endif
#if defined(EAGLER_WEB_ROOM_HUD) || TH09_NATIVE_ROOM
#include <eagler/overlay/RoomChat.hpp>
#endif
#ifndef __EMSCRIPTEN__
#include <eagler/presentation/SdlLinkedGles.hpp>
#endif
#include "Shaders.hpp"
#include "ResampleShader.hpp"
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif
#include <algorithm>
#include <cmath>
#include <cstring>
#include <cstdio>
#include <cstdlib>
#include <string_view>
#if defined(_WIN32) && !defined(__EMSCRIPTEN__)
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif
#ifndef __EMSCRIPTEN__
#include <eagler/presentation/SdlFullscreen.hpp>
#include <eagler/presentation/SdlSwapInterval.hpp>
#endif

// Coarse TH09 development probes; no title dependency or clocks in other
// builds. Draw order, storage lifetime and existing GL statistics are intact.
#include "../../web/cpp/sdl/PerformanceDiagnostics.hpp"

#ifdef __EMSCRIPTEN__
EM_JS(int, touhou_clip_control, (), {
  const e=GL.currentContext.GLctx.getExtension('EXT_clip_control');
  if(e)e.clipControlEXT(e.LOWER_LEFT_EXT,e.ZERO_TO_ONE_EXT);return !!e;
});
#else
static int touhou_clip_control() { return 0; }
#endif
namespace touhou::sdl {
namespace {
Renderer* active=nullptr;
// One SDL GL context is active per Wasm module. Cache only states owned here;
// clear() also updates the write masks so a later draw restores them correctly.
struct DrawStateCache {
 PipelineState pipeline{};Viewport viewport{};bool valid=false,has_viewport=false;
} drawState;
constexpr std::array<float,16> identity{1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1};
constexpr u32 instanceMatrixBytes=sizeof(identity),instanceStride=2*instanceMatrixBytes+sizeof(u32);
float bits(u32 n){float f;std::memcpy(&f,&n,4);return f;}
std::array<float,4> color(u32 n){return {float(n>>16&255)/255,float(n>>8&255)/255,float(n&255)/255,float(n>>24)/255};}
bool precombined(const State& state){
 if(state.layout.screen)return false;
 const auto& p=state.matrix[2];
 return !state.pipeline.fog||(!state.pipeline.rangeFog&&p[3]==0&&p[7]==0&&p[11]==1&&p[15]==0);
}
std::array<float,16> multiply(const std::array<float,16>& a,const std::array<float,16>& b){
 std::array<float,16> result;
 for(u32 row=0;row<4;++row)for(u32 column=0;column<4;++column)
   result[row*4+column]=((a[row*4]*b[column]+a[row*4+1]*b[4+column])+a[row*4+2]*b[8+column])+a[row*4+3]*b[12+column];
 return result;
}
std::array<float,16> combined_transform(const State& state){return multiply(multiply(state.matrix[0],state.matrix[1]),state.matrix[2]);}
void replace(std::string& s,const std::string& a,const std::string& b){size_t p=0;while((p=s.find(a,p))!=std::string::npos){s.replace(p,a.size(),b);p+=b.size();}}
GLuint shader(GLenum type,const std::string& source){GLuint s=glCreateShader(type);const char* p=source.c_str();glShaderSource(s,1,&p,nullptr);glCompileShader(s);GLint ok=0;glGetShaderiv(s,GL_COMPILE_STATUS,&ok);if(!ok){char log[2048];glGetShaderInfoLog(s,sizeof(log),nullptr,log);std::fprintf(stderr,"SDL shader: %s\n",log);std::abort();}return s;}

bool equal(const State& a,const State& b,bool world=false){
 if(a.layout!=b.layout||a.stride!=b.stride||a.texture!=b.texture||a.target!=b.target||a.depth!=b.depth||std::memcmp(&a.viewport,&b.viewport,sizeof(Viewport)))return false;
 if(!a.pipeline.compatible(b.pipeline,world))return false;
 if(world){for(int i=1;i<3;i++)if(a.matrix[i]!=b.matrix[i])return false;}
 else if(!a.layout.screen&&a.matrix!=b.matrix)return false;
 return true;
}
}
Renderer* current(){return active;}void set_current(Renderer* r){active=r;}
State::State(){for(auto& m:matrix)m=identity;}
Renderer::Renderer(int v,Resolve r,void* p):version(v),resolve(r),owner(p){}
#ifndef __EMSCRIPTEN__
namespace {
#ifdef _WIN32
bool read_windows_display_mode(SDL_DisplayID display, DEVMODEW& mode) {
    const auto monitor = static_cast<HMONITOR>(
        SDL_GetPointerProperty(SDL_GetDisplayProperties(display), SDL_PROP_DISPLAY_WINDOWS_HMONITOR_POINTER, nullptr));
    MONITORINFOEXW info{};
    info.cbSize = sizeof(info);
    if (!monitor || !GetMonitorInfoW(monitor, &info)) return false;
    mode.dmSize = sizeof(mode);
    return EnumDisplaySettingsW(info.szDevice, ENUM_CURRENT_SETTINGS, &mode) != FALSE;
}
#endif

void apply_desktop_display_mode(SDL_Window* window) {
    const char* configured = SDL_getenv("EAGLER_DESKTOP_DISPLAY_MODE");
    const std::string_view mode = configured ? configured : "windowed";
    if (mode != "borderless" && mode != "exclusive") return;

    SDL_DisplayMode exclusiveMode{};
    const bool exclusive = mode == "exclusive";
    const auto display = SDL_GetDisplayForWindow(window);
#ifdef _WIN32
    DEVMODEW original{};
#endif
    if (exclusive) {
        // Keep the desktop refresh rate when the exclusive resolution supports it.
        if (!SDL_GetClosestFullscreenDisplayMode(display, 640, 480, 0.0f, false, &exclusiveMode)) {
            SDL_LogWarn(SDL_LOG_CATEGORY_VIDEO, "Exclusive fullscreen unavailable, using a window: %s", SDL_GetError());
            return;
        }
#ifdef _WIN32
        if (!read_windows_display_mode(display, original)) {
            SDL_LogWarn(SDL_LOG_CATEGORY_VIDEO, "Unable to query the Windows display mode, using a window");
            return;
        }
#endif
    }
    bool applied = SDL_SetWindowFullscreenMode(window, exclusive ? &exclusiveMode : nullptr) &&
        SDL_SetWindowFullscreen(window, true) && eagler::presentation::SdlFullscreen::Sync(window) &&
        (SDL_GetWindowFlags(window) & SDL_WINDOW_FULLSCREEN) &&
        (SDL_GetWindowFullscreenMode(window) != nullptr) == exclusive;
#ifdef _WIN32
    if (applied && exclusive) {
        DEVMODEW actual{};
        applied = read_windows_display_mode(display, actual) &&
            actual.dmPelsWidth == static_cast<DWORD>(exclusiveMode.w) &&
            actual.dmPelsHeight == static_cast<DWORD>(exclusiveMode.h) &&
            (actual.dmPelsWidth != original.dmPelsWidth || actual.dmPelsHeight != original.dmPelsHeight ||
             actual.dmDisplayFrequency != original.dmDisplayFrequency);
        if (applied) {
            SDL_Log("Windows display mode: %lux%lu @ %lu Hz (desktop %lux%lu @ %lu Hz)",
                actual.dmPelsWidth, actual.dmPelsHeight, actual.dmDisplayFrequency,
                original.dmPelsWidth, original.dmPelsHeight, original.dmDisplayFrequency);
        } else {
            SDL_SetError("Windows did not report the requested display mode change");
        }
    }
#endif
    if (applied) return;
    SDL_LogWarn(SDL_LOG_CATEGORY_VIDEO, "Unable to enter %s fullscreen, using a window: %s", mode.data(), SDL_GetError());
    SDL_SetWindowFullscreen(window, false);
    SDL_SetWindowFullscreenMode(window, nullptr);
    SDL_SyncWindow(window);
}
}
#endif

bool Renderer::initialize(const char* title){
#ifndef __EMSCRIPTEN__
 if(!eagler::presentation::SelectLinkedGlesDriver()){failure=SDL_GetError();return false;}
#endif
 if(!SDL_Init(SDL_INIT_VIDEO|SDL_INIT_EVENTS)){failure=SDL_GetError();return false;}
 SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK,SDL_GL_CONTEXT_PROFILE_ES);SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION,3);SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION,0);
 SDL_GL_SetAttribute(SDL_GL_ALPHA_SIZE,0);SDL_GL_SetAttribute(SDL_GL_DEPTH_SIZE,0);SDL_GL_SetAttribute(SDL_GL_STENCIL_SIZE,0);SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER,1);
 window=SDL_CreateWindow(title?title:(version==8?"Touhou 08":"Touhou 10"),640,480,eagler::presentation::SdlGameWindowFlags);if(!window){failure=SDL_GetError();return false;}
#ifndef __ANDROID__
 SDL_SetWindowSize(window,640,480);
#endif
 context=SDL_GL_CreateContext(window);if(!context){failure=SDL_GetError();return false;}
#ifndef __EMSCRIPTEN__
 apply_desktop_display_mode(window);
 if(!eagler::presentation::ConfigureSwapSynchronization()){
     failure=SDL_GetError();
     return false;
 }
#else
 SDL_GL_SetSwapInterval(1);
#endif
 drawState=DrawStateCache{};
 std::string source=vertexSource;if(version==10&&touhou_clip_control()){replace(source,"position.z*2.0-1.0","position.z");replace(source,"gl_Position.z=gl_Position.z*2.0-gl_Position.w;","");}
 vertex=shader(GL_VERTEX_SHADER,source);glGenBuffers(1,&vertices.id);glGenBuffers(1,&indices.id);glGenBuffers(1,&instances.id);
 glActiveTexture(GL_TEXTURE0);buildingGeneric=true;select(State{});generic=*program;programs.clear();buildingGeneric=false;
 State warm;for(int i=0;i<4;i++){warm.texture=i!=2;auto& p=warm.pipeline;p.alphaTest=true;p.fog=i==3;p.alphaCompare=Compare::GreaterEqual;p.color.operation=p.alpha.operation=(i==0||i==3)?ColorOperation::Multiply:ColorOperation::First;p.color.first=p.alpha.first={(i==0||i==3)?ArgumentSource::Texture:ArgumentSource::Diffuse};p.color.second=p.alpha.second={i==3?ArgumentSource::Factor:ArgumentSource::Diffuse};select(warm);}
 // Compile the game combiner families before the first frame. Rare asset
 // combinations use a prelinked uniform program instead of compiling in draw.
 for(bool texture:{false,true})for(bool alpha:{false,true})for(bool fog:{false,true})for(auto op:{ColorOperation::First,ColorOperation::Multiply})for(auto second:{ArgumentSource::Diffuse,ArgumentSource::Factor}){
   warm.texture=texture;auto& p=warm.pipeline;p.alphaTest=alpha;p.fog=fog;p.alphaCompare=Compare::GreaterEqual;
   p.color.operation=p.alpha.operation=op;p.color.first=p.alpha.first={op==ColorOperation::First?ArgumentSource::Diffuse:ArgumentSource::Texture};p.color.second=p.alpha.second={second};select(warm);
 }
 resampleProgram=glCreateProgram();const auto rv=shader(GL_VERTEX_SHADER,resampleVertex),rf=shader(GL_FRAGMENT_SHADER,resampleFragment);
 glAttachShader(resampleProgram,rv);glAttachShader(resampleProgram,rf);glLinkProgram(resampleProgram);glDeleteShader(rv);glDeleteShader(rf);
 GLint linked=0;glGetProgramiv(resampleProgram,GL_LINK_STATUS,&linked);if(!linked){failure="Resample program link failed";return false;}
 glGenVertexArrays(1,&resampleVao);glGenTextures(1,&weightTexture);
 #if TH09_NATIVE_OVERLAY
 Th09Overlay::Open(window);
#endif
 warming=false;set_current(this);return true;
}
Renderer::~Renderer(){discard();if(context){
#ifdef __EMSCRIPTEN__
 track_present_completion(false);
#endif
#if TH09_NATIVE_OVERLAY
 Th09Overlay::Close();
#endif
 for(auto& [id,g]:surfaces){glDeleteTextures(1,&g.texture);glDeleteFramebuffers(1,&g.framebuffer);}for(auto& [id,d]:depths)glDeleteRenderbuffers(1,&d.buffer);for(auto& [k,p]:programs)glDeleteProgram(p.id);glDeleteProgram(resampleProgram);glDeleteVertexArrays(1,&resampleVao);glDeleteTextures(1,&weightTexture);glDeleteProgram(generic.id);for(auto& entry:layouts)glDeleteVertexArrays(1,&entry.second.id);glDeleteShader(vertex);glDeleteBuffers(1,&vertices.id);glDeleteBuffers(1,&indices.id);glDeleteBuffers(1,&instances.id);SDL_GL_DestroyContext(context);}if(window)SDL_DestroyWindow(window);if(active==this)active=nullptr;SDL_Quit();}
void Renderer::track_present_completion(bool enabled){
#ifdef __EMSCRIPTEN__
 if(presentFence){glDeleteSync(presentFence);presentFence=nullptr;}
 trackCompletion=enabled;
#else
 (void)enabled;
#endif
}
bool Renderer::can_present_extra()const{
#ifdef __EMSCRIPTEN__
 if(trackCompletion){
  if(!presentFence)return false;
  // Poll only: optional pictures yield while the preceding GPU work is busy.
  const auto status=glClientWaitSync(presentFence,0,0);
  return status==GL_ALREADY_SIGNALED||status==GL_CONDITION_SATISFIED;
 }
#endif
 return true;
}
void Renderer::bind_texture(GLuint id){if(boundTexture!=id){glBindTexture(GL_TEXTURE_2D,id);boundTexture=id;++stats.textureBinds;}}
void Renderer::bind_framebuffer(GLenum target,GLuint id){
 const bool read=target!=GL_DRAW_FRAMEBUFFER,draw=target!=GL_READ_FRAMEBUFFER;
 if((read&&readFramebuffer!=id)||(draw&&drawFramebuffer!=id)){glBindFramebuffer(target,id);++stats.framebufferBinds;if(read)readFramebuffer=id;if(draw)drawFramebuffer=id;}
}
void Renderer::draw_batch(u32 count,const void* data,u32 stride){
 // Copy into the bounded reusable arena before the owner's buffer is reused.
 // Adjacent compatible owner batches can then share one upload and draw;
 // clear/copy/read/release/present retain their existing submission barriers.
 draw(Topology::Triangles,count,data,stride);
}
void Renderer::transform(MatrixKind kind,const void* p){auto& m=state.matrix[u32(kind)];if(std::memcmp(m.data(),p,64))std::memcpy(m.data(),p,64);}
void Renderer::viewport(const Viewport& v){state.viewport=v;}
void Renderer::select(const State& s){
 const auto& p=s.pipeline;auto arg=[](Argument a){return u32(a.source)|(a.complement?16u:0u)|(a.alphaOnly?32u:0u);};
 std::array<u32,10> key{u32(!!s.texture),u32(p.alphaTest),u32(p.fog),u32(p.color.operation),u32(p.alpha.operation),arg(p.color.first),arg(p.color.second),arg(p.alpha.first),arg(p.alpha.second),u32(p.alphaCompare)};auto it=programs.find(key);
 if(it==programs.end()&&!warming){program=&generic;++stats.genericBatches;if(currentProgram!=program->id){glUseProgram(program->id);currentProgram=program->id;}return;}
 if(it==programs.end()){
  ++stats.programCompiles;
  TH09_PERF_COUNT(ProgramCompiles,1);
  static const char* constants[]{"hasTexture","alphaTest","fogEnabled","colorOp","alphaOp","colorArg1","colorArg2","alphaArg1","alphaArg2","alphaFunc"};
  std::string source=fragmentSource,defs;if(!buildingGeneric){replace(source,"uniform bool hasTexture,alphaTest,fogEnabled;","");replace(source,"uniform int colorOp,alphaOp,colorArg1,colorArg2,alphaArg1,alphaArg2,alphaFunc;","");
  for(int i=0;i<10;i++)defs+="const "+std::string(i<3?"bool ":"int ")+constants[i]+"="+(i<3?(key[i]?"true":"false"):std::to_string(key[i]))+";\n";
  replace(source,"precision highp float;","precision highp float;\n"+defs);}
  if(version==8){replace(source,"gl_FragDepth=depth16?(floor(scaled)+floor(fract(scaled)-gl_FragCoord.z+0.5))/65535.0:gl_FragCoord.z;","");}
  Program p;p.id=glCreateProgram();GLuint fs=shader(GL_FRAGMENT_SHADER,source);glAttachShader(p.id,vertex);glAttachShader(p.id,fs);glLinkProgram(p.id);glDeleteShader(fs);GLint linked=0;glGetProgramiv(p.id,GL_LINK_STATUS,&linked);if(!linked){char log[2048];glGetProgramInfoLog(p.id,sizeof(log),nullptr,log);std::fprintf(stderr,"SDL program: %s\n",log);std::abort();}
  const char* names[]{"viewport","transformed","textureTransform","instanced","world","view","projection","textureMatrix","fogEnabled","rangeFog","fogMode","fogParams","fogColor","hasTexture","factor","colorOp","colorArg1","colorArg2","alphaOp","alphaArg1","alphaArg2","alphaTest","alphaRef","alphaFunc","depth16","tex","precombined","screenTransform"};
  for(int i=0;i<28;i++)p.uniforms[i].location=glGetUniformLocation(p.id,names[i]);it=programs.emplace(key,p).first;
 }
 program=&it->second;if(currentProgram!=program->id){glUseProgram(program->id);currentProgram=program->id;}
}
void Renderer::uniform(int i,int n,const float* p){auto& u=program->uniforms[i];if(u.location<0)return;if(u.count==n&&!std::memcmp(u.value.data(),p,n*4))return;std::memcpy(u.value.data(),p,n*4);u.count=n;if(n==16)glUniformMatrix4fv(u.location,1,false,p);else if(n==4)glUniform4fv(u.location,1,p);else if(n==3)glUniform3fv(u.location,1,p);else glUniform1f(u.location,*p);}
void Renderer::integer(int i,int n){auto& u=program->uniforms[i];if(u.location<0)return;float f=float(n);if(u.count==1&&u.value[0]==f)return;u.count=1;u.value[0]=f;glUniform1i(u.location,n);}
u32 Renderer::upload(Stream& s,GLenum target,const void* bytes,u32 count,u32 minimum){
 glBindBuffer(target,s.id);stats.vertexUploadBytes+=count;
#ifdef __EMSCRIPTEN__
 // Replace the backing store for each submitted batch. Updating successive
 // subranges while previous draws still reference the store stalls some mobile
 // WebGL drivers. Draw order, vertex bytes and simulation are unchanged.
 glBufferData(target,count,bytes,GL_STREAM_DRAW);stats.bufferReplacements++;return 0;
#else
 u32 offset=(s.used+3)&~3u;
 if(s.frame!=stats.frames||offset+count>s.size){s.size=std::max({s.size,minimum,count});glBufferData(target,s.size,nullptr,GL_STREAM_DRAW);stats.bufferReplacements++;s.used=offset=0;s.frame=stats.frames;}
 glBufferSubData(target,offset,count,bytes);stats.bufferSubUpdates++;s.used=offset+count;return offset;
#endif
}
Renderer::GPU& Renderer::surface(u32 h){
 auto s=resolve(owner,h);if(!s.handle||!s.width||!s.height){std::fprintf(stderr,"SDL invalid surface %u\n",h);std::abort();}auto& g=surfaces[h];if(!g.texture){TH09_PERF_COUNT(TextureCreates,1);glGenTextures(1,&g.texture);glGenFramebuffers(1,&g.framebuffer);bind_texture(g.texture);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_LINEAR);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_LINEAR);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);bind_framebuffer(GL_FRAMEBUFFER,g.framebuffer);glFramebufferTexture2D(GL_FRAMEBUFFER,GL_COLOR_ATTACHMENT0,GL_TEXTURE_2D,g.texture,0);}
 if(g.version!=s.version){
  TH09_PERF_SCOPE(texture_cost,TextureUpload);
  TH09_PERF_COUNT(TextureUploads,1);TH09_PERF_COUNT(TextureUploadBytes,s.size);
  stats.uploadBytes+=s.size;bind_texture(g.texture);glPixelStorei(GL_UNPACK_ALIGNMENT,1);GLenum format=GL_RGBA,type=GL_UNSIGNED_BYTE,internal=GL_RGBA8;
  bool rgb=s.format==PixelFormat::Bgr8||s.format==PixelFormat::Bgrx8||s.format==PixelFormat::Rgb565;u32 channels=rgb?3:4;pixels.resize(s.width*s.height*(s.format==PixelFormat::Argb4444?2:channels));
  if(s.format==PixelFormat::Argb4444){for(u32 y=0;y<s.height;y++)for(u32 x=0;x<s.width;x++){uint16_t n;std::memcpy(&n,s.data+y*s.pitch+x*2,2);n=(n<<4)|(n>>12);std::memcpy(pixels.data()+(y*s.width+x)*2,&n,2);}type=GL_UNSIGNED_SHORT_4_4_4_4;internal=GL_RGBA4;}
  else {for(u32 y=0;y<s.height;y++)for(u32 x=0;x<s.width;x++){
    const u8* p=s.data+y*s.pitch;u32 r=0,gc=0,b=0,a=255;
    if(s.format==PixelFormat::Bgra8||s.format==PixelFormat::Bgrx8){p+=x*4;b=p[0];gc=p[1];r=p[2];a=s.format==PixelFormat::Bgra8?p[3]:255;}
    else if(s.format==PixelFormat::Bgr8){p+=x*3;b=p[0];gc=p[1];r=p[2];}
    else if((s.format==PixelFormat::Rgb565||s.format==PixelFormat::Xrgb1555||s.format==PixelFormat::Argb1555)){uint16_t n;std::memcpy(&n,p+x*2,2);b=((n&31)*255+15)/31;if(s.format==PixelFormat::Rgb565){gc=((n>>5&63)*255+31)/63;r=((n>>11)*255+15)/31;}else{gc=((n>>5&31)*255+15)/31;r=((n>>10&31)*255+15)/31;a=s.format==PixelFormat::Argb1555?(n&0x8000?255:0):255;}}
    else if(s.format==PixelFormat::Alpha8){r=gc=b=255;a=p[x];}else if(s.format==PixelFormat::Luminance8)r=gc=b=p[x];else{std::fprintf(stderr,"SDL texture format %u\n",u32(s.format));std::abort();}
    u8* out=pixels.data()+(y*s.width+x)*channels;out[0]=r;out[1]=gc;out[2]=b;if(!rgb)out[3]=a;
   }format=rgb?GL_RGB:GL_RGBA;internal=s.format==PixelFormat::Rgb565?GL_RGB565:(s.format==PixelFormat::Xrgb1555||s.format==PixelFormat::Argb1555)?GL_RGB5_A1:rgb?GL_RGB8:GL_RGBA8;
  }
  if(g.version==~0u)glTexImage2D(GL_TEXTURE_2D,0,internal,s.width,s.height,0,format,type,pixels.data());else glTexSubImage2D(GL_TEXTURE_2D,0,0,0,s.width,s.height,format,type,pixels.data());g.version=s.version;g.rendered=false;
 }return g;
}
Renderer::GPU& Renderer::target(u32 id,u32 depthId){auto& g=surface(id);GLuint buffer=0;bool stencil=false;if(depthId){auto& d=depths[depthId];if(!d.buffer){auto s=resolve(owner,depthId);d.stencil=s.format==PixelFormat::Depth24Stencil8;glGenRenderbuffers(1,&d.buffer);glBindRenderbuffer(GL_RENDERBUFFER,d.buffer);glRenderbufferStorage(GL_RENDERBUFFER,d.stencil?GL_DEPTH24_STENCIL8:s.format==PixelFormat::Depth16?GL_DEPTH_COMPONENT16:GL_DEPTH_COMPONENT24,s.width,s.height);}buffer=d.buffer;stencil=d.stencil;}bind_framebuffer(GL_FRAMEBUFFER,g.framebuffer);if(g.attached!=buffer){glFramebufferRenderbuffer(GL_FRAMEBUFFER,GL_DEPTH_ATTACHMENT,GL_RENDERBUFFER,buffer);glFramebufferRenderbuffer(GL_FRAMEBUFFER,GL_STENCIL_ATTACHMENT,GL_RENDERBUFFER,stencil?buffer:0);g.attached=buffer;}return g;}
void Renderer::prepare(u32 h){surface(h);}
void Renderer::draw(Topology primitive,u32 count,const void* data,u32 stride,const void* index,IndexType indexFormat){
 stats.calls++;state.stride=stride;
 const bool lines=primitive==Topology::Lines;
 if(index||(!lines&&(primitive<Topology::Triangles||primitive>Topology::Fan))){flush();TH09_PERF_SCOPE(direct_cost,GpuDirect);TH09_PERF_COUNT(GpuDirectBatches,1);issue(state,primitive,count,data,vertex_count(primitive,count)*stride,index,indexFormat,nullptr,0);return;}
 // This is a property of the semantic vertex layout, independent of the
 // title's alpha/depth compatibility rules selected by version.
 const bool instance=state.layout==attributes(VertexLayout::WorldUv)&&stride==20&&primitive==Topology::Strip&&count==2;
 if(instance){if(batching&&(!instancing||!equal(batchState,state,true)||quad.size()!=80||std::memcmp(quad.data(),data,80)))finish_batch();if(!batching){batchState=state;quad.assign(static_cast<const u8*>(data),static_cast<const u8*>(data)+80);batching=instancing=true;}const auto old=worlds.size();worlds.resize(old+instanceStride);const auto model=precombined(state)?combined_transform(state):state.matrix[0];std::memcpy(worlds.data()+old,model.data(),instanceMatrixBytes);std::memcpy(worlds.data()+old+instanceMatrixBytes,state.matrix[3].data(),instanceMatrixBytes);std::memcpy(worlds.data()+old+2*instanceMatrixBytes,&state.pipeline.textureFactor,sizeof(u32));if(worlds.size()>=1024*instanceStride)finish_batch();return;}
 // Independent line segments concatenate without introducing a connection
 // between owner draws. Line strips and indexed draws keep their barriers.
 const auto topology=lines?Topology::Lines:Topology::Triangles;
 if(batching&&(instancing||batchTopology!=topology||!equal(batchState,state)))finish_batch();if(!batching){batchState=state;batchTopology=topology;batching=true;instancing=false;}
 const auto* src=static_cast<const u8*>(data);const size_t start=batchBytes.size(),size=count*(lines?2:3)*stride;stats.copiedBytes+=size;batchBytes.resize(start+size);auto* dest=batchBytes.data()+start;
 if(lines||primitive==Topology::Triangles)std::memcpy(dest,src,size);else if(count){std::memcpy(dest,src,3*stride);dest+=3*stride;for(u32 i=1;i<count;i++){u32 a=primitive==Topology::Fan?0:i&1?i+1:i,b=primitive==Topology::Fan?i+1:i&1?i:i+1,c=i+2;for(u32 v:{a,b,c}){std::memcpy(dest,src+v*stride,stride);dest+=stride;}}}batchCount+=count;if(batchBytes.size()>=1048576)finish_batch();
}
void Renderer::finish_batch(){
 if(!batching)return;batching=false;
 const auto primitive=instancing?Topology::Strip:batchTopology;
 const u32 count=instancing?2:batchCount,size=instancing?quad.size():batchBytes.size();
 const u8* data=instancing?quad.data():batchBytes.data();
 const u32 instanceSize=instancing&&worlds.size()>instanceStride?worlds.size():0;
#ifdef __EMSCRIPTEN__
 // Upload all vertices before issuing this ordered run. No earlier draw can
 // still reference a backing store that we subsequently update with SubData.
 // Instance uploads remain separate: WebGL2 has no base-instance draw.
 if(size){
  constexpr std::size_t limit=1048576;
  auto offset=(queuedVertices.size()+batchState.stride-1)/batchState.stride*batchState.stride;
  if(offset+size>limit||queuedInstances.size()+instanceSize>limit||queuedDraws.size()>=1024){submit_batches();offset=0;}
  queuedVertices.resize(offset+size);std::memcpy(queuedVertices.data()+offset,data,size);
  const auto instanceOffset=queuedInstances.size();
  if(instanceSize){queuedInstances.resize(instanceOffset+instanceSize);std::memcpy(queuedInstances.data()+instanceOffset,worlds.data(),instanceSize);}
  stats.copiedBytes+=size+instanceSize;
  queuedDraws.push_back({batchState,primitive,count,u32(offset/batchState.stride),size,u32(instanceOffset),instanceSize});
  // An individual oversized draw is retained in full and submitted at once.
  if(queuedVertices.size()>=limit||queuedInstances.size()>=limit)submit_batches();
 }
#else
 issue(batchState,primitive,count,data,size,nullptr,IndexType::UInt16,instanceSize?worlds.data():nullptr,instanceSize);
#endif
 batchBytes.clear();worlds.clear();batchCount=0;instancing=false;
}
void Renderer::submit_batches(){
 if(queuedDraws.empty())return;
 TH09_PERF_SCOPE(submit_cost,GpuSubmit);
 TH09_PERF_COUNT(GpuQueuedBatches,queuedDraws.size());
 upload(vertices,GL_ARRAY_BUFFER,queuedVertices.data(),queuedVertices.size(),1048576);
 for(const auto& q:queuedDraws)issue(q.state,q.primitive,q.count,queuedVertices.data()+q.first*q.state.stride,q.vertexBytes,nullptr,IndexType::UInt16,q.instanceBytes?queuedInstances.data()+q.instanceOffset:nullptr,q.instanceBytes,q.first,true);
 queuedDraws.clear();queuedVertices.clear();queuedInstances.clear();
}
void Renderer::flush(){TH09_PERF_SCOPE(flush_cost,GpuFlush);finish_batch();submit_batches();}
void Renderer::discard(){batching=instancing=false;batchBytes.clear();worlds.clear();batchCount=0;queuedDraws.clear();queuedVertices.clear();queuedInstances.clear();}
void Renderer::issue(const State& d,Topology primitive,u32 count,const void* data,u32 size,const void* index,IndexType indexFormat,const void* instance,u32 instanceSize,u32 first,bool verticesUploaded){
 stats.batches++;const auto& p=d.pipeline;auto& cached=drawState.pipeline;const bool all=!drawState.valid;
 if(all||cached.dither!=p.dither)p.dither?glEnable(GL_DITHER):glDisable(GL_DITHER);
 GPU* texture=d.texture?&surface(d.texture):nullptr;auto& g=target(d.target,d.depth);const auto& v=d.viewport;
 if(!drawState.has_viewport||std::memcmp(&drawState.viewport,&v,sizeof(v))){glViewport(v.x,v.y,v.width,v.height);glDepthRangef(v.min,v.max);drawState.viewport=v;drawState.has_viewport=true;}select(d);
 float vp[]{float(v.x),float(v.y),float(v.width),float(v.height)};uniform(0,4,vp);const bool transformed=d.layout.screen;
 // Match the CPU-rounded constants uploaded by the original renderer.
 const float scale=transformed?2.f:1.f;
 const float screen[]{.5f-vp[0]-vp[2]*.5f,.5f-vp[1]-vp[3]*.5f,scale/vp[2],scale/vp[3]};
 uniform(27,4,screen);
 integer(1,transformed);integer(2,p.textureTransform);integer(3,!!instance);
 // Screen vertices already contain their projection and fog. Instanced
 // world/texture transforms and factors come from the instance buffer.
 // Leave skipped uniform caches untouched so a later regular draw uploads
 // its own values even when it reuses this program.
 if(!transformed){if(!instance)uniform(4,16,d.matrix[0].data());uniform(5,16,d.matrix[1].data());uniform(6,16,d.matrix[2].data());if(p.textureTransform&&!instance)uniform(7,16,d.matrix[3].data());}
 integer(26,precombined(d));
 if(!instance&&precombined(d)){const auto model=combined_transform(d);uniform(4,16,model.data());}
 integer(8,p.fog);if(p.fog){if(!transformed){integer(9,p.rangeFog);integer(10,u32(p.fogMode));const float reciprocal=1.f/(p.fogFar-p.fogNear);float fog[]{-reciprocal,p.fogFar*reciprocal,p.fogDensity};uniform(11,3,fog);}uniform(12,4,color(p.fogColor).data());}
 integer(13,!!texture);if(!instance)uniform(14,4,color(p.textureFactor).data());
 auto arg=[](Argument a){return int(u32(a.source)|(a.complement?16u:0u)|(a.alphaOnly?32u:0u));};
 integer(15,u32(p.color.operation));integer(16,arg(p.color.first));integer(17,arg(p.color.second));integer(18,u32(p.alpha.operation));integer(19,arg(p.alpha.first));integer(20,arg(p.alpha.second));integer(21,p.alphaTest);float alpha=float(p.alphaReference)/255;uniform(22,1,&alpha);integer(23,u32(p.alphaCompare));integer(24,version==10&&p.depthTest&&d.depth&&resolve(owner,d.depth).format==PixelFormat::Depth16);
 if(texture){
  // This renderer owns the context; initialize establishes texture unit 0
  // and the resample utility restores it before returning.
  bind_texture(texture->texture);
  constexpr GLint address[]{GL_REPEAT,GL_MIRRORED_REPEAT,GL_CLAMP_TO_EDGE};GLint sampler[]{address[u32(p.addressU)],address[u32(p.addressV)],p.minFilter==Filter::Nearest?GL_NEAREST:GL_LINEAR,p.magFilter==Filter::Nearest?GL_NEAREST:GL_LINEAR};
  constexpr GLenum names[]{GL_TEXTURE_WRAP_S,GL_TEXTURE_WRAP_T,GL_TEXTURE_MIN_FILTER,GL_TEXTURE_MAG_FILTER};
  for(int i=0;i<4;i++)if(texture->sampler[i]!=sampler[i]){glTexParameteri(GL_TEXTURE_2D,names[i],sampler[i]);texture->sampler[i]=sampler[i];}
 }
 constexpr GLenum compare[]{GL_NEVER,GL_LESS,GL_EQUAL,GL_LEQUAL,GL_GREATER,GL_NOTEQUAL,GL_GEQUAL,GL_ALWAYS};
 if(all||cached.depthTest!=p.depthTest)p.depthTest?glEnable(GL_DEPTH_TEST):glDisable(GL_DEPTH_TEST);
 if(all||cached.depthWrite!=p.depthWrite)glDepthMask(p.depthWrite);
 if(all||cached.depthCompare!=p.depthCompare)glDepthFunc(compare[u32(p.depthCompare)]);
 if(all||cached.blend!=p.blend)p.blend?glEnable(GL_BLEND):glDisable(GL_BLEND);
 // Set blend parameters even while blending is disabled, so the cache always
 // describes actual GL state when a subsequent batch enables it.
 constexpr GLenum blend[]{GL_ZERO,GL_ONE,GL_SRC_COLOR,GL_ONE_MINUS_SRC_COLOR,GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA,GL_DST_ALPHA,GL_ONE_MINUS_DST_ALPHA,GL_DST_COLOR,GL_ONE_MINUS_DST_COLOR,GL_SRC_ALPHA_SATURATE};
 if(all||cached.sourceBlend!=p.sourceBlend||cached.destinationBlend!=p.destinationBlend)glBlendFunc(blend[u32(p.sourceBlend)],blend[u32(p.destinationBlend)]);
 constexpr GLenum equation[]{GL_FUNC_ADD,GL_FUNC_SUBTRACT,GL_FUNC_REVERSE_SUBTRACT,GL_MIN,GL_MAX};
 if(all||cached.blendEquation!=p.blendEquation)glBlendEquation(equation[u32(p.blendEquation)]);
 if(all||cached.cull!=p.cull){if(p.cull!=Cull::None){glEnable(GL_CULL_FACE);glFrontFace(GL_CW);glCullFace(p.cull==Cull::Back?GL_BACK:GL_FRONT);}else glDisable(GL_CULL_FACE);}
 if(all||cached.colorMask!=p.colorMask)glColorMask(!!(p.colorMask&1),!!(p.colorMask&2),!!(p.colorMask&4),!!(p.colorMask&8));
 cached=p;drawState.valid=true;
 // ANGLE's line path can lose a draw with a nonzero first vertex. Rebase
 // independent lines through byte offsets in a separate VAO; other draws
 // retain their zero-offset layout and the shared uploaded backing store.
 const bool rebase=verticesUploaded&&primitive==Topology::Lines;
 const std::array<u32,6> layoutKey{d.stride,u32(d.layout.screen),d.layout.diffuse,d.layout.specular,d.layout.uv,u32(!!instance)|(rebase?2u:0u)};
 auto& layout=layouts[layoutKey];auto& vao=layout.id;const bool setup=!vao;
 if(setup)glGenVertexArrays(1,&vao);if(currentLayout!=vao){glBindVertexArray(vao);currentLayout=vao;}
 const u32 base=verticesUploaded?(rebase?first*d.stride:0):upload(vertices,GL_ARRAY_BUFFER,data,size,1048576);
 if(rebase)first=0;
 // ARRAY_BUFFER is not restored by binding a VAO. A preceding instance
 // upload may have changed it before a new vertex layout is initialized.
 if(setup){glEnableVertexAttribArray(0);for(int j=0;j<2;j++){const int loc=j?3:1;const u32 offset=j?d.layout.specular:d.layout.diffuse;if(offset!=VertexAttributes::absent)glEnableVertexAttribArray(loc);else{glDisableVertexAttribArray(loc);glVertexAttrib4f(loc,1,1,1,1);}}if(d.layout.uv!=VertexAttributes::absent)glEnableVertexAttribArray(2);else{glDisableVertexAttribArray(2);glVertexAttrib2f(2,0,0);}}
 if(setup||layout.base!=base){
  if(verticesUploaded)glBindBuffer(GL_ARRAY_BUFFER,vertices.id);++stats.layoutSetups;
  glVertexAttribPointer(0,transformed?4:3,GL_FLOAT,false,d.stride,reinterpret_cast<void*>(base));
  for(int j=0;j<2;j++){const int loc=j?3:1;const u32 offset=j?d.layout.specular:d.layout.diffuse;if(offset!=VertexAttributes::absent)glVertexAttribPointer(loc,4,GL_UNSIGNED_BYTE,true,d.stride,reinterpret_cast<void*>(base+offset));}
  if(d.layout.uv!=VertexAttributes::absent)glVertexAttribPointer(2,2,GL_FLOAT,false,d.stride,reinterpret_cast<void*>(base+d.layout.uv));layout.base=base;
 }
 constexpr GLenum modes[]{GL_POINTS,GL_LINES,GL_LINE_STRIP,GL_TRIANGLES,GL_TRIANGLE_STRIP,GL_TRIANGLE_FAN};const GLenum mode=modes[u32(primitive)];const u32 n=vertex_count(primitive,count);
 if(instance){u32 b=upload(instances,GL_ARRAY_BUFFER,instance,instanceSize,65536);
#ifdef __EMSCRIPTEN__
 if(setup){
#else
 {
#endif
 for(int i=0;i<8;i++){glEnableVertexAttribArray(4+i);glVertexAttribPointer(4+i,4,GL_FLOAT,false,instanceStride,reinterpret_cast<void*>(b+i*16));glVertexAttribDivisor(4+i,1);}glEnableVertexAttribArray(12);glVertexAttribPointer(12,4,GL_UNSIGNED_BYTE,true,instanceStride,reinterpret_cast<void*>(b+2*instanceMatrixBytes));glVertexAttribDivisor(12,1);}
 glDrawArraysInstanced(mode,first,n,instanceSize/instanceStride);}
 else if(index){u32 b=upload(indices,GL_ELEMENT_ARRAY_BUFFER,index,n*(indexFormat==IndexType::UInt16?2:4),65536);glDrawElements(mode,n,indexFormat==IndexType::UInt16?GL_UNSIGNED_SHORT:GL_UNSIGNED_INT,reinterpret_cast<void*>(b));}
 else glDrawArrays(mode,first,n);g.rendered=true;
}
void Renderer::clear(u32 flags,u32 c,float depth,u32 stencil,const i32* rects,u32 count){flush();auto& g=target(state.target,state.depth);const auto& v=state.viewport;i32 box[]{i32(v.x),i32(v.y),i32(v.x+v.width),i32(v.y+v.height)};if(!rects){rects=box;count=1;}glEnable(GL_SCISSOR_TEST);glColorMask(true,true,true,true);glDepthMask(true);drawState.pipeline.colorMask=15;drawState.pipeline.depthWrite=true;auto rgba=color(c);glClearColor(rgba[0],rgba[1],rgba[2],rgba[3]);glClearDepthf(depth);glClearStencil(stencil);glStencilMask(255);GLbitfield bits=(flags&1?GL_COLOR_BUFFER_BIT:0)|(flags&2?GL_DEPTH_BUFFER_BIT:0)|(flags&4?GL_STENCIL_BUFFER_BIT:0);for(u32 i=0;i<count;i++){const i32* p=rects+i*4;glScissor(p[0],p[1],p[2]-p[0],p[3]-p[1]);glClear(bits);}glDisable(GL_SCISSOR_TEST);g.rendered=true;}
void Renderer::copy(u32 src,const i32* rect,u32 dst,const i32* point){flush();auto& a=surface(src);auto& b=surface(dst);bind_framebuffer(GL_READ_FRAMEBUFFER,a.framebuffer);bind_framebuffer(GL_DRAW_FRAMEBUFFER,b.framebuffer);glDisable(GL_SCISSOR_TEST);glBlitFramebuffer(rect[0],rect[1],rect[2],rect[3],point[0],point[1],point[0]+rect[2]-rect[0],point[1]+rect[3]-rect[1],GL_COLOR_BUFFER_BIT,GL_NEAREST);b.rendered=true;b.version=resolve(owner,dst).version+1;}
bool Renderer::resample(u32 src,const i32* from,u32 dst,const i32* to,const float* weights,u32 width,u32 height){
 if(src==dst)return false;
 auto masks=[](PixelFormat f)->std::array<GLint,4>{switch(f){case PixelFormat::Bgra8:return {255,255,255,255};case PixelFormat::Bgrx8:return {255,255,255,0};case PixelFormat::Rgb565:return {31,63,31,0};case PixelFormat::Xrgb1555:return {31,31,31,0};case PixelFormat::Argb1555:return {31,31,31,1};case PixelFormat::Argb4444:return {15,15,15,15};default:return {};}};
 const auto a=resolve(owner,src),b=resolve(owner,dst);const auto im=masks(a.format),om=masks(b.format);if(!im[0]||!om[0])return false;
 flush();auto& input=surface(src);auto& output=target(dst,0);
 glUseProgram(resampleProgram);currentProgram=resampleProgram;glBindVertexArray(resampleVao);currentLayout=resampleVao;
 glDisable(GL_BLEND);glDisable(GL_DEPTH_TEST);glDisable(GL_CULL_FACE);glDisable(GL_SCISSOR_TEST);glDisable(GL_DITHER);glColorMask(true,true,true,true);glDepthMask(false);
 glViewport(to[0],to[1],to[2]-to[0],to[3]-to[1]);
 glActiveTexture(GL_TEXTURE0);bind_texture(input.texture);glUniform1i(glGetUniformLocation(resampleProgram,"sourceImage"),0);
 glActiveTexture(GL_TEXTURE1);glBindTexture(GL_TEXTURE_2D,weightTexture);
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
 if(weights)glTexImage2D(GL_TEXTURE_2D,0,GL_RG32F,width,height,0,GL_RG,GL_FLOAT,weights);
 else {const float zero[2]{};glTexImage2D(GL_TEXTURE_2D,0,GL_RG32F,1,1,0,GL_RG,GL_FLOAT,zero);}
 glUniform1i(glGetUniformLocation(resampleProgram,"weights"),1);glUniform1i(glGetUniformLocation(resampleProgram,"triangle"),weights!=nullptr);
 glUniform4i(glGetUniformLocation(resampleProgram,"sourceRect"),from[0],from[1],from[2]-from[0],from[3]-from[1]);
 glUniform4i(glGetUniformLocation(resampleProgram,"destinationRect"),to[0],to[1],to[2]-to[0],to[3]-to[1]);
 glUniform4iv(glGetUniformLocation(resampleProgram,"sourceMask"),1,im.data());glUniform4iv(glGetUniformLocation(resampleProgram,"destinationMask"),1,om.data());
 glDrawArrays(GL_TRIANGLES,0,3);glActiveTexture(GL_TEXTURE0);
 // Utility rendering changes masks, viewport and program. Vertex layouts remain
 // valid VAOs, while the regular draw cache must restore all pipeline state.
 drawState=DrawStateCache{};output.rendered=true;output.version=b.version+1;++stats.resamples;return true;
}
void Renderer::read(u32 id){flush();auto it=surfaces.find(id);if(it==surfaces.end()||!it->second.rendered)return;TH09_PERF_COUNT(Readbacks,1);auto s=resolve(owner,id);auto& g=it->second;stats.readBytes+=s.size;pixels.resize(s.width*s.height*4);bind_framebuffer(GL_FRAMEBUFFER,g.framebuffer);glPixelStorei(GL_PACK_ALIGNMENT,1);glReadPixels(0,0,s.width,s.height,GL_RGBA,GL_UNSIGNED_BYTE,pixels.data());
 for(u32 y=0;y<s.height;y++)for(u32 x=0;x<s.width;x++){const auto* p=pixels.data()+(y*s.width+x)*4;u32 r=p[0],gc=p[1],b=p[2],a=p[3];auto* out=s.data+y*s.pitch;
  if(s.format==PixelFormat::Bgra8||s.format==PixelFormat::Bgrx8){out+=x*4;out[0]=b;out[1]=gc;out[2]=r;out[3]=s.format==PixelFormat::Bgra8?a:255;}else if((s.format==PixelFormat::Rgb565||s.format==PixelFormat::Xrgb1555||s.format==PixelFormat::Argb1555||s.format==PixelFormat::Argb4444)){uint16_t n=s.format==PixelFormat::Argb4444?(a>>4)<<12|(r>>4)<<8|(gc>>4)<<4|(b>>4):s.format==PixelFormat::Rgb565?(r>>3)<<11|(gc>>2)<<5|(b>>3):(s.format==PixelFormat::Argb1555&&a>=128?0x8000:0)|(r>>3)<<10|(gc>>3)<<5|(b>>3);std::memcpy(out+x*2,&n,2);}else if(s.format==PixelFormat::Alpha8)out[x]=a;else if(s.format==PixelFormat::Luminance8)out[x]=r;else std::abort();
 }g.rendered=false;
}
void Renderer::release(u32 id){flush();auto d=depths.find(id);if(d!=depths.end()){glDeleteRenderbuffers(1,&d->second.buffer);depths.erase(d);}auto it=surfaces.find(id);if(it==surfaces.end())return;glDeleteTextures(1,&it->second.texture);glDeleteFramebuffers(1,&it->second.framebuffer);surfaces.erase(it);boundTexture=readFramebuffer=drawFramebuffer=~0u;}
void Renderer::present(u32 id){flush();pending=id;stats.frames++;if(!defer)commit();}
bool Renderer::commit(){if(!pending)return false;TH09_PERF_SCOPE(commit_cost,GpuCommit);TH09_PERF_SCOPE(blit_cost,GpuBlit);auto s=resolve(owner,pending);auto& g=surface(pending);pending=0;
#ifdef EAGLER_WEB_ROOM_HUD
 // While waiting, only the HUD changes. On WebGL a fresh drawing buffer can
 // discard a repeated blit when no game draw intervenes. Initialize that
 // buffer before copying the retained game surface, without ticking or
 // drawing the world a second time.
 const bool redisplay=readFramebuffer==g.framebuffer && drawFramebuffer==0;
#endif
 bind_framebuffer(GL_READ_FRAMEBUFFER,g.framebuffer);bind_framebuffer(GL_DRAW_FRAMEBUFFER,0);glDisable(GL_SCISSOR_TEST);
#ifdef EAGLER_WEB_ROOM_HUD
 if(redisplay){
    const GLfloat black[]={0,0,0,1};
    glClearBufferfv(GL_COLOR,0,black);
 }
#endif
 int gameX=0,gameBottom=0,gameWidth=640,gameTop=480;
#if defined(EAGLER_WEB_ROOM_HUD) || TH09_NATIVE_ROOM
 int windowHeight=480;
#endif
#ifndef __EMSCRIPTEN__
 int pixelsWide=0,pixelsHigh=0;
 if(SDL_GetWindowSizeInPixels(window,&pixelsWide,&pixelsHigh)){
 #if TH09_NATIVE_ROOM
    windowHeight=pixelsHigh;
 #endif
    const auto viewport=eagler::presentation::SdlGameViewport(pixelsWide,pixelsHigh);
    gameX=viewport.x;gameTop=pixelsHigh-viewport.y;gameBottom=gameTop-viewport.height;gameWidth=viewport.width;
    if(gameX!=0||gameBottom!=0||gameWidth!=pixelsWide||gameTop!=pixelsHigh){
        const GLfloat black[]={0,0,0,1};
        glColorMask(GL_TRUE,GL_TRUE,GL_TRUE,GL_TRUE);
        glClearBufferfv(GL_COLOR,0,black);
        drawState=DrawStateCache{};
    }
 }
#endif
 glBlitFramebuffer(0,0,s.width,s.height,gameX,gameTop,gameX+gameWidth,gameBottom,GL_COLOR_BUFFER_BIT,eagler::presentation::NearestScalingEnabled() ? GL_NEAREST : GL_LINEAR);
#ifdef EAGLER_NATIVE_TOUCH
 eagler::touch::Render(window);
 drawState=DrawStateCache{};
#endif
#if defined(EAGLER_WEB_ROOM_HUD) || TH09_NATIVE_ROOM
 eagler::overlay::DrawRoomHud(window,gameX,windowHeight-gameTop,gameWidth,gameTop-gameBottom);
#endif
 TH09_PERF_STOP(blit_cost);
#if TH09_NATIVE_OVERLAY
 #if TH09_PROFILE_OVERLAY
 static const auto* profile=SDL_getenv("TH09_OVERLAY_PROFILE");
 static std::array<Uint64,300> profileSamples{};
 static unsigned profileFrame=0;
 if(profile&&profileFrame==0&&std::string_view(profile)=="open")Th09Overlay::ShowLobby();
 const auto profileStart=profile?SDL_GetTicksNS():0;
 #endif
 {TH09_PERF_SCOPE(overlay_cost,Overlay);Th09Overlay::Composite(gameX,windowHeight-gameTop,gameWidth,gameTop-gameBottom);}
 #if TH09_PROFILE_OVERLAY
 if(profile&&profileFrame<360){
    const auto cost=SDL_GetTicksNS()-profileStart;
    if(profileFrame>=60)profileSamples[profileFrame-60]=cost;
    if(++profileFrame==360){
        std::sort(profileSamples.begin(),profileSamples.end());
        SDL_Log("Overlay CPU profile %s n=300 p50=%.5f ms p95=%.5f ms p99=%.5f ms",profile,
            profileSamples[150]/1e6,profileSamples[285]/1e6,profileSamples[297]/1e6);
    }
 }
 #endif
#endif
#ifdef __EMSCRIPTEN__
 if(trackCompletion){
  if(presentFence)glDeleteSync(presentFence);
  presentFence=glFenceSync(GL_SYNC_GPU_COMMANDS_COMPLETE,0);
  // Some netplay pictures originate outside rAF. Submit the fence as well
  // as the picture before later tasks poll it; this does not wait for GPU.
  glFlush();
 }
#endif
{
 TH09_PERF_SCOPE(swap_cost,WindowSwap);
 if(!eagler::presentation::SwapSdlWindow(window)){
#ifdef __ANDROID__
  // Pause/resume can replace the window between drawing and swapping. The
  // main loop pumps lifecycle events before drawing again. Skip this frame
  // without counting it as presented.
  if(eagler::presentation::RecoverAndroidSurface())return true;
#endif
  failure=SDL_GetError();
  return false;
 }
}
stats.presentations++;return true;}
}
#ifdef __EMSCRIPTEN__
extern "C" {
const touhou::sdl::Statistics* sdl_stats(){static touhou::sdl::Statistics zero{};return touhou::sdl::current()?&touhou::sdl::current()->stats:&zero;}
void sdl_defer(int enabled){if(auto* r=touhou::sdl::current())r->defer=enabled;}
int sdl_commit(){return touhou::sdl::current()&&touhou::sdl::current()->commit();}
const char* sdl_error(){return touhou::sdl::current()?touhou::sdl::current()->error():SDL_GetError();}
int sdl_version(){return SDL_GetVersion();}
double sdl_ticks(){return double(SDL_GetTicksNS())/1000000.0;}
__attribute__((export_name("sdl_canvas"))) void sdl_canvas(const char* selector){SDL_SetHint(SDL_HINT_EMSCRIPTEN_CANVAS_SELECTOR,selector);}
__attribute__((export_name("sdl_pump"))) void sdl_pump(){SDL_Event event;while(SDL_PollEvent(&event)){};}
}
#endif
