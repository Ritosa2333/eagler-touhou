#include "Renderer.hpp"
#include <GLES3/gl3.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>
#include <map>
#include <stdexcept>
#include <vector>

namespace th143 {
namespace {
constexpr char vs[] = R"GLSL(#version 300 es
layout(location=0) in vec4 position;
layout(location=1) in vec2 texcoord;
layout(location=2) in vec4 color;
out vec2 uv;
out vec4 tint;
out float depth;
void main() {
    gl_Position=vec4(position.x/320.-position.w,position.w-position.y/240.,position.z,position.w);
    depth=position.w;
    uv=texcoord;
    tint=color;
})GLSL";
constexpr char fs[] = R"GLSL(#version 300 es
precision highp float;
in vec2 uv;
in vec4 tint;
in float depth;
uniform sampler2D image,maskTex;
uniform bool composite,alphaTest;
uniform vec2 fogRange;
uniform vec3 fogColor;
out vec4 pixel;
void main() {
    pixel=texture(image,uv)*tint;
    if(alphaTest && pixel.a<=0.) discard;
    if(fogRange.y>fogRange.x)
        pixel.rgb=mix(fogColor,pixel.rgb,clamp((fogRange.y-depth)/(fogRange.y-fogRange.x),0.,1.));
    if(composite) pixel.a=texture(maskTex,gl_FragCoord.xy/vec2(1280.,960.)).a;
})GLSL";

void attach(GLuint program, GLenum type, const char* text) {
    GLuint shader=glCreateShader(type);
    glShaderSource(shader,1,&text,nullptr);
    glCompileShader(shader);
    GLint status=0;
    glGetShaderiv(shader,GL_COMPILE_STATUS,&status);
    if(!status) {
        char log[1024]{};
        glGetShaderInfoLog(shader,sizeof(log),nullptr,log);
        glDeleteShader(shader);
        throw std::runtime_error(log);
    }
    glAttachShader(program,shader);
    glDeleteShader(shader);
}

struct Texture {
    GLuint id=0;
    int width=0,height=0,scale=1;

    Texture()=default;
    Texture(const Texture&)=delete;
    ~Texture(){ if(id) glDeleteTextures(1,&id); }
    void upload(int w,int h,const void* rgba) {
        if(!id) glGenTextures(1,&id);
        width=w; height=h;
        glBindTexture(GL_TEXTURE_2D,id);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_LINEAR);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
        glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA8,w,h,0,GL_RGBA,GL_UNSIGNED_BYTE,rgba);
    }
};
struct Target {
    GLuint fbo=0,depth=0;
    Texture texture;
    ~Target() {
        if(fbo) glDeleteFramebuffers(1,&fbo);
        if(depth) glDeleteRenderbuffers(1,&depth);
    }
    void bind() const {
        glBindFramebuffer(GL_FRAMEBUFFER,fbo);
        glViewport(0,0,texture.width,texture.height);
        glDisable(GL_SCISSOR_TEST);
        glDepthMask(GL_TRUE);
    }
    void create(int w,int h,bool withDepth=false) {
        texture.upload(w,h,nullptr);
        glGenFramebuffers(1,&fbo);
        bind();
        glFramebufferTexture2D(GL_FRAMEBUFFER,GL_COLOR_ATTACHMENT0,GL_TEXTURE_2D,texture.id,0);
        if(withDepth) {
            glGenRenderbuffers(1,&depth);
            glBindRenderbuffer(GL_RENDERBUFFER,depth);
            glRenderbufferStorage(GL_RENDERBUFFER,GL_DEPTH_COMPONENT16,w,h);
            glFramebufferRenderbuffer(GL_FRAMEBUFFER,GL_DEPTH_ATTACHMENT,GL_RENDERBUFFER,depth);
        }
        if(glCheckFramebufferStatus(GL_FRAMEBUFFER)!=GL_FRAMEBUFFER_COMPLETE)
            throw std::runtime_error("TH143 framebuffer initialization failed");
    }
    void clear(float a=1) const {
        bind();
        glClearColor(0,0,0,a);
        glClear(GL_COLOR_BUFFER_BIT|GL_DEPTH_BUFFER_BIT);
    }
};

