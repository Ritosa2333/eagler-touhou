#include <eagler/presentation/AndroidFramePacing.hpp>
#include <eagler/presentation/AndroidPresentTrace.hpp>
#include <eagler/presentation/SdlPresentationPacer.hpp>
#include <SDL3/SDL.h>
#include <utility>

#ifdef EAGLER_ANDROID_SWAPPY
#include <swappy/swappyGL.h>
#include <swappy/swappyGL_extra.h>
#include <EGL/egl.h>
#include <jni.h>
#endif

namespace eagler::presentation {
#ifdef EAGLER_ANDROID_SWAPPY
struct AndroidFramePacing::State {
    SDL_Window* window=nullptr;
    AndroidPresentTrace* trace=nullptr;
    SwappyTracer tracer{};
    std::uint64_t wait_begin=0,wait_ns=0,wait_before_swap_ns=0;
    bool initialized=false,traced=false,watching=false;

    static bool SDLCALL Watch(void*,SDL_Event* event) {
        if(event->type==SDL_EVENT_DID_ENTER_FOREGROUND)SwappyGL_resetFramePacing();
        return true;
    }
    ~State() {
        if(watching)SDL_RemoveEventWatch(Watch,this);
        if(window)SDL_ClearProperty(SDL_GetWindowProperties(window),swapPacingProperty);
        if(traced)SwappyGL_uninjectTracer(&tracer);
        if(initialized)SwappyGL_destroy();
    }
};

std::unique_ptr<AndroidFramePacing> AndroidFramePacing::Create(SDL_Window* window,bool limitTo60) {
    if(!limitTo60)return {};
    auto state=std::make_unique<State>();state->window=window;
    // Swappy's public GL API operates on the native EGL implementation.
    if(SDL_EGL_GetCurrentDisplay()!=eglGetCurrentDisplay()) {
        SDL_LogWarn(SDL_LOG_CATEGORY_APPLICATION,"Swappy unavailable for this EGL implementation; using software pacing");
        return {};
    }
    auto* env=static_cast<JNIEnv*>(SDL_GetAndroidJNIEnv());
    const auto activity=static_cast<jobject>(SDL_GetAndroidActivity());
    const bool ready=env&&activity&&SwappyGL_init(env,activity);
    if(env&&activity)env->DeleteLocalRef(activity);
    state->initialized=true;
    if(!ready||!SwappyGL_isEnabled()) {
        SDL_LogWarn(SDL_LOG_CATEGORY_APPLICATION,"Swappy unavailable; using software pacing");
        return {};
    }
    SwappyGL_setAutoSwapInterval(false);
    SwappyGL_setAutoPipelineMode(true);
    SwappyGL_setSwapIntervalNS((SDL_NS_PER_SECOND+59)/60);
    state->tracer.userData=state.get();
    state->tracer.preWait=[](void* data) {
        static_cast<State*>(data)->wait_begin=SDL_GetTicksNS();
    };
    state->tracer.postWait=[](void* data,int64_t,int64_t) {
        auto& state=*static_cast<State*>(data);
        state.wait_ns+=SDL_GetTicksNS()-state.wait_begin;
    };
    state->tracer.preSwapBuffers=[](void* data) {
        auto& state=*static_cast<State*>(data);
        state.wait_before_swap_ns=state.wait_ns;
        if(state.trace)state.trace->before_swap();
    };
    state->tracer.postSwapBuffers=[](void* data,int64_t) {
        auto& state=*static_cast<State*>(data);
        if(state.trace)state.trace->after_swap(true);
    };
    SwappyGL_injectTracer(&state->tracer);state->traced=true;
    state->watching=SDL_AddEventWatch(State::Watch,state.get());
    if(!state->watching||!SDL_SetBooleanProperty(SDL_GetWindowProperties(window),swapPacingProperty,true)) {
        SDL_LogWarn(SDL_LOG_CATEGORY_APPLICATION,"Cannot configure Swappy lifecycle; using software pacing");
        return {};
    }
    SDL_Log("Android Swappy enabled: target_hz=60; auto_interval=0; auto_pipeline=1; swap_interval=0");
    return std::unique_ptr<AndroidFramePacing>(new AndroidFramePacing(std::move(state)));
}

bool AndroidFramePacing::Swap() {
    auto& state=*state_;
    int interval=-1;
    if(!SDL_GL_GetSwapInterval(&interval)||interval!=0)
        return SDL_SetError("Expected swap interval 0 while using Swappy");
    const auto display=eglGetCurrentDisplay();
    const auto surface=eglGetCurrentSurface(EGL_DRAW);
    if(display==EGL_NO_DISPLAY||surface==EGL_NO_SURFACE)
        return SDL_SetError("No current EGL surface for Swappy");
    state.wait_ns=state.wait_before_swap_ns=0;
    const bool success=SwappyGL_swap(display,surface);
    if(state.trace) {
        state.trace->pacing_wait(state.wait_ns,state.wait_before_swap_ns);
        if(!success)state.trace->after_swap(false);
    }
    if(!success)return SDL_SetError("Swappy swap failed: EGL error 0x%x",eglGetError());
    return true;
}
void AndroidFramePacing::SetTrace(AndroidPresentTrace* trace){state_->trace=trace;}
std::uint64_t AndroidFramePacing::WaitNanoseconds() const{return state_->wait_ns;}
#else
struct AndroidFramePacing::State {};
std::unique_ptr<AndroidFramePacing> AndroidFramePacing::Create(SDL_Window*,bool){return {};}
bool AndroidFramePacing::Swap(){return SDL_SetError("Swappy is not configured");}
void AndroidFramePacing::SetTrace(AndroidPresentTrace*){}
std::uint64_t AndroidFramePacing::WaitNanoseconds() const{return 0;}
#endif
AndroidFramePacing::AndroidFramePacing(std::unique_ptr<State> state):state_(std::move(state)){}
AndroidFramePacing::~AndroidFramePacing()=default;
}
