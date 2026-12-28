#define TH05_GRAPHICS_IMPLEMENTATION
#include "Graphics.hpp"
#ifdef __EMSCRIPTEN__
#include <GLES2/gl2.h>
#else
#include <GL/glext.h>
#include "../desktop/desktop_host.hpp"
#include <string>
#include <type_traits>
#ifndef GL_CLAMP_TO_EDGE
#define GL_CLAMP_TO_EDGE 0x812F
#endif
namespace {
struct DesktopGl {
 PFNGLCREATESHADERPROC CreateShader=nullptr;
 PFNGLSHADERSOURCEPROC ShaderSource=nullptr;
 PFNGLCOMPILESHADERPROC CompileShader=nullptr;
 PFNGLGETSHADERIVPROC GetShaderiv=nullptr;
 PFNGLGETSHADERINFOLOGPROC GetShaderInfoLog=nullptr;
 PFNGLDELETESHADERPROC DeleteShader=nullptr;
 PFNGLCREATEPROGRAMPROC CreateProgram=nullptr;
 PFNGLATTACHSHADERPROC AttachShader=nullptr;
 PFNGLBINDATTRIBLOCATIONPROC BindAttribLocation=nullptr;
 PFNGLLINKPROGRAMPROC LinkProgram=nullptr;
 PFNGLGETPROGRAMIVPROC GetProgramiv=nullptr;
 PFNGLGETPROGRAMINFOLOGPROC GetProgramInfoLog=nullptr;
 PFNGLGETUNIFORMLOCATIONPROC GetUniformLocation=nullptr;
 PFNGLUSEPROGRAMPROC UseProgram=nullptr;
 PFNGLUNIFORMMATRIX4FVPROC UniformMatrix4fv=nullptr;
 PFNGLUNIFORM1IPROC Uniform1i=nullptr;
 PFNGLUNIFORM4FVPROC Uniform4fv=nullptr;
 PFNGLGENBUFFERSPROC GenBuffers=nullptr;
 PFNGLBINDBUFFERPROC BindBuffer=nullptr;
 PFNGLBUFFERDATAPROC BufferData=nullptr;
 PFNGLENABLEVERTEXATTRIBARRAYPROC EnableVertexAttribArray=nullptr;
 PFNGLDISABLEVERTEXATTRIBARRAYPROC DisableVertexAttribArray=nullptr;
 PFNGLVERTEXATTRIB4FPROC VertexAttrib4f=nullptr;
 PFNGLVERTEXATTRIBPOINTERPROC VertexAttribPointer=nullptr;
 PFNGLACTIVETEXTUREPROC ActiveTexture=nullptr;
 PFNGLGENFRAMEBUFFERSPROC GenFramebuffers=nullptr;
 PFNGLBINDFRAMEBUFFERPROC BindFramebuffer=nullptr;
 PFNGLFRAMEBUFFERTEXTURE2DPROC FramebufferTexture2D=nullptr;
 PFNGLGENRENDERBUFFERSPROC GenRenderbuffers=nullptr;
 PFNGLBINDRENDERBUFFERPROC BindRenderbuffer=nullptr;
 PFNGLRENDERBUFFERSTORAGEPROC RenderbufferStorage=nullptr;
 PFNGLFRAMEBUFFERRENDERBUFFERPROC FramebufferRenderbuffer=nullptr;
 PFNGLCHECKFRAMEBUFFERSTATUSPROC CheckFramebufferStatus=nullptr;
 bool Load(){
  bool ok=true;
  auto load=[&](auto& fn,const char* name){
   fn=reinterpret_cast<std::decay_t<decltype(fn)>>(th04_desktop::GetGLProcAddress(name));
   if(!fn){
    std::string msg=std::string("Missing required OpenGL entry point: ")+name;
    th04_desktop::ReportError(msg.c_str());
    ok=false;
   }
  };
  load(CreateShader,"glCreateShader");
  load(ShaderSource,"glShaderSource");
  load(CompileShader,"glCompileShader");
  load(GetShaderiv,"glGetShaderiv");
  load(GetShaderInfoLog,"glGetShaderInfoLog");
  load(DeleteShader,"glDeleteShader");
  load(CreateProgram,"glCreateProgram");
  load(AttachShader,"glAttachShader");
  load(BindAttribLocation,"glBindAttribLocation");
  load(LinkProgram,"glLinkProgram");
  load(GetProgramiv,"glGetProgramiv");
  load(GetProgramInfoLog,"glGetProgramInfoLog");
  load(GetUniformLocation,"glGetUniformLocation");
  load(UseProgram,"glUseProgram");
  load(UniformMatrix4fv,"glUniformMatrix4fv");
  load(Uniform1i,"glUniform1i");
  load(Uniform4fv,"glUniform4fv");
  load(GenBuffers,"glGenBuffers");
  load(BindBuffer,"glBindBuffer");
  load(BufferData,"glBufferData");
  load(EnableVertexAttribArray,"glEnableVertexAttribArray");
  load(DisableVertexAttribArray,"glDisableVertexAttribArray");
  load(VertexAttrib4f,"glVertexAttrib4f");
  load(VertexAttribPointer,"glVertexAttribPointer");
  load(ActiveTexture,"glActiveTexture");
  load(GenFramebuffers,"glGenFramebuffers");
  load(BindFramebuffer,"glBindFramebuffer");
  load(FramebufferTexture2D,"glFramebufferTexture2D");
  load(GenRenderbuffers,"glGenRenderbuffers");
  load(BindRenderbuffer,"glBindRenderbuffer");
  load(RenderbufferStorage,"glRenderbufferStorage");
  load(FramebufferRenderbuffer,"glFramebufferRenderbuffer");
  load(CheckFramebufferStatus,"glCheckFramebufferStatus");
  return ok;
 }
};
DesktopGl dgl;
}
#define glCreateShader dgl.CreateShader
#define glShaderSource dgl.ShaderSource
#define glCompileShader dgl.CompileShader
#define glGetShaderiv dgl.GetShaderiv
#define glGetShaderInfoLog dgl.GetShaderInfoLog
#define glDeleteShader dgl.DeleteShader
#define glCreateProgram dgl.CreateProgram
#define glAttachShader dgl.AttachShader
#define glBindAttribLocation dgl.BindAttribLocation
#define glLinkProgram dgl.LinkProgram
#define glGetProgramiv dgl.GetProgramiv
#define glGetProgramInfoLog dgl.GetProgramInfoLog
#define glGetUniformLocation dgl.GetUniformLocation
#define glUseProgram dgl.UseProgram
#define glUniformMatrix4fv dgl.UniformMatrix4fv
#define glUniform1i dgl.Uniform1i
#define glUniform4fv dgl.Uniform4fv
#define glGenBuffers dgl.GenBuffers
#define glBindBuffer dgl.BindBuffer
#define glBufferData dgl.BufferData
#define glEnableVertexAttribArray dgl.EnableVertexAttribArray
#define glDisableVertexAttribArray dgl.DisableVertexAttribArray
#define glVertexAttrib4f dgl.VertexAttrib4f
#define glVertexAttribPointer dgl.VertexAttribPointer
#define glActiveTexture dgl.ActiveTexture
#define glGenFramebuffers dgl.GenFramebuffers
#define glBindFramebuffer dgl.BindFramebuffer
#define glFramebufferTexture2D dgl.FramebufferTexture2D
#define glGenRenderbuffers dgl.GenRenderbuffers
#define glBindRenderbuffer dgl.BindRenderbuffer
#define glRenderbufferStorage dgl.RenderbufferStorage
#define glFramebufferRenderbuffer dgl.FramebufferRenderbuffer
#define glCheckFramebufferStatus dgl.CheckFramebufferStatus
#endif
#include <array>
#include <vector>
#include <map>
#include <cmath>
#include <unordered_map>
#include <cstring>
#include <stdexcept>
#include <algorithm>
namespace th5w::web::graphics {
using Matrix=std::array<float,16>;
Matrix Unit(){Matrix m{};m[0]=m[5]=m[10]=m[15]=1;return m;}
Matrix Multiply(const Matrix& a,const Matrix& b){Matrix r{};for(int c=0;c<4;c++)for(int row=0;row<4;row++)for(int k=0;k<4;k++)r[c*4+row]+=a[k*4+row]*b[c*4+k];return r;}
struct VertexData { float x,y,z,w,u,v,r,g,b,a; };
struct AnimatedVertex : VertexData { Offset motion; };
struct Texture{int width=0,height=0;std::vector<unsigned char> rgba;GLuint atlas=0;int x=0,y=0;bool page=false;};
static bool spriteAtlases=true;
struct State{
 std::array<float,4> pelletShadow{};
 int spriteRows=0;
 GLuint lower=0;
 bool textured=false,stipple=false,blend=false,depth=false,scissor=false;GLenum src=GL_ONE,dst=GL_ZERO,env=GL_MODULATE,polygon=GL_FILL;GLuint texture=0;std::array<GLboolean,4> mask{1,1,1,1};std::array<GLint,4> clip{0,0,640,480};};
static State state;static std::vector<State> states;
static Matrix projection=Unit(),model=Unit();static std::vector<Matrix> ps,ms;
static GLenum matrixMode=GL_MODELVIEW,primitive;static std::array<float,4> color{1,1,1,1};static float u=0,v=0;
static GLuint program=0,buffer=0,white=0,maskTexture=0;
static GLuint gameFramebuffer=0,gameTexture=0,gameDepth=0;
static GLuint terrainTexture=0;
static GLint spriteRowsUniform,pelletShadowUniform;
static bool drawingTerrain=false;
static GLint terrainUniform,phaseUniform,transformUniform,textureUniform,stippleUniform,envUniform,maskUniform,whiteMaskUniform;
static std::map<GLuint,Texture> textures;static std::vector<VertexData> batch;
static std::vector<AnimatedVertex> vertices,triangles;
static std::vector<AnimatedVertex> animatedBatch;
static size_t BatchSize(){return batch.size()+animatedBatch.size();}
static State batchState;static GLenum batchMode=GL_TRIANGLES;static uint64_t drawCalls=0,submitted=0;
// A tick can consume hit flashes and advance draw-side state. Reuse its
// batches on intermediate swaps instead of calling the scene a second time.
struct RecordedDraw { State state; GLenum mode; GLuint vbo; GLsizei count; };
static std::vector<RecordedDraw> draws;
// Screen effects sample the layers below them, so a cached texture would
// cover interpolated actors with a still image from the logic tick.
struct ScreenPass { size_t before; std::function<void()> draw; };
static std::vector<ScreenPass> screenPasses;
static size_t recorded=0;
static bool recording=false, moving=false, reusable=false;
static int phase=256;
static Offset offset;
struct Sample { unsigned frame=0; float x=0,y=0; Offset delta; };
static std::unordered_map<const void*,Sample> samples;
static unsigned frame=0;

#ifdef __EMSCRIPTEN__
// The browser owns the GPU objects. A WASM heap restore alone cannot undo
// a texture deletion, or release objects from a discarded prediction.
extern "C" EMSCRIPTEN_KEEPALIVE void th04_release_texture(GLuint id) {
    glDeleteTextures(1,&id);
}
extern "C" EMSCRIPTEN_KEEPALIVE void th04_release_buffer(GLuint id) {
    glDeleteBuffers(1,&id);
}
extern "C" EMSCRIPTEN_KEEPALIVE void th04_restore_texture(GLuint id) {
    const auto& t=textures.at(id);
    glBindTexture(GL_TEXTURE_2D,id);
    glTexSubImage2D(GL_TEXTURE_2D,0,0,0,t.width,t.height,GL_RGBA,GL_UNSIGNED_BYTE,t.rgba.data());
}
// Keep the last displayed positions, not poses from the checkpoint.
struct DisplayPose { const void* slot; float x,y; };
extern "C" EMSCRIPTEN_KEEPALIVE void th04_save_motion() {
    std::vector<DisplayPose> last;
    for(const auto& [slot,s]:samples) if(s.frame==frame) last.push_back({slot,s.x,s.y});
    EM_ASM({ Module['th04Motion']=HEAPU8.slice($0,$0+$1); },last.data(),last.size()*sizeof(DisplayPose));
}
extern "C" EMSCRIPTEN_KEEPALIVE void th04_restore_motion() {
    const size_t bytes=EM_ASM_INT({ return Module['th04Motion'].length; });
    std::vector<DisplayPose> last(bytes/sizeof(DisplayPose));
    EM_ASM({ HEAPU8.set(Module['th04Motion'],$0); },last.data());
    samples.clear();
    ++frame;
    for(const auto& p:last) samples[p.slot]={frame,p.x,p.y,{}};
}
#endif

void BeginMotion(bool enabled) {
    recorded=0;
    screenPasses.clear();
    recording=reusable=enabled;
    moving=false;
    ++frame;
    if(!enabled) samples.clear();
}
void EndMotion() { recording=false; }
void FramebufferEffect(const std::function<void()>& draw) {
    if(!recording || !reusable) { draw(); return; }
    Flush();
    screenPasses.push_back({recorded,draw});
    recording=false;
    draw();
    Flush();
    recording=true;
}
void Forget(const void* slot) { if(!samples.empty()) samples.erase(slot); }

Offset Track(const void* slot,float x,float y,bool snapped) {
    if(!recording) return {};
    auto& s=samples[slot];
    if(s.frame==frame) return s.delta;
    x/=16; y/=16;
    const float dx=snapped ? x-std::floor(x) : 0;
    const float dy=snapped ? y-std::floor(y) : 0;
    const bool continuous=s.frame && s.frame+1==frame &&
        std::abs(x-s.x)<=64 && std::abs(y-s.y)<=64;
    s={frame,x,y,{dx+(continuous?s.x-x:0),dy+(continuous?s.y-y:0),dx,dy}};
    return s.delta;
}
Offset Follow(const void* slot) {
    if(!recording || !slot) return {};
    const auto it=samples.find(slot);
    return it!=samples.end() && it->second.frame==frame ? it->second.delta : Offset{};
}
Motion::Motion(Offset value):saved(offset) { offset=value; }
Motion::~Motion() { offset=saved; }

static Matrix& Current(){return matrixMode==GL_PROJECTION?projection:model;}
GLuint Shader(GLenum kind,const char* source){GLuint id=glCreateShader(kind);glShaderSource(id,1,&source,nullptr);glCompileShader(id);GLint ok=0;glGetShaderiv(id,GL_COMPILE_STATUS,&ok);if(!ok){char error[2048];glGetShaderInfoLog(id,sizeof(error),nullptr,error);throw std::runtime_error(error);}return id;}
// Draws, readbacks and framebuffer copies share the same 480-line coordinates.
constexpr int surfaceHeight = 480;
bool Initialize(){
#ifndef __EMSCRIPTEN__
 if(!dgl.Load())return false;
#endif
 const char* vs=R"(
 #ifdef GL_ES
 precision mediump int;
 #endif
 attribute vec4 position, color, motion;
 attribute vec2 texcoord;
 uniform mat4 transform;
 uniform int phase;
 uniform vec4 pelletShadow;
 uniform int spriteRows;
 uniform bool terrainLayer;
 varying vec2 uv;
 varying vec4 tint;
 void main(){
    gl_Position=transform*position;
    gl_PointSize=1.;
    vec2 shift=mix(motion.xy,motion.zw,float(phase)/256.);
    // Move sprites and their hit markers as a unit on the game pixel grid.
    if(!terrainLayer && spriteRows==0 && pelletShadow.a==0.) shift=floor(shift+.5);
    gl_Position.xy+=shift*vec2(1./320.,-1./240.);
    uv=texcoord; tint=color;
 })";
 const char* fs=
#ifdef __EMSCRIPTEN__
 "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n"
#else
 "#version 120\n"
#endif
 R"(
 uniform sampler2D image, maskImage;
 uniform vec4 pelletShadow;
 uniform int spriteRows;
 uniform bool useStipple, replaceTexture, whiteMask;
 uniform bool terrainLayer;
 varying vec2 uv;
 varying vec4 tint;
 // Interpolate vertically after suppressing alternating scanlines. A
 // half-pixel shift must not change the contrast of dithered terrain.
 vec4 terrain(vec2 coord,float dy){
    float f=fract(.5-coord.y/dy);
    vec2 row=vec2(0.,dy), p=coord+row*f;
    vec4 a=texture2D(image,p+2.*row), b=texture2D(image,p+row);
    vec4 c=texture2D(image,p), d=texture2D(image,p-row);
    vec4 e=texture2D(image,p-2.*row), g=texture2D(image,p-3.*row);
    // Keep fine detail with a narrow center and small negative outer taps.
    // The weights sum to one and attenuate alternating rows by 7/8.
    vec4 here=(22.*c+7.*(b+d)-2.*(a+e))/32.;
    vec4 next=(22.*d+7.*(c+e)-2.*(b+g))/32.;
    // Match slopes across row boundaries; keep contrast at half steps.
    vec4 s0=.65*(d-b)-.075*(e-a);
    vec4 s1=.65*(e-c)-.075*(g-b);
    vec4 value=mix(here,next,f*f*(3.-2.*f))+f*(1.-f)*mix(s0,-s1,f);
    return clamp(value,min(min(b,c),min(d,e)),max(max(b,c),max(d,e)));
 }
 // A negative row count joins a second cel below the first. Blend in
 // premultiplied color so transparent edges don't darken the sprite.
 vec4 spriteRow(float row,float height){
    float v=(row+.5)/height;
    if(v>=1. || v< (spriteRows<0 ? -1. : 0.)) return vec4(0.);
    vec4 c=v<0. ? texture2D(maskImage,vec2(uv.x,v+1.)) : texture2D(image,vec2(uv.x,v));
    return vec4(c.rgb*c.a,c.a);
 }
 vec4 scrollingSprite(){
    float h=abs(float(spriteRows)), y=uv.y*h-.5;
    vec4 c=mix(spriteRow(floor(y),h),spriteRow(floor(y)+1.,h),fract(y));
    if(c.a>0.) c.rgb/=c.a;
    return c;
 }
 void main(){
    if(useStipple&&texture2D(maskImage,mod(floor(gl_FragCoord.xy),32.)/32.).a<.5)discard;
    if(pelletShadow.a>0.){
       // TH02's radial coverage preserves the area of the 52-pixel pellet.
       // Only the shading comes from TH04's original 8x8 shadow mask.
       vec2 d=(uv-.5)*8.;
       float coverage=smoothstep(-9.,9.,52./3.14159265-dot(d,d));
       float shade=texture2D(image,uv).a;
       gl_FragColor=vec4(mix(tint.rgb,pelletShadow.rgb,shade),coverage*tint.a);
       return;
    }
    vec4 pixel=terrainLayer ? terrain(uv,1./400.) : (spriteRows!=0 ? scrollingSprite() : texture2D(image,uv));
    gl_FragColor=whiteMask?vec4(tint.rgb,pixel.a):(replaceTexture?pixel:pixel*tint);
 })";
 GLuint a=Shader(GL_VERTEX_SHADER,vs),b=Shader(GL_FRAGMENT_SHADER,fs);program=glCreateProgram();glAttachShader(program,a);glAttachShader(program,b);
 glBindAttribLocation(program,0,"position");glBindAttribLocation(program,1,"texcoord");glBindAttribLocation(program,2,"color");glBindAttribLocation(program,3,"motion");glLinkProgram(program);glDeleteShader(a);glDeleteShader(b);GLint ok=0;glGetProgramiv(program,GL_LINK_STATUS,&ok);if(!ok){char error[2048]{};glGetProgramInfoLog(program,sizeof(error),nullptr,error);
#ifndef __EMSCRIPTEN__
 th04_desktop::ReportError(error[0]?error:"OpenGL shader program link failed");
#endif
 return false;}
 terrainUniform=glGetUniformLocation(program,"terrainLayer");
 spriteRowsUniform=glGetUniformLocation(program,"spriteRows");
 pelletShadowUniform=glGetUniformLocation(program,"pelletShadow");
 phaseUniform=glGetUniformLocation(program,"phase");
 maskUniform=glGetUniformLocation(program,"maskImage");transformUniform=glGetUniformLocation(program,"transform");textureUniform=glGetUniformLocation(program,"image");stippleUniform=glGetUniformLocation(program,"useStipple");envUniform=glGetUniformLocation(program,"replaceTexture");whiteMaskUniform=glGetUniformLocation(program,"whiteMask");
 glGenBuffers(1,&buffer);glGenTextures(1,&white);glBindTexture(GL_TEXTURE_2D,white);const unsigned char pixel[]={255,255,255,255};glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,1,1,0,GL_RGBA,GL_UNSIGNED_BYTE,pixel);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
 glGenTextures(1,&maskTexture);glBindTexture(GL_TEXTURE_2D,maskTexture);