struct Color {float r=1,g=1,b=1,a=1;};
struct Vertex {float x,y,z,w,u,v; Color color;};
constexpr int quad[]{0,1,2,0,2,3};
void blend(int mode) {
    constexpr GLenum factors[][2]={{GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA},{GL_SRC_ALPHA,GL_ONE},
        {GL_SRC_ALPHA,GL_ONE},{GL_ONE,GL_ZERO},{GL_ONE_MINUS_DST_COLOR,GL_ONE_MINUS_SRC_COLOR},
        {GL_DST_COLOR,GL_ZERO},{GL_ONE_MINUS_SRC_COLOR,GL_ONE_MINUS_SRC_ALPHA},
        {GL_DST_ALPHA,GL_ONE_MINUS_DST_ALPHA},{GL_SRC_ALPHA,GL_ONE},{GL_SRC_ALPHA,GL_ONE}};
    if(mode<0||mode>9) throw std::runtime_error("Invalid ANM blend");
    glBlendEquation(mode==2?GL_FUNC_REVERSE_SUBTRACT:mode==8?GL_MIN:mode==9?GL_MAX:GL_FUNC_ADD);
    glBlendFunc(factors[mode][0],factors[mode][1]);
}

struct Batch {
    GLuint id;
    int mode;
    bool clip;
    int u=1,v=1;
    bool point=false;
    int depth=-1;
    bool always=false,alpha=true;
    const Command* fog=nullptr;
    bool operator==(const Batch& b) const {
        return id==b.id&&mode==b.mode&&clip==b.clip&&u==b.u&&v==b.v&&point==b.point&&
            depth==b.depth&&always==b.always&&alpha==b.alpha&&fog==b.fog;
    }
};
}

struct Renderer::Impl {
    GLuint program=0,vao=0,vbo=0;
    GLint maskUniform,alphaUniform,fogRange,fogColor;
    Target screen,world[2],source,photos,pause,mask,preview;
    bool previewPending=false,previewValid=false;
    std::map<int,uint64_t> lastUse;
    uint64_t clock=0;
    Texture white;
    std::map<int,Texture> textures;
    std::vector<Vertex> data;
    Batch batch{};
    int phase=3,transition=0,serial=0;
    bool paused=false;
    float dx=0,dy=0;

    void init() {
        program=glCreateProgram();
        attach(program,GL_VERTEX_SHADER,vs);
        attach(program,GL_FRAGMENT_SHADER,fs);
        glLinkProgram(program);
        GLint linked;
        glGetProgramiv(program,GL_LINK_STATUS,&linked);
        if(!linked) throw std::runtime_error("Cannot link TH143 shader");
        glUseProgram(program);
        glUniform1i(glGetUniformLocation(program,"maskTex"),1);
        maskUniform=glGetUniformLocation(program,"composite");
        alphaUniform=glGetUniformLocation(program,"alphaTest");
        fogRange=glGetUniformLocation(program,"fogRange");
        fogColor=glGetUniformLocation(program,"fogColor");
        glGenVertexArrays(1,&vao);
        glBindVertexArray(vao);
        glGenBuffers(1,&vbo);
        glBindBuffer(GL_ARRAY_BUFFER,vbo);
        for(int i=0;i<3;i++) {
            glEnableVertexAttribArray(i);
            glVertexAttribPointer(i,i==1?2:4,GL_FLOAT,GL_FALSE,sizeof(Vertex),
                reinterpret_cast<void*>(uintptr_t(i==0?0:i==1?16:24)));
        }
        const uint32_t color=0xffffffff;
        white.upload(1,1,&color);
        screen.create(1280,960,true);
        for(auto& target:world) target.create(640,480,true);
        mask.create(1280,960);
        pause.create(192,224);
        glBindFramebuffer(GL_FRAMEBUFFER,0);
    }
    ~Impl() {
        if(vbo) glDeleteBuffers(1,&vbo);
        if(vao) glDeleteVertexArrays(1,&vao);
        if(program) glDeleteProgram(program);
    }

