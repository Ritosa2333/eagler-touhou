#pragma once

#include <SDL3/SDL_log.h>
#include <SDL3/SDL_system.h>
#include <jni.h>

namespace eagler::presentation {

// The SDL thread and the game Activity live in the same process. A launcher
// requesting receipts must see a failed bridge as an error, not a legacy exit.
inline bool PublishAndroidPresentation(const char* run, bool first) {
    auto* env = static_cast<JNIEnv*>(SDL_GetAndroidJNIEnv());
    const auto activity = env ? static_cast<jobject>(SDL_GetAndroidActivity()) : nullptr;
    const auto type = activity ? env->GetObjectClass(activity) : nullptr;
    const auto method = type ? env->GetMethodID(type, "launcherPresentationV1", "(Ljava/lang/String;Z)Z") : nullptr;
    const auto token = method ? env->NewStringUTF(run) : nullptr;
    const bool accepted = token && env->CallBooleanMethod(activity, method, token, first);
    const bool exception = env && env->ExceptionCheck();
    if (exception) env->ExceptionClear();
    if (token) env->DeleteLocalRef(token);
    if (type) env->DeleteLocalRef(type);
    if (activity) env->DeleteLocalRef(activity);
    if (accepted && !exception) return true;
    SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Launcher presentation %s failed: %s",
                 first ? "first" : "open", !env ? "no JNI environment" :
                 !activity ? "no game Activity" : !method ? "missing launcherPresentationV1" :
                 exception ? "Java exception" : "receipt rejected");
    return false;
}

} // namespace eagler::presentation
