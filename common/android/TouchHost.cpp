#include "TouchHost.hpp"
#include <eagler/input/NativeTouch.hpp>
#include <SDL3/SDL.h>
#include <jni.h>

namespace {
void (*volume)(int,int,bool)=nullptr;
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
void initialize_android_touch(void (*audio)(int,int,bool)){
    volume=audio;
    eagler::touch::SetCallbacks([](int music,int effects,bool fire){
        volume(music,effects,true);
        call(false,music,effects,fire);
    },[](int music,int effects){volume(music,effects,false);},[]{call(true);});
}