    void flush() {
        if(data.empty()) return;
        glBindTexture(GL_TEXTURE_2D,batch.id);
        constexpr GLenum wrap[]={GL_REPEAT,GL_CLAMP_TO_EDGE,GL_MIRRORED_REPEAT};
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,wrap[std::clamp(batch.u,0,2)]);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,wrap[std::clamp(batch.v,0,2)]);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,batch.point?GL_NEAREST:GL_LINEAR);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,batch.point?GL_NEAREST:GL_LINEAR);
        glEnable(GL_BLEND);
        blend(transition==2?0:batch.mode);
        if(transition==1) glBlendFuncSeparate(GL_ZERO,GL_ONE,GL_SRC_ALPHA,GL_ONE);
        glUniform1i(maskUniform,transition==2);
        glUniform1i(alphaUniform,batch.alpha);
        if(!transition&&batch.fog) {
            const auto& c=*batch.fog;
            glUniform2f(fogRange,c.x,c.y);
            glUniform3f(fogColor,c.w,c.h,c.rotation);
        } else glUniform2f(fogRange,0,0);
        if(!transition&&batch.clip) {
            glEnable(GL_SCISSOR_TEST);
            if(phase<3) glScissor(116,4,408,472); else glScissor(256,32,768,896);
        } else glDisable(GL_SCISSOR_TEST);
        if(!transition&&batch.depth>=0) {
            glEnable(GL_DEPTH_TEST);
            glDepthFunc(batch.always?GL_ALWAYS:GL_LEQUAL);
            glDepthMask(batch.depth?GL_TRUE:GL_FALSE);
        } else glDisable(GL_DEPTH_TEST);
        glBufferData(GL_ARRAY_BUFFER,GLsizeiptr(data.size()*sizeof(Vertex)),data.data(),GL_STREAM_DRAW);
        glDrawArrays(GL_TRIANGLES,0,GLsizei(data.size()));
        data.clear();
    }
    void use(Batch next) {
        if(!(batch==next)) flush();
        batch=next;
    }
    void rect(float x,float y,float w,float h,float rot,float u0,float v0,float u1,float v1,
              Color a,Color b,float pivotX,float pivotY,bool vertical=false) {
        float co=std::cos(rot),si=std::sin(rot);
        for(int i:quad) {
            bool right=i==1||i==2,bottom=i>=2;
            float px=x+(right?w:0)-pivotX,py=y+(bottom?h:0)-pivotY;
            data.push_back({pivotX+px*co-py*si,pivotY+px*si+py*co,0,1,
                            right?u1:u0,bottom?v1:v0,(vertical?bottom:right)?b:a});
        }
    }

    // Preserve the two logical-size world copies and the final high-resolution
    // projection. UI sprites and photographs sample the latter before layer 24.
    void advance(int next) {
        while(phase<next) {
            flush();
            const auto& from=world[phase%2];
            ++phase;
            const auto& to=phase==3?screen:world[phase%2];
            const int k=phase==3?2:1;
            const int x=int(std::nearbyint(dx)),y=int(std::nearbyint(dy));
            to.clear();
            glBindFramebuffer(GL_READ_FRAMEBUFFER,from.fbo);
            glEnable(GL_SCISSOR_TEST);
            if(phase<3) glScissor(116,4,408,472); else glScissor(256,32,768,896);
            glBlitFramebuffer(116,4,524,476,116*k+x,4*k-y,524*k+x,476*k-y,GL_COLOR_BUFFER_BIT,GL_NEAREST);
            to.bind();
        }
    }

    void snapshot(Target& dest,int x,int y,int w,int h) {
        flush();
        dest.bind();
        glBindFramebuffer(GL_READ_FRAMEBUFFER,screen.fbo);
        glBlitFramebuffer(x,y,x+w,y+h,0,0,dest.texture.width,dest.texture.height,GL_COLOR_BUFFER_BIT,GL_LINEAR);
        screen.bind();
    }

    void capturePreview() {
        if(!previewPending) return;
        flush();
        if(!preview.fbo) preview.create(288,336);
        preview.bind();
        glBindFramebuffer(GL_READ_FRAMEBUFFER,screen.fbo);
        // The selector texture uses top-to-bottom rows.
        glBlitFramebuffer(256,32,1024,928,0,336,288,0,GL_COLOR_BUFFER_BIT,GL_LINEAR);
        screen.bind();
        previewValid=true;
        previewPending=false;
    }

    void photograph(const Command& c) {
        if(serial==int(c.x0)) return;
        flush();
        // Input coordinates are logical; @R addresses physical atlas pixels.
        // Render upright in texture coordinates. The source framebuffer's Y
        // axis is inverted, and both sampler axes repeat across screen edges.
        photos.bind();
        glViewport(int(c.w0),int(c.h0),int(c.alpha),int(c.r));
        use({source.texture.id,3,false,0,0,false,-1,false,false});
        const float co=std::cos(c.rotation),si=std::sin(c.rotation);
        for(int i:quad) {
            bool right=i==1||i==2,bottom=i>=2;
            float x=(right?.5f:-.5f)*c.w,y=(bottom?.5f:-.5f)*c.h;
            data.push_back({right?640.f:0.f,bottom?0.f:480.f,0,1,
                            (c.x+x*co-y*si)/640.f,1-(c.y+x*si+y*co)/480.f,{}});
        }
        flush();
        screen.bind();
        serial=int(c.x0);
    }
    void background(const Command&);
    void sprite(Command,const Command*,const Command*,const Command*,const Command*,bool,
                const std::function<void(int)>&);
};