#ifdef __EMSCRIPTEN__
 // Both sampler units must be complete before the first stipple upload.
 glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,1,1,0,GL_RGBA,GL_UNSIGNED_BYTE,pixel);
#endif
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_REPEAT);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_REPEAT);glPixelStorei(GL_UNPACK_ALIGNMENT,1);
 glGenTextures(1,&gameTexture);glBindTexture(GL_TEXTURE_2D,gameTexture);glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,640,surfaceHeight,0,GL_RGBA,GL_UNSIGNED_BYTE,nullptr);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
 glGenFramebuffers(1,&gameFramebuffer);glBindFramebuffer(GL_FRAMEBUFFER,gameFramebuffer);glFramebufferTexture2D(GL_FRAMEBUFFER,GL_COLOR_ATTACHMENT0,GL_TEXTURE_2D,gameTexture,0);glGenRenderbuffers(1,&gameDepth);glBindRenderbuffer(GL_RENDERBUFFER,gameDepth);glRenderbufferStorage(GL_RENDERBUFFER,GL_DEPTH_COMPONENT16,640,surfaceHeight);glFramebufferRenderbuffer(GL_FRAMEBUFFER,GL_DEPTH_ATTACHMENT,GL_RENDERBUFFER,gameDepth);return glCheckFramebufferStatus(GL_FRAMEBUFFER)==GL_FRAMEBUFFER_COMPLETE;
}
void BeginFrame(){Flush();recorded=0;drawCalls=submitted=0;glBindFramebuffer(GL_FRAMEBUFFER,gameFramebuffer);glViewport(0,0,640,surfaceHeight);}
void Present(){
 Flush();const auto oldProjection=projection,oldModel=model;const auto oldMode=matrixMode;PushAttrib(GL_ALL_ATTRIB_BITS);
 glBindFramebuffer(GL_FRAMEBUFFER,0);
#ifdef __EMSCRIPTEN__
 // Crop only at presentation: canvas rows 0..399 show game rows 40..439.
 glViewport(0, -(surfaceHeight - 400) / 2, 640, surfaceHeight);
#else
 int fbW=640,fbH=480;th04_desktop::GetDrawableSize(&fbW,&fbH);
 glDisable(GL_SCISSOR_TEST);glColorMask(1,1,1,1);
 glViewport(0,0,fbW,fbH);glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);
 int vpW=fbW,vpH=fbH;
 if(fbW*480>fbH*640)vpW=(fbH*640)/480; else vpH=(fbW*480)/640;
 glViewport((fbW-vpW)/2,(fbH-vpH)/2,vpW,vpH);
