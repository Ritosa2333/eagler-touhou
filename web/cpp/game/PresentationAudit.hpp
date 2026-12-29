#pragma once
#if defined(TH_PRESENTATION_AUDIT)
#include <PresentationProbe.hpp>
#else
#define TH08_AUDIT_SCOPE(owner,ptr,age,part) ((void)0)
#define TH08_AUDIT_SCOPE_FLAGS(owner,ptr,age,part,flags) ((void)0)
#define TH08_AUDIT_CAPTURE(vm,vertices,count,kind) ((void)0)
#define TH08_AUDIT_SPRITE(vm,vertices,count,shake) ((void)0)
#define TH08_AUDIT_EFFECT(effect,vertices,count) ((void)0)
#define TH08_AUDIT_FAN(vm,vertices,count) ((void)0)
#define TH08_AUDIT_WORLD(vm,renderer,world) ((void)0)
#define TH08_AUDIT_FRAME(only,alpha) ((void)0)
#define TH08_AUDIT_END() ((void)0)
#endif
