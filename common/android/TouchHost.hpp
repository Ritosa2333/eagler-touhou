#pragma once
// Called by the game host. The shared touch layer has no JNI dependency.
void initialize_android_touch(void (*audio)(int music,int effects,bool committed));