#endif
 Disable(GL_BLEND);Disable(GL_SCISSOR_TEST);Disable(GL_DEPTH_TEST);Disable(GL_POLYGON_STIPPLE);Enable(GL_TEXTURE_2D);BindTexture(GL_TEXTURE_2D,gameTexture);TexEnv(GL_TEXTURE_ENV,GL_TEXTURE_ENV_MODE,GL_REPLACE);PolygonMode(GL_FRONT_AND_BACK,GL_FILL);ColorMask(1,1,1,1);MatrixMode(GL_PROJECTION);Identity();Ortho(0,640,0,480,-1,1);MatrixMode(GL_MODELVIEW);Identity();Color(1,1,1,1);Begin(GL_QUADS);TexCoord(0,0);Vertex(0,0);TexCoord(1,0);Vertex(640,0);TexCoord(1,1);Vertex(640,480);TexCoord(0,1);Vertex(0,480);End();Flush();projection=oldProjection;model=oldModel;matrixMode=oldMode;PopAttrib();
}
void PelletShadow(const float* rgb){
 Flush();
 if(rgb) state.pelletShadow={rgb[0],rgb[1],rgb[2],1};
 else state.pelletShadow={};
}
void ScrollingSprite(int rows,GLuint lower){
 Flush();
 state.spriteRows=lower ? -rows : rows;
 state.lower=lower;
}
void Begin(GLenum value){primitive=value;vertices.clear();}
void Vertex(float x,float y,float z){vertices.push_back({{x,y,z,1,u,v,color[0],color[1],color[2],color[3]},offset});}
void TexCoord(float x,float y){u=x;v=y;}
void Color(float r,float g,float b,float a){color={r,g,b,a};}
void End(){
 if(vertices.empty())return;triangles.clear();GLenum mode=primitive;
 auto triangle=[&](int a,int b,int c){triangles.push_back(vertices[a]);triangles.push_back(vertices[b]);triangles.push_back(vertices[c]);};
 if(primitive==GL_QUADS){mode=GL_TRIANGLES;for(size_t i=0;i+3<vertices.size();i+=4){if(state.polygon==GL_LINE){for(int j=0;j<4;j++){triangles.push_back(vertices[i+j]);triangles.push_back(vertices[i+(j+1)%4]);}mode=GL_LINES;}else{triangle(i,i+1,i+2);triangle(i,i+2,i+3);}}}
 else if(primitive==GL_POLYGON){mode=state.polygon==GL_LINE?GL_LINE_LOOP:GL_TRIANGLES;if(mode==GL_TRIANGLES)for(size_t i=1;i+1<vertices.size();i++)triangle(0,i,i+1);else triangles=vertices;}
 else if(primitive==GL_TRIANGLE_STRIP){mode=GL_TRIANGLES;for(size_t i=0;i+2<vertices.size();i++)if(i&1)triangle(i+1,i,i+2);else triangle(i,i+1,i+2);}
 else triangles=vertices;
 if(mode==GL_LINE_LOOP){triangles.clear();for(size_t i=0;i<vertices.size();i++){triangles.push_back(vertices[i]);triangles.push_back(vertices[(i+1)%vertices.size()]);}mode=GL_LINES;}
 State drawState=state;const Texture* region=nullptr;int atlasSize=1;
 if(state.pelletShadow[3]){
    // Leave a pixel around the 8x8 mask for subpixel edge coverage.
    for(auto& point:triangles){
       const float x=point.u>0 ? 1.f : -1.f, y=point.v>0 ? 1.f : -1.f;
       point.x+=x; point.y+=y; point.u+=x/8; point.v+=y/8;
    }
 }else if(state.spriteRows){
    // Include one transparent row on both edges for the filter footprint.
    const float h=float(std::abs(state.spriteRows));
    for(auto& point:triangles){
       const float pad=point.v>0 ? 1.f : (state.lower ? -h-1.f : -1.f);
       point.y+=pad;
       point.v+=pad/h;
    }
 }
 if(spriteAtlases&&state.textured){auto found=textures.find(state.texture);if(found!=textures.end()&&found->second.atlas&&std::all_of(triangles.begin(),triangles.end(),[](const VertexData& p){return p.u>=0&&p.u<=1&&p.v>=0&&p.v<=1;})){region=&found->second;drawState.texture=region->atlas;atlasSize=textures.at(region->atlas).width;}}
 const auto texture=[](const State& value){return value.textured&&value.texture?value.texture:white;};
 const bool matches=texture(drawState)==texture(batchState)&&drawState.stipple==batchState.stipple&&drawState.blend==batchState.blend&&drawState.depth==batchState.depth&&drawState.scissor==batchState.scissor&&drawState.src==batchState.src&&drawState.dst==batchState.dst&&drawState.env==batchState.env&&drawState.textured==batchState.textured&&drawState.mask==batchState.mask&&(!drawState.scissor||drawState.clip==batchState.clip)&&mode==batchMode;
 const bool animated=recording || std::any_of(triangles.begin(),triangles.end(),[](const AnimatedVertex& v){
    const auto& d=v.motion;
    return d.x0 || d.y0 || d.x1 || d.y1;
 });
 if(BatchSize() && (!matches || animated==animatedBatch.empty() || BatchSize()+triangles.size()>65536))Flush();
 if(!BatchSize()){batchState=drawState;batchMode=mode;}
 const Matrix transform=Multiply(projection,model);
 for(auto point:triangles){
  if(region){point.u=(region->x+point.u*region->width)/atlasSize;point.v=(region->y+point.v*region->height)/atlasSize;}const float x=point.x,y=point.y,z=point.z;
  point.x=transform[0]*x+transform[4]*y+transform[8]*z+transform[12];point.y=transform[1]*x+transform[5]*y+transform[9]*z+transform[13];
  point.z=transform[2]*x+transform[6]*y+transform[10]*z+transform[14];point.w=transform[3]*x+transform[7]*y+transform[11]*z+transform[15];
  if(animated){
   if(point.motion.x0!=point.motion.x1 || point.motion.y0!=point.motion.y1) moving=true;
   animatedBatch.push_back(point);
  }
  else batch.push_back(point);
 }
}
static void Submit(const State& batchState,GLenum batchMode,GLsizei count,bool animated) {
 glUseProgram(program);
 glUniform1i(phaseUniform,phase);
 glUniform1i(spriteRowsUniform,batchState.spriteRows);
 glUniform4fv(pelletShadowUniform,1,batchState.pelletShadow.data());
 glUniform1i(terrainUniform,batchState.textured && terrainTexture && batchState.texture==terrainTexture);
 const GLsizei stride=animated ? sizeof(AnimatedVertex) : sizeof(VertexData);
 for(int n=0;n<3;n++)glEnableVertexAttribArray(n);
 glVertexAttribPointer(0,4,GL_FLOAT,GL_FALSE,stride,nullptr);
 glVertexAttribPointer(1,2,GL_FLOAT,GL_FALSE,stride,(void*)(4*sizeof(float)));
 glVertexAttribPointer(2,4,GL_FLOAT,GL_FALSE,stride,(void*)(6*sizeof(float)));
 if(animated){
    glEnableVertexAttribArray(3);
    glVertexAttribPointer(3,4,GL_FLOAT,GL_FALSE,stride,(void*)sizeof(VertexData));
 }else{
    glDisableVertexAttribArray(3);
    glVertexAttrib4f(3,0,0,0,0);
 }
 const Matrix transform=Unit();glUniformMatrix4fv(transformUniform,1,GL_FALSE,transform.data());glUniform1i(textureUniform,0);glUniform1i(maskUniform,1);glUniform1i(stippleUniform,batchState.stipple);glUniform1i(envUniform,batchState.textured&&batchState.env==GL_REPLACE);glUniform1i(whiteMaskUniform,batchState.textured&&batchState.env==GL_ADD);
 batchState.blend?glEnable(GL_BLEND):glDisable(GL_BLEND);batchState.depth?glEnable(GL_DEPTH_TEST):glDisable(GL_DEPTH_TEST);batchState.scissor?glEnable(GL_SCISSOR_TEST):glDisable(GL_SCISSOR_TEST);glBlendFunc(batchState.src,batchState.dst);glColorMask(batchState.mask[0],batchState.mask[1],batchState.mask[2],batchState.mask[3]);
 if(batchState.scissor)glScissor(batchState.clip[0],batchState.clip[1],batchState.clip[2],batchState.clip[3]);
 glActiveTexture(GL_TEXTURE1);glBindTexture(GL_TEXTURE_2D,batchState.lower ? batchState.lower : maskTexture);glActiveTexture(GL_TEXTURE0);glBindTexture(GL_TEXTURE_2D,batchState.textured&&batchState.texture?batchState.texture:white);
 glDrawArrays(batchMode,0,count);++drawCalls;submitted+=count;glBindTexture(GL_TEXTURE_2D,state.texture);
}
void Flush(){
 const GLsizei count=GLsizei(BatchSize());
 if(!count)return;
 const bool animated=!animatedBatch.empty();
 GLuint target=buffer;
 if(recording && reusable && !drawingTerrain) {
    if(recorded==draws.size()) {
        GLuint vbo;
        glGenBuffers(1,&vbo);
#ifdef __EMSCRIPTEN__
        EM_ASM({ Module['th04Gpu']?.buffers.push($0); },vbo);
#endif
        draws.push_back({{},0,vbo,0});
    }
    target=draws[recorded].vbo;
    draws[recorded++]={batchState,batchMode,target,count};
 }
 glBindBuffer(GL_ARRAY_BUFFER,target);
 if(animated)glBufferData(GL_ARRAY_BUFFER,count*sizeof(AnimatedVertex),animatedBatch.data(),GL_STREAM_DRAW);
 else glBufferData(GL_ARRAY_BUFFER,count*sizeof(VertexData),batch.data(),GL_STREAM_DRAW);
 Submit(batchState,batchMode,count,animated);
 animatedBatch.clear();
 batch.clear();
}
// Compose the tile ring once per tick. Only its flattened quad needs to
// survive for subsequent refreshes, before any effects or actors are drawn.
void BeginTerrain() {
 Flush();
 drawingTerrain=true;
}
void EndTerrain(int left,int bottom,Offset scroll) {
 Flush();
 drawingTerrain=false;
 constexpr int width=384,height=400;
 if(!terrainTexture) {
    glGenTextures(1,&terrainTexture);
#ifdef __EMSCRIPTEN__
    EM_ASM({ Module['th04Gpu']?.created.push($0); },terrainTexture);
#endif
    glBindTexture(GL_TEXTURE_2D,terrainTexture);
    glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,width,height,0,GL_RGBA,GL_UNSIGNED_BYTE,nullptr);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
 } else glBindTexture(GL_TEXTURE_2D,terrainTexture);
 glCopyTexSubImage2D(GL_TEXTURE_2D,0,0,0,left,bottom,width,height);
 const GLuint saved=state.texture;
 BindTexture(GL_TEXTURE_2D,terrainTexture);
 Motion layer(scroll);
 Begin(GL_QUADS);
 TexCoord(0,0); Vertex(left,bottom);
 TexCoord(1,0); Vertex(left+width,bottom);
 TexCoord(1,1); Vertex(left+width,bottom+height);
 TexCoord(0,1); Vertex(left,bottom+height);
 End();
 BindTexture(GL_TEXTURE_2D,saved);
}
bool MotionPhase(int value,bool redraw) {
 if(!redraw) { phase=value; return false; }
 if(!reusable || !recorded || !moving || value<=phase) return false;
 phase=value;
 return ReplayView();
}
bool ReplayView() {
 if(!reusable || !recorded) return false;
 drawCalls=submitted=0;
 glBindFramebuffer(GL_FRAMEBUFFER,gameFramebuffer);
 glViewport(0,0,640,surfaceHeight);
 glDisable(GL_SCISSOR_TEST);
 glColorMask(1,1,1,1);
 glClearColor(0,0,0,1);
 glClear(GL_COLOR_BUFFER_BIT);
 size_t pass=0;
 for(size_t i=0;i<=recorded;++i) {
    while(pass<screenPasses.size() && screenPasses[pass].before==i) {
        screenPasses[pass++].draw();
        Flush();
    }
    if(i==recorded) break;
    const auto& d=draws[i];
    glBindBuffer(GL_ARRAY_BUFFER,d.vbo);
    Submit(d.state,d.mode,d.count,true);
 }
 return true;
}
void Clear(GLbitfield bits){Flush();state.scissor?glEnable(GL_SCISSOR_TEST):glDisable(GL_SCISSOR_TEST);if(state.scissor)glScissor(state.clip[0],state.clip[1],state.clip[2],state.clip[3]);glColorMask(state.mask[0],state.mask[1],state.mask[2],state.mask[3]);glClear(bits);}
void Scissor(GLint x,GLint y,GLsizei w,GLsizei h){state.clip={x,y,w,h};}

