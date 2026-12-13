#include "PlayerFront.hpp"
#include "Renderer.hpp"
#include <eagler/presentation/SdlGameViewport.hpp>
#include <eagler/presentation/AndroidFrontBuffer.hpp>
#include <android/native_window.h>
#include <jni.h>
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <algorithm>
#include <cmath>
#include <android/native_window_jni.h>
#include <thread>
#include <condition_variable>
#include <mutex>

namespace playerfront {

constexpr int side=160;
struct Placement {
    ARect src{},dst{};
    bool valid() const {return src.right>src.left&&src.bottom>src.top&&dst.right>dst.left&&dst.bottom>dst.top;}
};
static Placement place(const eagler::presentation::GameViewport& vp,int ox,int oy,int dx,int dy){
    Placement p;
    p.src={std::max(0,-ox),std::max(0,-oy),std::min(side,640-ox),std::min(side,480-oy)};
    auto x=[&](int u){return vp.x+int(std::round((u+ox+dx)*vp.width/640.f));};
    auto y=[&](int v){return vp.y+int(std::round((v+oy+dy)*vp.height/480.f));};
    p.dst={x(p.src.left),y(p.src.top),x(p.src.right),y(p.src.bottom)};
    return p;
}
static GLuint target,tex;
static bool valid=false,visible=false,failed=false,available=false,cached=false;
static bool sprite=false,early=false,canMove=false;
static SDL_Window* host=nullptr;
static bool flipY=false;
struct Job {
    Placement tile{};
    bool draw=false,flip=false;
    GLuint image=0;
    GLsync ready=nullptr,done=nullptr;
};
// Only this thread binds the transparent surface. The game waits for command
// submission, not GPU completion. Paired GL fences protect the shared image.
struct PlayerSurface {
    std::mutex mutex;
    std::condition_variable cv;
    std::thread thread;
    ANativeWindow* window=nullptr;
    EGLDisplay display=EGL_NO_DISPLAY;
    EGLContext ctx=EGL_NO_CONTEXT;
    EGLSurface surface=EGL_NO_SURFACE;
    EGLint width=0,height=0;
    GLuint sourceFbo=0;
    Job* work=nullptr;
    bool stop=false,live=false,init=false;
    ARect last{};
    static void clear(ARect a,int h) {
        if(a.right<=a.left||a.bottom<=a.top)return;
        glScissor(a.left,h-a.bottom,a.right-a.left,a.bottom-a.top);
        glClear(GL_COLOR_BUFFER_BIT);
    }
    void eraseOld(const ARect& b) {
        const auto& a=last;
        if(a.left>=a.right||a.top>=a.bottom)return;
        glEnable(GL_SCISSOR_TEST);
        if(b.left>=a.right||b.right<=a.left||b.top>=a.bottom||b.bottom<=a.top||b.left>=b.right)clear(a,height);
        else {
            clear({a.left,a.top,a.right,b.top},height);
            clear({a.left,b.bottom,a.right,a.bottom},height);
            int t=std::max(a.top,b.top),u=std::min(a.bottom,b.bottom);
            clear({a.left,t,b.left,u},height);
            clear({b.right,t,a.right,u},height);
        }
        glDisable(GL_SCISSOR_TEST);
    }
    bool open(EGLContext main,EGLConfig config){
        EGLint alpha=0;
        if(!eglGetConfigAttrib(display,config,EGL_ALPHA_SIZE,&alpha)||alpha<8)return false;
        EGLint attrs[]={EGL_CONTEXT_CLIENT_VERSION,3,EGL_NONE};
        ctx=eglCreateContext(display,config,main,attrs);
        if(ctx==EGL_NO_CONTEXT)return false;
        surface=eglCreateWindowSurface(display,config,window,nullptr);
        if(surface==EGL_NO_SURFACE||!eglMakeCurrent(display,surface,surface,ctx))return false;
        if(!eglQuerySurface(display,surface,EGL_WIDTH,&width)||!eglQuerySurface(display,surface,EGL_HEIGHT,&height))return false;
        glClearColor(0,0,0,0);glClear(GL_COLOR_BUFFER_BIT);
        if(!eagler::presentation::FrontBuffer(nullptr,config,true))return false;
        SDL_Log("Player front buffer: %dx%d single buffer",width,height);
        glClear(GL_COLOR_BUFFER_BIT);glFlush();
        glGenFramebuffers(1,&sourceFbo);
        return glGetError()==GL_NO_ERROR;
    }
    bool apply(Job& j){
        ARect dst=j.draw?j.tile.dst:ARect{};
        if(j.ready){
            glWaitSync(j.ready,0,GL_TIMEOUT_IGNORED);
            glDeleteSync(j.ready);j.ready=nullptr;
        }
        if(j.draw){
            glBindFramebuffer(GL_READ_FRAMEBUFFER,sourceFbo);
            glFramebufferTexture2D(GL_READ_FRAMEBUFFER,GL_COLOR_ATTACHMENT0,GL_TEXTURE_2D,j.image,0);
            if(glCheckFramebufferStatus(GL_READ_FRAMEBUFFER)!=GL_FRAMEBUFFER_COMPLETE)return false;
        }
        eraseOld(dst);
        if(j.draw){
            const ARect& src=j.tile.src;
            // The origin of the EGL window is at bottom left. The game
            // texture uses top-down logical coordinates before presentation.
            const int y0=j.flip?480-src.top:src.top,y1=j.flip?480-src.bottom:src.bottom;
            glBlitFramebuffer(src.left,y0,src.right,y1,dst.left,height-dst.top,dst.right,height-dst.bottom,
                              GL_COLOR_BUFFER_BIT,eagler::presentation::NearestScalingEnabled(false) ? GL_NEAREST : GL_LINEAR);
        }
        j.done=glFenceSync(GL_SYNC_GPU_COMMANDS_COMPLETE,0);
        glFlush();
        last=dst;
        return j.done&&glGetError()==GL_NO_ERROR;
    }
    void run(EGLContext main,EGLConfig config){
        std::unique_lock lock(mutex);
        live=open(main,config);
        if(!live)SDL_Log("Player front buffer unavailable: init egl=%x gl=%x",eglGetError(),glGetError());
        init=true;cv.notify_all();
        while(live){
            cv.wait(lock,[&]{return stop||work;});
            if(stop)break;
            live=apply(*work);
            if(!live)SDL_Log("Player front buffer unavailable: render egl=%x gl=%x",eglGetError(),glGetError());
            work=nullptr;cv.notify_all();
        }
        if(eglGetCurrentContext()!=EGL_NO_CONTEXT){
            if(sourceFbo)glDeleteFramebuffers(1,&sourceFbo);
            glDisable(GL_SCISSOR_TEST);glClear(GL_COLOR_BUFFER_BIT);glFlush();
            EGLint mode=0;
            if(eglQueryContext(display,ctx,EGL_RENDER_BUFFER,&mode)&&mode==EGL_SINGLE_BUFFER){
                eagler::presentation::FrontBuffer(nullptr,nullptr,false);
            }
            eglMakeCurrent(display,EGL_NO_SURFACE,EGL_NO_SURFACE,EGL_NO_CONTEXT);
        }
        if(surface!=EGL_NO_SURFACE)eglDestroySurface(display,surface);
        if(ctx!=EGL_NO_CONTEXT)eglDestroyContext(display,ctx);
        eglReleaseThread();
        ctx=EGL_NO_CONTEXT;surface=EGL_NO_SURFACE;sourceFbo=0;last={};
    }
    bool ensure(){
        std::unique_lock lock(mutex);
        if(!window)return false;
        if(!thread.joinable()){
            display=eglGetCurrentDisplay();
            EGLContext main=eglGetCurrentContext();
            EGLConfig config=static_cast<EGLConfig>(SDL_EGL_GetCurrentConfig());
            stop=init=false;
            thread=std::thread(&PlayerSurface::run,this,main,config);
            cv.wait(lock,[&]{return init;});
        }
        return live;
    }
    bool send(Job& j){
        std::unique_lock lock(mutex);
        if(!live)return false;
        work=&j;
        cv.notify_all();
        cv.wait(lock,[&]{return !work;});
        return live;
    }
    void detach(){
        {
            std::lock_guard lock(mutex);
            stop=true;cv.notify_all();
        }
        if(thread.joinable())thread.join();
        if(window)ANativeWindow_release(window);
        window=nullptr;live=false;
    }
};
static PlayerSurface overlay;
static std::mutex life;
extern "C" JNIEXPORT void JNICALL Java_com_touhouonline_touhouonline_GameActivity_frontWindow(
    JNIEnv* env,jclass,jobject surface){
    auto* next=surface?ANativeWindow_fromSurface(env,surface):nullptr;
    std::lock_guard lock(life);
    overlay.detach();
    overlay.window=next;
}

void shutdown(){
    std::lock_guard lock(life);overlay.detach();
    visible=available=active=cached=false;
    if(target)glDeleteFramebuffers(1,&target);
    if(tex)glDeleteTextures(1,&tex);
    target=tex=0;
}
void begin(bool play){
    early=false;canMove=cached&&valid;
    active=available && play;
    cached=valid=false;
    pass=Base;sprite=false;
}
void group(Pass p){
    if(auto r=touhou::sdl::current())r->flush();
    pass=p;
}
bool capture(unsigned w,unsigned h,unsigned parent){
    if(w!=640||h!=480||!active||pass==Base||(!valid&&pass==Cover))return false;
    if(!target){
        GLint saved=0;glGetIntegerv(GL_TEXTURE_BINDING_2D,&saved);
        glGenTextures(1,&tex);glBindTexture(GL_TEXTURE_2D,tex);
        glTexStorage2D(GL_TEXTURE_2D,1,GL_RGBA8,w,h);
        glBindTexture(GL_TEXTURE_2D,saved);
        glGenFramebuffers(1,&target);glBindFramebuffer(GL_DRAW_FRAMEBUFFER,target);
        glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER,GL_COLOR_ATTACHMENT0,GL_TEXTURE_2D,tex,0);
        if(glCheckFramebufferStatus(GL_DRAW_FRAMEBUFFER)!=GL_FRAMEBUFFER_COMPLETE){
            SDL_Log("LayerFail FBO");glBindFramebuffer(GL_DRAW_FRAMEBUFFER,parent);
            glDeleteFramebuffers(1,&target);glDeleteTextures(1,&tex);target=tex=0;
            failed=true;available=active=false;return false;
        }
    }
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER,target);
    glColorMask(1,1,1,1);
    if(!valid){
        glDisable(GL_SCISSOR_TEST);glClearColor(0,0,0,0);glClear(GL_COLOR_BUFFER_BIT);
        valid=true;
    }
    glEnable(GL_BLEND);
    if(pass==Cover){
        glEnable(GL_SCISSOR_TEST);
        glScissor(int(px)-80,int(py)-80,160,160);
        glBlendFunc(GL_ZERO,GL_ONE_MINUS_SRC_ALPHA);
    }else{
        if(pass==Player)sprite=true;
        glBlendFuncSeparate(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA,GL_ONE,GL_ONE_MINUS_SRC_ALPHA);
    }
    return true;
}
void restore(unsigned parent,unsigned src,unsigned dst){
    glDisable(GL_SCISSOR_TEST);
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER,parent);
    glBlendFunc(src,dst);
}
static void show(float dx,float dy){
    std::lock_guard lock(life);
    if(!overlay.ensure()){available=visible=false;return;}
    available=!failed;
    if(!visible&&!valid)return;
    const auto vp=eagler::presentation::SdlGameViewport(host);
    const int left=int(std::round(dx)),top=int(std::round(dy));
    const int ox=int(std::round(px))-side/2,oy=int(std::round(py))-side/2;
    auto tile=place(vp,ox,oy,left,top);
    bool draw=valid&&active&&sprite&&tile.valid()&&overlay.width==vp.drawableWidth&&overlay.height==vp.drawableHeight;
    if(overlay.width!=vp.drawableWidth||overlay.height!=vp.drawableHeight)available=false;
    Job j;
    j.tile=tile;j.image=tex;j.draw=draw;j.flip=flipY;
    j.tile.src.left+=ox;j.tile.src.right+=ox;j.tile.src.top+=oy;j.tile.src.bottom+=oy;
    if(draw){
        j.ready=glFenceSync(GL_SYNC_GPU_COMMANDS_COMPLETE,0);
        if(!j.ready){failed=true;available=false;return;}
        glFlush();
    }
    if(!overlay.send(j)){
        if(j.ready)glDeleteSync(j.ready);
        if(j.done)glDeleteSync(j.done);
        failed=true;available=visible=false;return;
    }
    // Only the GPU waits for the shared sprite image to become reusable.
    glWaitSync(j.done,0,GL_TIMEOUT_IGNORED);glDeleteSync(j.done);
    visible=draw;
}
void paint(SDL_Window* w,bool flip){
    host=w;flipY=flip;
    if(!early||!valid||!sprite)show(0,0);
    cached=active&&valid&&sprite;
}
void position(float x,float y){
    if(!canMove||!visible||!host||!active||!available||early||std::hypot(px-x,py-y)>128)return;
    // Move the last complete sprite before rendering the next world frame.
    valid=sprite=true;
    show(x-px,y-py);
    valid=sprite=false;early=true;
}
} // namespace playerfront
