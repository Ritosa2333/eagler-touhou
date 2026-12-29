#pragma once
#include <algorithm>
#include <cmath>
#include <eagler/presentation/FrameDeadline.hpp>
namespace th12host {
// The same clock drives SDL callbacks on desktop and requestAnimationFrame on Web.
class FrameClock {
    double previous=-1,debt=0,last_present=-1;
public:
    static constexpr double interval=1./60.;
    void reset(){previous=-1;debt=0;last_present=-1;}
    unsigned advance(double now,double period=interval,double (*pace)(double)=nullptr,
                     bool smooth_rollback=false,double early=0){
        period=std::clamp(period,1./9999.,1.);
        if(previous<0||now<previous){previous=now;debt=0;return 0;}
        const double elapsed=std::clamp(now-previous,0.,4*interval);
        debt+=pace?pace(elapsed):elapsed;previous=now;
        auto count=eagler::presentation::DueFrameSlots(debt,period,early,256);
        // Near 60 Hz, keep one update per callback while timing jitter
        // straddles a tick boundary. Retain any borrowed time in debt so
        // sustained peer pacing and genuine stalls still adjust the rate.
        const double margin=period*.3;
        if(smooth_rollback&&!count&&std::abs(elapsed-period)<=margin&&debt>=period-margin)count=1;
        // Only explicit practice acceleration may consume a batch. Retire
        // missed live deadlines without discarding the sub-frame phase.
        if(count&&period>=interval){
            debt=eagler::presentation::SingleFrameRemainingTime(debt,elapsed,period,early,count,false);
            return 1;
        }
        debt-=count*period;return count;
    }
    float alpha(double period=interval)const{return float(std::clamp(debt/period,0.,1.));}
    bool present(double now,bool limited){
        const double elapsed=now-last_present;
        if(limited&&last_present>=0&&elapsed<interval-1e-6)return false;
        last_present=limited&&last_present>=0&&elapsed<2*interval?last_present+interval:now;
        return true;
    }
};
// New visible game time is counted once. Redrawing a stalled network world
// cannot publish a fictitious 60 FPS; interpolated/extrapolated subframes count.
class PresentationCounter {
    double since=-1,progress=-1;unsigned pictures=0;int stage=-1;
    float value_=0;
public:
    float value()const{return value_;}
    float frame(double now,int current_stage,double position,bool playing){
        if(since<0||now<since){since=now;pictures=0;stage=-1;progress=-1;return value_;}
        bool fresh=true;
        if(playing){
            fresh=stage!=current_stage||position>progress+1e-7;
            if(stage!=current_stage){stage=current_stage;progress=position;}
            else progress=std::max(progress,position);
        }else{stage=-1;progress=-1;}
        pictures+=fresh;
        if(now-since>=1000){value_=float(pictures*1000/(now-since));since=now;pictures=0;}
        return value_;
    }
};
}