void MatrixMode(GLenum value){matrixMode=value;}
void PushMatrix(){(matrixMode==GL_PROJECTION?ps:ms).push_back(Current());}
void PopMatrix(){auto& s=matrixMode==GL_PROJECTION?ps:ms;if(s.empty())throw std::runtime_error("Graphics matrix stack underflow");Current()=s.back();s.pop_back();}
void Identity(){Current()=Unit();}
void Ortho(double l,double r,double b,double t,double n,double f){Matrix m=Unit();m[0]=2/(r-l);m[5]=2/(t-b);m[10]=-2/(f-n);m[12]=-(r+l)/(r-l);m[13]=-(t+b)/(t-b);m[14]=-(f+n)/(f-n);Current()=Multiply(Current(),m);}
void Translate(float x,float y,float z){Matrix m=Unit();m[12]=x;m[13]=y;m[14]=z;Current()=Multiply(Current(),m);}
void Scale(float x,float y,float z){Matrix m=Unit();m[0]=x;m[5]=y;m[10]=z;Current()=Multiply(Current(),m);}
void Enable(GLenum value){if(value==GL_TEXTURE_2D)state.textured=true;else if(value==GL_POLYGON_STIPPLE)state.stipple=true;else{if(value==GL_BLEND)state.blend=true;if(value==GL_DEPTH_TEST)state.depth=true;if(value==GL_SCISSOR_TEST)state.scissor=true;}}
void Disable(GLenum value){if(value==GL_TEXTURE_2D)state.textured=false;else if(value==GL_POLYGON_STIPPLE)state.stipple=false;else{if(value==GL_BLEND)state.blend=false;if(value==GL_DEPTH_TEST)state.depth=false;if(value==GL_SCISSOR_TEST)state.scissor=false;}}
void BindTexture(GLenum,GLuint id){state.texture=id;}
// Plane-OR flashes can upload both halves of a boss to one scratch
// texture. Do not replay an earlier draw with the later pixels.
static void InvalidateTexture(GLuint id) {
 if(!reusable) return;
 for(size_t i=0;i<recorded;++i) {
    const auto& s=draws[i].state;
    if(s.textured && s.texture==id) { reusable=false; break; }
 }
}
void TexImage(GLenum target,GLint level,GLint,GLsizei w,GLsizei h,GLint border,GLenum format,GLenum type,const void* data){
#ifdef __EMSCRIPTEN__
 if(!textures.count(state.texture)) EM_ASM({ Module['th04Gpu']?.created.push($0); },state.texture);
#endif
 Flush();InvalidateTexture(state.texture);glBindTexture(target,state.texture);Texture& t=textures[state.texture];t.atlas=0;t.width=w;t.height=h;t.rgba.assign(w*h*4,0);const auto* p=static_cast<const unsigned char*>(data);if(data&&type!=GL_UNSIGNED_BYTE)throw std::runtime_error("Unsupported texture pixel type");
 if(p)for(int i=0;i<w*h;i++){auto* d=t.rgba.data()+i*4;if(format==GL_RGBA)memcpy(d,p+i*4,4);else if(format==GL_RGB){memcpy(d,p+i*3,3);d[3]=255;}else if(format==GL_LUMINANCE_ALPHA){d[0]=d[1]=d[2]=p[i*2];d[3]=p[i*2+1];}else if(format==GL_ALPHA){d[0]=d[1]=d[2]=255;d[3]=p[i];}else d[0]=d[1]=d[2]=d[3]=p[i];}
 glTexImage2D(target,level,GL_RGBA,w,h,border,GL_RGBA,GL_UNSIGNED_BYTE,t.rgba.data());
}
void TexSubImage(GLenum target,GLint level,GLint x,GLint y,GLsizei w,GLsizei h,GLenum format,GLenum type,const void* data){
#ifdef __EMSCRIPTEN__
 EM_ASM({ Module['th04Gpu']?.updated.add($0); },state.texture);
#endif
 Flush();InvalidateTexture(state.texture);glBindTexture(target,state.texture);auto& t=textures[state.texture];t.atlas=0;if(format!=GL_RGBA||type!=GL_UNSIGNED_BYTE)throw std::runtime_error("Unsupported texture update");if(x<0||y<0||x+w>t.width||y+h>t.height)throw std::runtime_error("Texture update bounds");for(int row=0;row<h;row++)memcpy(t.rgba.data()+((y+row)*t.width+x)*4,static_cast<const unsigned char*>(data)+row*w*4,w*4);glTexSubImage2D(target,level,x,y,w,h,format,type,data);}
