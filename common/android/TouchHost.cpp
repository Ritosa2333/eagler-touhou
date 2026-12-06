#include "TouchHost.hpp"
#include <eagler/input/NativeTouch.hpp>
#include <SDL3/SDL.h>
#include <jni.h>

namespace {
void (*volume)(float,float)=nullptr;
void call(bool rotate,int music=0,int effects=0,bool fire=false){
    auto* env=static_cast<JNIEnv*>(SDL_GetAndroidJNIEnv());
    if(!env)return;
    auto activity=static_cast<jobject>(SDL_GetAndroidActivity());
    if(!activity)return;
    const auto type=env->GetObjectClass(activity);
    const auto method=env->GetMethodID(type,rotate?"rotateTouch":"touchPreferences",rotate?"()V":"(IIZ)V");
    if(method){
        if(rotate)env->CallVoidMethod(activity,method);
        else env->CallVoidMethod(activity,method,jint(music),jint(effects),jboolean(fire));
    }
    if(env->ExceptionCheck()){env->ExceptionDescribe();env->ExceptionClear();SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Android touch host callback failed");}
    env->DeleteLocalRef(type);env->DeleteLocalRef(activity);
}
}
void initialize_android_touch(void (*audio)(float,float)){
    volume=audio;
    eagler::touch::SetCallbacks([](int music,int effects,bool fire){
        volume(music/100.f,effects/100.f);call(false,music,effects,fire);
    },[](int music,int effects){volume(music/100.f,effects/100.f);},[]{call(true);});
}