void Renderer::Impl::background(const Command& c) {
    const int flags=int(c.h0),count=int(c.w0);
    if(flags&1) {
        flush();
        glEnable(GL_SCISSOR_TEST);
        if(phase<3) glScissor(116,4,408,472); else glScissor(256,32,768,896);
        glDepthMask(GL_TRUE);
        if(flags&4) glClearColor(0,0,0,1); else glClearColor(c.w,c.h,c.rotation,1);
        glClear(GL_COLOR_BUFFER_BIT|GL_DEPTH_BUFFER_BIT);
    }
    const auto* mesh=stage_draw_mesh(unsigned(c.x0)+unsigned(c.y0)*65536u,count);
    if(count&&!mesh) throw std::runtime_error("Invalid TH143 background range");
    for(int i=0;i<count;i++) {
        const auto& t=mesh[i];
        int packed=int(std::abs(t.key)),alias=packed%8000,bits=packed/8000;
        int key=alias>=7000?alias:(alias-1)/64*1000+(alias-1)%64;
        const Texture& texture=alias==7999?white:textures[key];
        if(!texture.id) continue;
        use({texture.id,bits&15,true,(bits>>6)&3,(bits>>8)&3,t.key<0,
             bits&1024?-1:!(bits&16),bool(flags&2),true,bits&32?nullptr:&c});
        for(int j=0;j<3;j++) {
            const auto* p=t.vertices+j*10;
            data.push_back({320*p[3]+192*p[0],240*p[3]-224*p[1],p[2],p[3],
                            p[4],p[5],{p[6],p[7],p[8],p[9]}});
        }
    }
}