void TexParameter(GLenum t,GLenum p,GLint v){Flush();auto found=textures.find(state.texture);if(found!=textures.end())found->second.atlas=0;glBindTexture(t,state.texture);glTexParameteri(t,p,v==GL_CLAMP?GL_CLAMP_TO_EDGE:v);}
void TexLevel(GLenum,GLint,GLenum p,GLint* out){const auto& t=textures[state.texture];*out=p==GL_TEXTURE_WIDTH?t.width:t.height;}
void GetTexImage(GLenum,GLint,GLenum format,GLenum type,void* out){if(format!=GL_RGBA||type!=GL_UNSIGNED_BYTE)throw std::runtime_error("Unsupported texture read");const auto& t=textures[state.texture];memcpy(out,t.rgba.data(),t.rgba.size());}
void DeleteTextures(GLsizei n,const GLuint* ids){Flush();
 for(int i=0;i<n;++i) InvalidateTexture(ids[i]);
 for(int i=0;i<n;i++){auto found=textures.find(ids[i]);if(found!=textures.end()&&found->second.page)for(auto& entry:textures)if(entry.second.atlas==ids[i])entry.second.atlas=0;textures.erase(ids[i]);}
#ifdef __EMSCRIPTEN__
 if(EM_ASM_INT({return !!Module['th04Gpu'];})){
    for(int i=0;i<n;++i) EM_ASM({ Module['th04Gpu'].deleted.push($0); },ids[i]);
    return;
 }
#endif
 glDeleteTextures(n,ids);}
