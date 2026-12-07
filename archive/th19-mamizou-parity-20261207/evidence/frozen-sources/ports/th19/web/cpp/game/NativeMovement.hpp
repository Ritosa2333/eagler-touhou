#pragma once
namespace th19 {
// Retail 404a70/40fdf0 round each subtraction before motion FSINCOS.
inline float nativeMovementAngle(float angle){
    constexpr float pi=3.14159265358979323846f,tau=pi*2.f;
    for(int n=0;angle>pi&&n<34;++n)angle-=tau;
    for(int n=0;angle< -pi&&n<34;++n)angle+=tau;
    return angle;
}
inline float nativeMirroredMovementAngle(float angle){
    constexpr float halfPi=3.14159265358979323846f/2.f;
    // ECL404 and441 mirror through two separately wrapped float offsets.
    return nativeMovementAngle(halfPi-nativeMovementAngle(angle-halfPi));
}
inline float nativeMovementAngleDelta(float target,float current){
    constexpr float pi=3.14159265358979323846f,tau=pi*2.f;
    // 403b70 adjusts the current bearing before the final subtraction.
    // Taking remainder(target-current) first has different float rounding.
    if(target-current>pi)return target-(tau+current);
    if(current-target>pi)return target-(current-tau);
    return target-current;
}
}