void Renderer::Impl::sprite(Command c,const Command* color,const Command* uv,
                            const Command* space,const Command* ring,bool stage,
                            const std::function<void(int)>& load) {
    int key=int(c.texture);
    Color a{c.r,c.g,c.b,c.alpha},b=a;
    if(color) {
        b={color->y0,color->w0,color->h0,color->x};
        if(color->x0==1||space) a=b;
    }
    if(key==-800) {
        if(!paused) snapshot(pause,256,32,768,896);
        paused=true;
        use({pause.texture.id,0,true});
        for(auto offset:std::array<std::pair<int,int>,4>{{{0,0},{-3,0},{3,0},{0,3}}}) {
            bool center=offset.first==0&&offset.second==0;
            Color tint{(center?126:64)/255.f,64/255.f,(center?64:126)/255.f,c.alpha*128/255};
            rect(c.x+offset.first,c.y+offset.second,c.w,c.h,0,0,1,1,0,tint,tint,0,0);
        }
        return;
    }
    if(key==-606) {
        int flags=int(c.x0),ax=flags&3,ay=flags>>2&3;
        use({white.id,flags>>4,false});
        rect(c.x-(ax==0?c.w/2:ax==2?c.w:0),c.y-(ay==0?c.h/2:ay==2?c.h:0),
             c.w,c.h,c.rotation,0,0,1,1,a,{c.y0,c.w0,c.h0,c.blend},c.x,c.y);
        return;
    }
    if(key==-604||key==-605||key==-611) {
        const int n=int(c.x0)%8192;
        if(n<3||n>4096||c.w<=0) return;
        use({white.id,int(c.x0)/8192,stage&&c.layer<24,1,1,false,-1,false,key!=-604});
        const float half=key==-611?c.h*.5f:.5f;
        for(int j=0;j<n;j++) {
            auto at=[&](int i,float r,Color tint) {
                float angle=c.rotation+i*6.283185307f/n;
                data.push_back({c.x+std::cos(angle)*r,c.y+std::sin(angle)*r,0,1,0,0,tint});
            };
            if(key==-604) {
                Color edge{c.y0,c.w0,c.h0,c.h};
                at(j,0,a); at(j,c.w,edge); at(j+1,c.w,edge);
            } else {
                for(int i:quad) at(j+(i>=2),i==1||i==2?c.w+half:std::max(0.f,c.w-half),a);
            }
        }
        return;
    }
    const bool laser=key<=-10000000,annulus=!laser&&key<=-1000000;
    if(laser) key=-key-10000000;
    if(annulus) key=ring?int(ring->x0):(-key-1000000)/100;
    if(key<0) return;
    if(key>=70000) {
        if(!textures.count(key)&&load) load(key);
        lastUse[key]=++clock;
    }
    const Texture& t=key==16000&&photos.fbo?photos.texture:textures[key];
    if(!t.id) return;
    if(laser) {
        use({t.id,int(c.blend)&15,true,1,1,bool(int(c.blend)&16)});
        std::array<float,16> p;
        static_assert(sizeof(c)==sizeof(p));
        std::memcpy(p.data(),&c,sizeof(c));
        for(int k:{1,5,9}) data.push_back({p[k],p[k+1],0,1,p[k+2],p[k+3]/t.height,{1,1,1,c.b}});
        return;
    }
    const float u0=c.x0*t.scale/t.width+(uv?uv->x0:0),v0=c.y0*t.scale/t.height+(uv?uv->y0:0);
    const float u1=u0+c.w0*t.scale/t.width*(uv&&!annulus?uv->w0:1);
    const float v1=v0+c.h0*t.scale/t.height*(uv?uv->h0:1);
    const int wrap=key>=70000?1:0;
    const int wu=uv?int(uv->x):wrap,wv=uv?int(uv->y):wrap;
    const bool point=uv&&uv->rotation;
    if(annulus) {
        int n=ring?int(ring->y0):(-int(c.texture)-1000000)%100;
        if(n<2||n>4096) return;
        use({t.id,uv?int(uv->w):0,true,wu,wv,point});
        for(int j=0;j<n-1;j++) for(int i:quad) {
            float k=float(j+(i>=2))/(n-1),angle=c.rotation+c.blend*k;
            bool inner=i==1||i==2;
            float r=c.w+(inner?-c.h:c.h)/2;
            data.push_back({c.x+r*std::cos(angle),c.y+r*std::sin(angle),0,1,
                inner?u1:u0,(uv?uv->y0:0)+(uv?uv->h:1)*k,inner?b:a});
        }
        return;
    }
    if(c.w==0||c.h==0||a.a<=0) return;
    bool clip=stage&&c.layer<24&&((key>=9000&&key<14000)||(key>=15000&&key<16000));
    use({t.id,int(c.blend),clip,wu,wv,point,space?int(bool(space->w)):-1,space&&c.layer>=20});
    if(transition==2) { c.x/=2;c.y/=2;c.w/=2;c.h/=2; }
    if(!space) {
        rect(c.x,c.y,c.w,c.h,c.rotation,u0,v0,u1,v1,a,b,c.x+c.w/2,c.y+c.h/2,color&&color->x0==3);
        return;
    }
    // Keep homogeneous W so the GPU clips and interpolates rotated 3D VMs.
    constexpr int axes[][3]={{0,1,2},{0,2,1},{1,0,2},{1,2,0},{2,0,1},{2,1,0}};
    const float angles[]{space->x0,space->y0,c.rotation},distance=space->h*.5f/std::tan(.261799388f);
    for(int i:quad) {
        bool right=i==1||i==2,bottom=i>=2;
        float x=(right-(space->x==0?.5f:space->x==1?0.f:1.f))*c.w;
        float y=(bottom-(space->y==0?.5f:space->y==1?0.f:1.f))*c.h,z=0;
        for(int axis:axes[std::clamp(int(space->w0),0,5)]) {
            float co=std::cos(angles[axis]),si=std::sin(angles[axis]);
            if(axis==0) { float next=y*co-z*si; z=y*si+z*co; y=next; }
            if(axis==1) { float next=x*co+z*si; z=-x*si+z*co; x=next; }
            if(axis==2) { float next=x*co-y*si; y=x*si+y*co; x=next; }
        }
        float depth=distance-space->h0-z,w=depth/distance;
        data.push_back({320*w+c.x+x-320,240*w+c.y+y-240,(10001*depth-20000)/(9999*distance),
                        w,right?u1:u0,bottom?v1:v0,a});
    }
}

Renderer::Renderer():impl(std::make_unique<Impl>()) { impl->init(); }
Renderer::~Renderer()=default;
void Renderer::upload(int key,int w,int h,const uint8_t* rgba,int scale) {
    auto& texture=impl->textures[key];
    texture.upload(w,h,rgba);
    texture.scale=scale;
}
void Renderer::dropBank(int slot) {
    auto& textures=impl->textures;
    textures.erase(textures.lower_bound(slot*1000),textures.lower_bound((slot+1)*1000));
}
void Renderer::resetScene() {
    impl->serial=0;
    impl->previewValid=impl->previewPending=false;
    impl->paused=false;
    if(impl->photos.fbo) impl->photos.clear(0);
}