void SpriteAtlasEnabled(bool enabled){Flush();spriteAtlases=enabled;}
GLuint MakeSpriteAtlas(const GLuint* ids,int count){
 Flush();std::vector<GLuint> items;
 for(int i=0;i<count;i++){auto found=textures.find(ids[i]);if(found!=textures.end()&&found->second.width>0&&found->second.width<=128&&found->second.height>0&&found->second.height<=128)items.push_back(ids[i]);}
 std::sort(items.begin(),items.end());items.erase(std::unique(items.begin(),items.end()),items.end());
 std::stable_sort(items.begin(),items.end(),[](GLuint a,GLuint b){return textures[a].height>textures[b].height;});if(items.empty())return 0;
 int size=256;std::vector<std::array<int,2>> positions;
 for(;;){int x=0,y=0,row=0;positions.clear();for(auto id:items){const auto& t=textures.at(id);if(x+t.width>size){x=0;y+=row;row=0;}positions.push_back({x,y});x+=t.width;row=std::max(row,t.height);}if(y+row<=size)break;size*=2;if(size>2048)throw std::runtime_error("TH04 sprite atlas bounds");}
 GLuint id;glGenTextures(1,&id);auto& atlas=textures[id];atlas.page=true;atlas.width=atlas.height=size;atlas.rgba.assign(size*size*4,0);
#ifdef __EMSCRIPTEN__
 EM_ASM({ Module['th04Gpu']?.created.push($0); },id);
#endif
 for(size_t i=0;i<items.size();i++){auto& t=textures.at(items[i]);t.atlas=id;t.x=positions[i][0];t.y=positions[i][1];for(int row=0;row<t.height;row++)memcpy(atlas.rgba.data()+((t.y+row)*size+t.x)*4,t.rgba.data()+row*t.width*4,t.width*4);}
 glBindTexture(GL_TEXTURE_2D,id);glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,size,size,0,GL_RGBA,GL_UNSIGNED_BYTE,atlas.rgba.data());glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);glBindTexture(GL_TEXTURE_2D,state.texture);return id;
}
void PolygonMode(GLenum,GLenum mode){state.polygon=mode;}
void Stipple(const GLubyte* bits){Flush();
 for(size_t i=0;i<recorded;++i) if(draws[i].state.stipple) reusable=false;
 std::array<unsigned char,32*32*4> data{};for(int y=0;y<32;y++)for(int x=0;x<32;x++)data[(y*32+x)*4+3]=(bits[y*4+x/8]&(128>>(x%8)))?255:0;glActiveTexture(GL_TEXTURE1);glBindTexture(GL_TEXTURE_2D,maskTexture);glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,32,32,0,GL_RGBA,GL_UNSIGNED_BYTE,data.data());glActiveTexture(GL_TEXTURE0);glBindTexture(GL_TEXTURE_2D,state.texture);}
