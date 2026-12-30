#pragma once
#include <algorithm>
#include <cstdint>
#include <deque>
#include <optional>

namespace soew {
// ReC98 th02_main.asm loc_BEE0 waits one counted retrace at full speed.
// Nominal PC-9801 24 kHz mode: 21,052,600 / (8 * 106 * 440) Hz.
inline constexpr unsigned pc98_refresh_num=526315,pc98_refresh_den=9328;
inline constexpr std::uint64_t pc98_ms_phase=1000ull*pc98_refresh_den;
constexpr std::uint64_t pc98_elapsed_ms(unsigned retraces){
    return (retraces*pc98_ms_phase+pc98_refresh_num-1)/pc98_refresh_num;
}

// Absolute deadlines avoid rounding drift. A badly late frame rebases the
// schedule so that it cannot be followed by a near-immediate catch-up frame.
struct DisplayCadence {
    std::uint64_t origin_us=0,frame=0,late_us=0;
    unsigned rate=pc98_refresh_num,denominator=pc98_refresh_den;
    void reset(std::uint64_t now_us){reset(now_us,pc98_refresh_num,pc98_refresh_den);}
    void reset(std::uint64_t now_us,unsigned num,unsigned den=1){origin_us=now_us;frame=late_us=0;rate=num;denominator=den;}
    std::uint64_t period_numerator()const{return 1'000'000ull*denominator;}
    std::uint64_t deadline()const{return origin_us+(frame*period_numerator()+rate-1)/rate;}
    bool consume(std::uint64_t now_us){
        const auto due=deadline();
        if(now_us<due)return false;
        late_us=now_us-due;
        if(late_us>=period_numerator()/rate/2){origin_us=now_us;frame=0;}
        ++frame;
        return true;
    }
    // Retire every elapsed slot but offer ordinary play just one retrace.
    // Keep the PC-98 phase for interpolation and the next deadline. Explicit
    // replay and scaled practice retain their bounded catch-up.
    unsigned consume_browser(std::uint64_t now_us,bool allow_catch_up=false){
        if(now_us<deadline())return 0;
        const auto due=(now_us-origin_us)*rate/period_numerator()+1;
        const auto elapsed=due-frame;
        const auto count=std::min<std::uint64_t>(elapsed,allow_catch_up?3:1);
        late_us=(elapsed-count)*period_numerator()/rate;
        frame=due;
        return static_cast<unsigned>(count);
    }
    unsigned browser_subframe(std::uint64_t now_us,unsigned scale)const{
        const auto period=period_numerator();
        return unsigned(((now_us-origin_us)*rate%period)*scale/period);
    }
};

// At native speed each rendered retrace provides at most one logic step,
// even after a stall. Practice can explicitly scale that opportunity.
struct LockedGameClock {
    std::uint64_t retraces=0;
    unsigned advance(unsigned slowdown,unsigned num=1,unsigned den=1,unsigned count=1){
        retraces+=std::uint64_t(num)*count;
        const auto period=std::uint64_t(slowdown)*den;
        const auto steps=retraces/period;
        retraces%=period;
        return num==den?unsigned(std::min<std::uint64_t>(steps,count)):unsigned(steps);
    }
    unsigned subframe(unsigned slowdown,unsigned scale,unsigned num=1,unsigned den=1)const{
        return slowdown==1&&num==den?scale:unsigned(std::min<std::uint64_t>(scale,retraces*scale/(std::uint64_t(slowdown)*den)));
    }
    unsigned display_phase(unsigned slowdown,unsigned scale,unsigned fraction,unsigned num=1,unsigned den=1)const{
        return unsigned(std::min<std::uint64_t>(scale,(retraces*scale+std::uint64_t(fraction)*num)/(std::uint64_t(slowdown)*den)));
    }
};

// Only executed logic steps feed the rolling rate, regardless of paint cadence.
class LogicRate {
    struct Sample {std::uint64_t time,frames;};
    std::deque<Sample> samples_;
    std::uint64_t frames_=0;
    std::optional<std::uint64_t> last_tick_;
    std::optional<unsigned> tenths_;
public:
    void reset(){samples_.clear();last_tick_.reset();tenths_.reset();}
    std::uint64_t frames()const{return frames_;}
    void advanced(std::uint64_t now,unsigned count){
        if(!count)return;
        if(last_tick_&&now-*last_tick_>=750'000)reset();
        frames_+=count;last_tick_=now;
    }
    std::optional<unsigned> sample(std::uint64_t now){
        if(!last_tick_||now-*last_tick_>=750'000){reset();return std::nullopt;}
        if(!samples_.empty()&&now-samples_.back().time<250'000)return tenths_;
        samples_.push_back({now,frames_});
        while(samples_.size()>1&&now-samples_[1].time>=3'000'000)samples_.pop_front();
        const auto elapsed=now-samples_.front().time;
        if(elapsed>=1'000'000)
            tenths_=static_cast<unsigned>(((frames_-samples_.front().frames)*10'000'000+elapsed/2)/elapsed);
        return tenths_;
    }
};

// Pause and focus changes can reset the host clock without advancing terrain.
constexpr unsigned display_subframe(unsigned previous,unsigned sampled,unsigned ticks){
    return ticks||sampled>=previous?sampled:previous;
}
}
