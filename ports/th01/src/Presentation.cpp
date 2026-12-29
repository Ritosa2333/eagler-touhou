#include "Presentation.hpp"
#include <algorithm>
#include <cmath>
#include <fstream>
#include <numbers>
#include <stdexcept>
#include <string_view>

namespace th01 {
namespace {
using Pixel=std::uint32_t;
constexpr int titleReady=16+100+100, windowTicks=18;
std::vector<std::uint8_t> Read(const std::filesystem::path& file,std::size_t bytes) {
    // Earlier installed packs omit one or both optional animation resources.
    if (!std::filesystem::exists(file)) return {};
    std::ifstream in(file,std::ios::binary);
    std::vector<std::uint8_t> data(bytes);
    if (std::filesystem::file_size(file)!=bytes ||
        !in.read(reinterpret_cast<char*>(data.data()),bytes)) throw std::runtime_error("Invalid TH01 animation data");
    return data;
}

auto Palette(const std::uint8_t* rgb,int tone=100,int limit=15) {
    std::array<Pixel,16> result{};
    for (auto& pixel:result) {
        pixel=0xff000000u;
        for (int j=0; j<3; ++j) pixel|=Pixel(std::min(limit,*rgb++*tone/100)*17)<<(8*j);
    }
    return result;
}
}

Presentation::Presentation(const std::filesystem::path& root)
    : opening_(Read(root/"assets/th01-opening.bin",8+8272+48+size)),
      miss_(Read(root/"assets/th01-miss.bin",48+3*32*32)),image_(size),source_(size) {
    if (opening_.empty()) return;
    if (std::string_view(reinterpret_cast<char*>(opening_.data()),7)!="TH01OP1")
        throw std::runtime_error("Unexpected TH01 opening version");
    unsigned seed=1;
    const auto next=[&](unsigned bound) {
        seed=seed*0x015a4e35u+1;
        return int((seed>>16&32767)%bound);
    };
    for (auto& star:stars_) star={next(width),next(height),next(32)+6};
    for (int i=0;i<4;++i) circles_[i]={(i+1)*128,320-i*80,-8,8};
    seed=1;
    bool used[height]{};
    for (auto& row:rows_) {
        do { row=next(height); } while (used[row]);
        used[row]=true;
    }
}

void Presentation::Logo(int frame) {
    constexpr double unit=std::numbers::pi/128;
    while (logoFrame_<frame) {
        const double angle=(64+logoFrame_++)*unit;
        for (auto& s:stars_) {
            s.x=(s.x+int(std::floor(std::cos(angle)*s.speed))+width)%width;
            s.y=(s.y+int(std::floor(std::sin(angle)*s.speed))+height)%height;
        }
        for (auto& c:circles_) {
            c.x+=c.dx; c.y+=c.dy;
            if (c.x<=32 || c.x>607) c.dx*=-1;
            if (c.y<=32 || c.y>367) c.dy*=-1;
        }
    }
    const auto* logo=opening_.data()+8;
    std::uint8_t rgb[48];
    for (int i=0;i<48;++i) rgb[i]=logo[32+i-i%3+(i+1)%3]>>4;
    const int tone=frame<=180?std::min(100,2*(frame+1)):std::max(0,100-2*(frame-180));
    const auto palette=Palette(rgb,tone);
    std::fill(image_.begin(),image_.end(),palette[0]);
    for (const auto& s:stars_) if (s.x>=96 && s.x<544 && s.y>=100 && s.y<300)
        image_[s.y*width+s.x]=palette[5];
    for (int i=3;i>=0;--i) {
        const auto& c=circles_[i];
        for (int y=std::max(100,c.y-96);y<=std::min(299,c.y+96);++y) {
            const int half=int(std::sqrt(96*96-(y-c.y)*(y-c.y)));
            const int left=std::max(96,c.x-half),right=std::min(544,c.x+half+1);
            if (left<right) std::fill(image_.data()+y*width+left,image_.data()+y*width+right,palette[4-i]);
        }
    }
    if (frame<50 || frame>=170) return;
    const int pattern=frame<55?0:frame<60?2:frame<65?4:frame<110?6:frame<155?8:frame<160?10:frame<165?12:14;
    for (int y=0;y<16;++y) {
        int shift=0;
        if (frame>=90 && frame<130) {
            const int phase=frame-90, distance=std::abs(phase-20);
            const double angle=(y*256/(3+distance)+4*phase)*unit;
            shift=(int(std::round(127*std::sin(angle)))*4*(20-distance))>>7;
        }
        for (int x=0;x<128;++x) {
            const auto byte=logo[80+(pattern+x/64)*512+y*32+(x%64)/2];
            const int color=(byte>>(x%2?0:4))&15;
            if (color) image_[(192+y)*width+256+x+shift]=palette[color];
        }
    }
}

void Presentation::Title(int frame) {
    const auto* data=opening_.data()+8+8272;
    const auto palette=Palette(data,100,std::min(15,frame+1));
    for (int i=0;i<size;++i) image_[i]=palette[data[48+i]&15];
    if (frame>=116 && frame<titleReady) for (int i=0;i<2;++i)
        std::fill_n(image_.data()+width*rows_[2*(frame-116)+i],width,0xffffffffu);
    if (frame>=titleReady && (frame-titleReady)%70<50) {
        // The prompt in the browser is drawn over the indexed title screen.
        constexpr int letters[][7]={{17,17,17,31,17,17,17},{31,4,4,4,4,4,31},{31,4,4,4,4,4,4},
            {},{17,18,20,24,20,18,17},{31,16,16,30,16,16,31},{17,17,10,4,4,4,4}};
        for (int i=0;i<7;++i) for (int y=0;y<14;++y) for (int x=0;x<10;++x)
            if (letters[i][y/2]&(16>>(x/2))) image_[(306+y)*width+251+16*i+x]=0xffffffffu;
    }
}

void Presentation::Window(int tick) {
    const int top=(243+383-8*tick)/2,bottom=top+8*tick;
    for (int y=top;y<bottom;++y) for (int x=196;x<444;++x) {
        const int cap=std::min(y-top,bottom-y-1),inset=std::min(x-196,443-x);
        const bool border=cap<10 || (inset>0 && inset<10 && inset!=8);
        const bool shine=cap<10 ? cap==0 || cap==2 : inset==1 || inset==3;
        image_[y*width+x]=border?(shine?0xff2233ddu:0xff0011bbu):0xff000000u;
    }
}

bool Presentation::AdvanceOpening(bool press) {
    if (opening_.empty()) {
        Window(clock_);
        return ++clock_==windowTicks;
    }
    const int now=clock_++;
    if (now<titleAt_) {
        if (press && !skipping_) {
            skipping_=true;
            titleAt_=now+16;
            Logo(now/2);
            Copy(image_.data());
        }
        if (skipping_) Fade(now+16-titleAt_,false);
        else if (!(now%2)) Logo(now/2);
        return false;
    }
    if (press && now-titleAt_>=titleReady) {
        Title(titleReady-1);
        opening_.clear();
        clock_=1;
        return false;
    }
    if (press) titleAt_=now-titleReady;
    Title(now-titleAt_);
    return false;
}

void Presentation::Copy(const Pixel* source) { std::copy_n(source,size,source_.data()); }

void Presentation::Fade(int tick,bool inward) {
    for (int i=0;i<size;++i) {
        Pixel value=0xff000000u;
        for (int j=0;j<24;j+=8) {
            const int c=int((source_[i]>>j)&255)/17;
            value|=Pixel((inward?std::min(c,tick):std::max(0,c-tick))*17)<<j;
        }
        image_[i]=value;
    }
}

bool Presentation::Miss(int tick,int left) {
    int frame=0;
    while (frame<16 && tick>=1+frame/6) { tick-=1+frame/6; ++frame; }
    if (frame==16) return false;
    const int shift=8*(frame%2), origin=width*shift;
    std::copy(source_.end()-origin,source_.end(),image_.begin());
    std::copy(source_.begin(),source_.end()-origin,image_.begin()+origin);
    if (!miss_.empty()) {
        const auto palette=Palette(miss_.data());
        const auto put=[&](int cel,int x,int y) {
            if (x<0 || x>width-32) return;
            for (int row=0;row<32;++row) for (int col=0;col<32;++col) {
                const auto color=miss_[48+cel*1024+row*32+col];
                if (color<15) image_[((y+row+shift)%height)*width+(x&~7)+col]=palette[color];
            }
        };
        const int d=8*(frame+1);
        put(2,left,368);
        for (int x:{left-d,left,left+d}) {
            if (x>=width-32) continue;
            put(frame%2,x,368-d);
            if (x!=left) put(frame%2,x,368);
        }
    }
    return true;
}
}