void PushAttrib(GLbitfield){states.push_back(state);}
void PopAttrib(){if(states.empty())throw std::runtime_error("Graphics state stack underflow");state=states.back();states.pop_back();BindTexture(GL_TEXTURE_2D,state.texture);}
void TexEnv(GLenum,GLenum,GLfloat value){state.env=GLenum(value);}
void Blend(GLenum s,GLenum d){state.src=s;state.dst=d;}
void ColorMask(GLboolean a,GLboolean b,GLboolean c,GLboolean d){state.mask={a,b,c,d};}
}

extern "C" EMSCRIPTEN_KEEPALIVE double th05_graphics_stat(int kind){using namespace th5w::web::graphics;if(kind==0)return drawCalls;if(kind==1)return submitted;if(kind==2)return textures.size();if(kind==3){size_t bytes=0;for(const auto& value:textures)bytes+=value.second.rgba.size();return bytes;}return BatchSize();}
extern "C" void th05_read_framebuffer(unsigned char* out_rgba640x480){
 using namespace th5w::web::graphics;
 if(!out_rgba640x480||!gameFramebuffer)return;
 Flush();
 glBindFramebuffer(GL_FRAMEBUFFER,gameFramebuffer);
 std::vector<unsigned char> tmp(640*480*4);
 glReadPixels(0,0,640,surfaceHeight,GL_RGBA,GL_UNSIGNED_BYTE,tmp.data());
 for(int y=0;y<480;y++)memcpy(out_rgba640x480+y*640*4,tmp.data()+(479-y)*640*4,640*4);
}