void Renderer::requestPreview() { impl->previewPending=true; }
std::vector<uint8_t> Renderer::previewPixels() {
    if(!impl->previewValid) return {};
    std::vector<uint8_t> pixels(288*336*4);
    glBindFramebuffer(GL_READ_FRAMEBUFFER,impl->preview.fbo);
    glReadPixels(0,0,288,336,GL_RGBA,GL_UNSIGNED_BYTE,pixels.data());
    glBindFramebuffer(GL_READ_FRAMEBUFFER,0);
    return pixels;
}

void Renderer::draw(const Command* commands,int count,int w,int h,bool stage,const std::function<void(int)>& load) {
    auto& r=*impl;
    glUseProgram(r.program);
    glBindVertexArray(r.vao);
    glBindBuffer(GL_ARRAY_BUFFER,r.vbo);
    glActiveTexture(GL_TEXTURE0);
    glDisable(GL_CULL_FACE);
    glColorMask(GL_TRUE,GL_TRUE,GL_TRUE,GL_TRUE);
    bool capture=false,paused=false;
    for(int i=0;i<count;i++) {
        const auto& c=commands[i];
        if(c.texture==-426&&int(c.x0)!=r.serial) {
            if(!r.photos.fbo) {
                r.photos.create(1280,960);
                r.photos.clear(0);
                r.source.create(1280,960);
            }
            capture=true;
        }
    }
    r.dx=r.dy=0;
    r.transition=0;
    r.phase=stage?0:3;
    (stage?r.world[0]:r.screen).clear();
    const Command *color=nullptr,*uv=nullptr,*space=nullptr,*ring=nullptr;
    for(int i=0;i<count;i++) {
        const auto& c=commands[i];
        if(c.layer>=20) r.advance(3);
        if(c.layer>=24) r.capturePreview();
        if(c.layer>=24&&capture) {
            r.snapshot(r.source,0,0,1280,960);
            capture=false;
        }
        switch(int(c.texture)) {
        case -431: ring=&c; break;
        case -430: r.advance(c.x0<15?0:c.x0<25?1:c.x0<42?2:3); break;
        case -429: r.dx=c.x0; r.dy=c.y0; break;
        case -428:
            r.flush();
            r.transition=int(c.x0);
            glActiveTexture(GL_TEXTURE1);
            glBindTexture(GL_TEXTURE_2D,r.transition==2?r.mask.texture.id:r.white.id);
            glActiveTexture(GL_TEXTURE0);
            if(r.transition==1) r.mask.clear(0); else r.screen.bind();
            color=uv=space=ring=nullptr;
            break;
        case -427: r.background(c); break;
        case -426: r.photograph(c); break;
        case -425: space=&c; break;
        case -424: uv=&c; break;
        case -423: color=&c; break;
        default:
            if(std::isfinite(c.x+c.y+c.w+c.h+c.rotation)) r.sprite(c,color,uv,space,ring,stage,load);
            if(c.texture==-800) paused=true;
            color=uv=space=ring=nullptr;
        }
    }
    r.advance(3);
    r.flush();
    r.capturePreview();
    r.paused=paused;
    while(r.lastUse.size()>256) {
        auto oldest=std::min_element(r.lastUse.begin(),r.lastUse.end(),[](auto& a,auto& b){return a.second<b.second;});
        r.textures.erase(oldest->first);
        r.lastUse.erase(oldest);
    }
    glBindFramebuffer(GL_FRAMEBUFFER,0);
    glDisable(GL_SCISSOR_TEST);
    glViewport(0,0,w,h);
    glClearColor(0,0,0,1);
    glClear(GL_COLOR_BUFFER_BIT);
    int width=std::min(w,h*4/3),height=width*3/4,x=(w-width)/2,y=(h-height)/2;
    glBindFramebuffer(GL_READ_FRAMEBUFFER,r.screen.fbo);
    glBlitFramebuffer(0,0,1280,960,x,y,x+width,y+height,GL_COLOR_BUFFER_BIT,GL_LINEAR);
    glBindFramebuffer(GL_FRAMEBUFFER,0);
    glBindVertexArray(0);
}
}
