#pragma once
#include "core_contract.hpp"
#include "render_motion.hpp"
#include <array>
#include <cstdint>

namespace soew {
// TH02 MAIN's shared road particle pool and weather callbacks.
// Adapted from Hydrangea-Z/SoEW-native@0a8abb6; ReC98 sub_13671 and sub_140AE.
// Presentation uses the same weather state, never a second random stream.
struct RoadWeather {
    struct Particle {
        enum Flag : std::uint8_t { Free=0, Live=1, Erase=2 };
        Flag flag=Free;
        std::array<std::int16_t,2> left{},top{};
        std::int16_t speed=0;
        bool operator==(const Particle &) const=default;
    };
    std::array<Particle,50> slots{};
    std::uint16_t stage1_counter=0,stage2_counter=0;
    std::uint16_t lightning_frame=0,lightning_next=0;

    void winter_palette(std::array<std::array<std::uint8_t,3>,16> &colors)const{
        if(stage1_counter<2)return;
        const unsigned t=stage1_counter>=1000?512:stage1_counter;
        // MAIN 10197–10247: the original values wrap as bytes.
        colors[8]={176,std::uint8_t(144+t/16),std::uint8_t(144+t/8)};
        colors[13]={std::uint8_t(160-t/16),std::uint8_t(160-t/16),std::uint8_t(255-t/4)};
        if(stage1_counter>=1000)colors[14]={224,192,176};
    }
    void render(std::span<std::uint32_t> pixels,unsigned page,unsigned phase,std::uint32_t color)const{
        for(const auto &p:slots){
            const int x=p.left[page],y=p.top[page];
            if(p.flag!=Particle::Live||x<32||x>=416||y>=384)continue;
            const auto from=RenderPoint::pixels(p.left[page^1],p.top[page^1]);
            const auto to=RenderPoint::pixels(x,y);
            blit_motion_sprite(pixels,motion_lerp(from,to,phase),2,2,[=](int,int){return color;});
        }
    }
    unsigned lightning_tone(bool reduced,bool smooth)const{
        // The eighth frame restores tone to 100 in the same callback.
        if(reduced||!lightning_frame||lightning_frame<lightning_next||
           lightning_frame>=std::uint16_t(lightning_next+7))return 100;
        const unsigned phase=lightning_frame-lightning_next;
        return smooth?100+8*std::min(phase+1,7-phase):100+40*(lightning_frame&1);
    }
    void start_stage1_weather(){stage1_counter=1;}
    void start_lightning(){lightning_frame=1;}
    // rika_end resets the lightning clock, not either particle page (10705–10717).
    void leave_stage1(){lightning_frame=0;}

    void tick(int stage,unsigned back,bool reduced,RandomRing &rng){
        if(stage!=0&&stage!=1)return;
        // sub_13513 (10015–10090), before sub_13671 or sub_140AE (1597–1600).
        // The just-erased slot is already eligible for this frame's spawn.
        for(auto &p:slots){
            if(p.flag==Particle::Erase)p.flag=Particle::Free;
            else if(p.flag==Particle::Live){p.left[back]=p.left[back^1];p.top[back]=p.top[back^1];}
        }
        if(stage==0){
            // sub_13671 (10184–10286): the palette warmup completes at 512.
            // Its last step arms lightning but does not run the storm callback.
            if(stage1_counter<999&&stage1_counter){
                if(++stage1_counter>=512){stage1_counter=1000;start_lightning();}
                return;
            }
            if(stage1_counter<1000)return;
            lightning(rng);
            if(++stage1_counter>1002+(reduced?2:0)){
                spawn(rng);
                stage1_counter=1000;
            }
        }else{
            // sub_140AE (11263–11292): always spawn on even counter values,
            // including reduced-effects mode, and before consuming lightning RNG.
            if((++stage2_counter&1)==0)spawn(rng);
            lightning(rng);
        }
        for(auto &p:slots){
            if(p.flag!=Particle::Live)continue;
            p.left[back]=std::int16_t(p.left[back]-p.speed);
            p.top[back]=std::int16_t(p.top[back]+p.speed);
            // Off-bottom and off-right particles still occupy slots; only X
            // crossing the left edge sets the flag here (10142–10153).
            if(p.left[back]<32)p.flag=Particle::Erase;
        }
    }
private:
    void spawn(RandomRing &rng){
        const auto left=std::int16_t(48+rng.next16()%640);
        for(auto &p:slots){
            if(p.flag!=Particle::Free)continue;
            p.flag=Particle::Live;p.left.fill(left);p.top.fill(16);
            p.speed=std::int16_t(3+rng.masked(3));
            return;
        }
    }
    void lightning(RandomRing &rng){
        // sub_1403E (11213–11256): elapsed and schedule are 16-bit words.
        if(!lightning_frame)return;
        if(lightning_frame==1)lightning_next=100;
        ++lightning_frame;
        if(lightning_frame>=lightning_next&&lightning_frame<std::uint16_t(lightning_next+8)&&
           lightning_frame==std::uint16_t(lightning_next+7))
            lightning_next=std::uint16_t(lightning_next+20+(rng.next16()&1023));
    }
};
}
