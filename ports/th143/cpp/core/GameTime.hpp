// DAT_004e40b0 and CTimer (00408380/004087f0). This is a simulation scale;
// a paused menu keeps its independent real-frame clock.
#pragma once
static float gameTimeScale=1.f;
static float nativeTimerDelta(){return gameTimeScale>.9900000095367432f&&gameTimeScale<1.0099999904632568f?1.f:gameTimeScale;}
struct GameClock {
 float value=0;int current=0,previous=-1;
 void set(float v=0){value=v;current=int(v);previous=current-1;}
 void step(float amount=nativeTimerDelta()){previous=current;value+=amount;current=int(value);}
};
