#include "NativeMovement.hpp"
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <cstdio>
static uint32_t bits(float x){uint32_t b;std::memcpy(&b,&x,4);return b;}
int main(){
 using namespace th19;
 constexpr float pi=3.14159265358979323846f,half=pi/2.f;
 // B5 seed549768857, original Wave03f_GirlA01 ECL441 at local11071.
 const float target1=nativeMirroredMovementAngle(-0.0122883916f*0.1745329201f);
 const float end1=half+nativeMovementAngleDelta(target1,half);
 assert(bits(nativeMovementAngle(end1))==3226004664u);
 const float t=17.f/40.f;
 const float mid=half+(end1-half)*(t*t);
 assert(bits(mid)==bits(1.85490882396698f));
 // The next original441 at11111 starts from the wrapped first endpoint.
 const float from2=nativeMovementAngle(end1);
 const float target2=nativeMirroredMovementAngle(-half+-0.703048944f*0.5235987901f);
 const float end2=from2+nativeMovementAngleDelta(target2,from2);
 assert(bits(nativeMovementAngle(end2))==3214537073u);
 // Signed-pi endpoints are retained by404a70, not folded to one sign.
 assert(bits(nativeMovementAngle(pi))==bits(pi));
 assert(bits(nativeMovementAngle(-pi))==bits(-pi));
 assert(bits(nativeMovementAngle(pi+2.f*pi))==bits(pi-0.0000002384185791015625f));
 std::puts("native enemy movement angle cases PASS");
}
