#pragma once
#include "Interpolation.hpp"
#include "PolygonContact.hpp"
#include <array>
#include <limits>
namespace th19 {
// Per-character Aura vtable start/update parameters from the original executable.
struct ChargeRegion {
    struct Point{float x=0,y=0;};
    inline static constexpr int scripts[19]={15,15,16,11,11,10,11,13,8,10,13,14,15,11,10,11,10,12,11};
    inline static constexpr float targets[19]={64,14,128,30,32,32,48,50,50,28,88,96,600,40,32,48,56,120,128};
    inline static constexpr int durations[19]={20,20,60,30,30,30,30,10,10,10,10,10,600,10,10,10,10,30,20};
    inline static constexpr int modes[19]={4,4,2,6,3,6,6,6,6,4,4,4,0,4,4,4,4,4,4};
    int character=-1,age=0,release=0;
    bool held=false,retain_after_release=false;
    float x=0,y=0,radius=0,release_radius=0;
    float skill_x=0,skill_y=0,skill_radius=0;
    float minor=0,angle=0,last_px=0,speed=1;
    int count=1;
    Point origin;
    std::array<Point,3> centers{};
    static bool supported(int ch){return ch>=0&&ch<19;}
    // 0x42b260: Aura+8 starts at zero; emit before increment, every 7 ticks.
    // 0x5200f0 receives radius=current radius, growth=0, lifetime=1, damage=4.
    bool damage_pulse()const{return character==16&&held&&age>0&&(age-1)%7==0;}
    Point rotated(float dx,float dy,float px,float py)const{return {px+dx*std::cos(angle)-dy*std::sin(angle),py+dx*std::sin(angle)+dy*std::cos(angle)};}
    void tick(int ch,bool down,float px,float py,float strength=100,
              float horizontal_motion=std::numeric_limits<float>::quiet_NaN()){
        // Native auras, including Hisami, sample attempted movement at a clamped field edge.
        const float dx=(ch==7||ch==8||ch==9||ch==10||ch==11||ch==14||ch==15||ch==17||ch==18)&&std::isfinite(horizontal_motion)?horizontal_motion:character==ch?px-last_px:0;
        last_px=px;
        if(character!=ch){held=false;age=0;angle=0;}
        character=ch;down=down&&supported(ch);bool begin=down&&!held;
        if(begin){age=0;release=0;x=px;y=py;origin={px,py};last_px=px;speed=1;angle=0;}
        if(!down&&held){release=ch==7&&retain_after_release?60:20;release_radius=radius;}
        held=down;
        if(down){
            ++age;float power=std::clamp(strength,0.f,200.f)/100,start=ch==12?16.f:1.f;
            radius=start+(targets[ch]*power-start)*nativeEase(modes[ch],float(age)/durations[ch]);minor=radius;
            float tilt=(dx<-.1f?-1:dx>.1f?1:0)*(ch==17?14:ch==18?16:ch==15?20:7)*3.141592654f/180;
            if(ch==15){
                // 429b04 initializes the visual heading to seven degrees;
                // 429c50 also runs this birth tick and eases toward twenty.
                if(begin)angle=(dx<-.1f?-1:dx>.1f?1:0)*7.f*3.141592654f/180.f;
                angle+=(tilt-angle)*.1f;
            }else if(begin)angle=tilt;else if(ch!=7)angle+=(tilt-angle)*.1f;
            if(ch!=5&&ch!=7){x=px;y=ch==1?0:ch==6?py-160:py;}
            if(ch==5&&age<=2){x=px;y=py;}
            if(ch==7){if(begin||y<-60){x=px;y=py;speed=1;age=1;radius=1.f+(targets[ch]*power-1.f)*nativeEase(modes[ch],1.f/durations[ch]);minor=radius;angle=(dx<-.1f?-6:dx>.1f?6:0)*3.141592654f/180;}// 0x41c929 -> 4d4dc0/4d4a00: native x87 direction, then centi-grid motion.
                const float nativeAngle=angle-1.57079632679f;
                const float vx=float(std::cos(double(nativeAngle))*double(speed));
                const float vy=float(std::sin(double(nativeAngle))*double(speed));
                x=std::floor((x+vx)*100.f)/100.f;y=std::floor((y+vy)*100.f)/100.f;
                speed+=.1f;}
            if(ch==4){
                // The callback publishes both axes before switching interpolators
                // at native ages 30 and 40. The next visit starts the new curve.
                const int elapsed=age-1;
                if(elapsed>30&&elapsed<=40){
                    const float growth=nativeEase(5,float(elapsed-30)/10);
                    radius=(32+32*growth)*power;
                    minor=(32+160*growth)*power;
                }else if(elapsed>40){
                    const float growth=nativeEase(2,float(elapsed-40)/10);
                    radius=(64+16*growth)*power;
                    minor=(192-176*growth)*power;
                }
            }
            if(ch==11||ch==14){
                minor=1+(32*power-1)*nativeEase(4,float(age)/10);
                // 423704..4237b9 offsets the Aura base before 4d4a00.
                // Its native ellipse is centered 32 units ahead of the player.
                const float sn=float(std::sin(double(angle)));
                const float cs=float(std::cos(double(angle)));
                x=px-sn*(-32.f);y=py-cs*32.f;
            }
            if(ch==18)minor=1+(64*power-1)*nativeEase(4,float(age)/20);
            if(ch==17){auto p=rotated(0,48,px,py);x=p.x;y=p.y;}
            // Tsukasa 0x41e097 -> 0x4d4a00 publishes the zero-speed
            // Aura origin on the native centi-grid before contact queries.
            // 42b2db -> 4d4dc0 -> 4d4a00 also publishes Chiyari on the centi-grid.
            if(ch==8||ch==10||ch==11||ch==12||ch==14||ch==16||ch==17||ch==18){x=std::floor(x*100.f)/100.f;y=std::floor(y*100.f)/100.f;}
            count=ch==9||ch==13||ch==15?3:1;centers[0]={x,y};
            if(ch==9){centers[0]=rotated(0,-96,px,py);centers[1]=rotated(64,-64,px,py);centers[2]=rotated(-64,-64,px,py);}
            // Enoko 0x429c50: the leading circle is 128 units ahead, not on
            // the player; all three centers rotate with her movement tilt.
            if(ch==15){
                const float sn=float(std::sin(double(angle))),cs=float(std::cos(double(angle)));
                auto circle=[&](float dx,float dy){return Point{px+dx*cs-dy*sn,py+dx*sn+dy*cs};};
                centers[0]=circle(0,-128);
                // Only the leading motion object visits 4d4a00.
                centers[0].x=std::floor(centers[0].x*100.f)/100.f;centers[0].y=std::floor(centers[0].y*100.f)/100.f;
                x=centers[0].x;y=centers[0].y;centers[1]=circle(96,-40);centers[2]=circle(-96,-40);
            }
        }else if(ch==7){
            // 0x41ca9e queries the retained rectangle independently of held input.
            // Releasing stops its motion; +0x9c keeps the last published radius.
            if(release>0)--release;
            radius=release_radius;
        }else if(release>0){--release;radius=release_radius*float(release*release)/400;}
        else radius=0;
    }
    void seek(float tx,float ty){if(character!=5||!held||age<=2)return;float dx=tx-x,dy=ty-y,d=std::hypot(dx,dy);if(d>2){dx*=4/d;dy*=4/d;}x+=dx;y+=dy;centers[0]={x,y};}
    bool overlaps_aunn_rectangle(float cx,float cy,float orientation,float width,float height)const{
        if(radius<=0||minor<=0)return false;
        // 0x41a90e passes the two axes and a fixed -pi/2 to 0x4d3c50.
        // The native query rotates the dimension vector once and samples
        // the resulting grid in ellipse space.
        constexpr float pi=3.1415927410125732f;
        const float ellipseRotation=character==11?-angle:pi*.5f;
        const float c=std::cos(ellipseRotation),sn=std::sin(ellipseRotation);
        const float dx=cx-x,dy=cy-y;
        const float u=c*dx-sn*dy,v=sn*dx+c*dy;
        const float rotation=std::remainder(orientation+ellipseRotation,2*pi);
        const float rc=std::cos(rotation),rs=std::sin(rotation);
        const float du=rc*width-rs*height,dv=rs*width+rc*height;
        const float extent=std::max(width,height);
        if(extent>std::max(minor,radius)){
            const int samples=std::max(8,int((minor+radius)*.25f));
            const float step=2*pi/samples;
            float phase=orientation;
            for(int i=0;i<samples;++i,phase+=step){
                const float ex=float(std::cos(double(phase))*minor);
                const float ey=float(std::sin(double(phase))*radius);
                if(std::abs(ex-u)<du*.5f&&std::abs(ey-v)<dv*.5f)return true;
            }
            return false;
        }
        const int samples=std::max(3,int(extent/8));
        float oy=-dv*.5f;
        for(int j=0;j<samples;++j,oy+=dv/(samples-1)){
            float ox=-du*.5f;
            for(int i=0;i<samples;++i,ox+=du/(samples-1)){
                const float ex=u+ox,ey=v+oy;
                if(ex*ex/(minor*minor)+ey*ey/(radius*radius)<=1.f)return true;
            }
        }
        return false;
    }
    bool skill_contains(float px,float py,float object_radius=0)const{
        if(character!=7||skill_radius<=0)return false;
        const float dx=px-skill_x,dy=py-skill_y,r=skill_radius+object_radius;
        return dx*dx+dy*dy<=r*r;
    }
    bool converts_spirit(float px,float py,float object_radius=0)const{
        if(contains(px,py,object_radius)||skill_contains(px,py,object_radius))return true;
        // 0x50909d admits the Orin query while +a0 (C2) is active.
        // 0x41ca9e then checks the retained rectangle even after release.
        if(character!=7||skill_radius<=0||radius<=0)return false;
        auto retained=*this;retained.held=true;
        return retained.contains(px,py,object_radius);
    }
    bool grazes(float px,float py,float object_radius=0)const{
        return contains(px,py,object_radius)||skill_contains(px,py,object_radius)||
            (character==7&&slows(px,py,object_radius));
    }
    bool slows(float px,float py,float object_radius=0)const{
        // 0x41ca94 returns -2 for the skill circle, which bypasses half-speed motion.
        if(skill_contains(px,py,object_radius))return false;
        if(character!=7||held)return contains(px,py,object_radius);
        // Orin's retained rectangle slows ordinary enemies after release;
        // its negative native result does not admit spirit conversion.
        if(radius<=0||!retain_after_release||release<=0)return false;
        auto retained=*this;retained.held=true;
        return retained.contains(px,py,object_radius);
    }
    bool contains(float px,float py,float object_radius=0)const{
        if(!held)return false;
        const float dx=px-x,dy=py-y;
        if(character==1)return std::abs(dx)<radius;
        if(character==0)return dx*dx+dy*dy<radius*radius+object_radius*object_radius;
        if(character==3){
            // Each arm uses rectangle/circle contact, including rounded corners.
            // Expanding both axes independently admits spirits beyond the tips.
            const float ax=std::max(std::abs(dx)-radius*3.5f,0.f);
            const float ay=std::max(std::abs(dy)-radius*.5f,0.f);
            const float bx=std::max(std::abs(dx)-radius*.5f,0.f);
            const float by=std::max(std::abs(dy)-radius*3.5f,0.f);
            return ax*ax+ay*ay<=object_radius*object_radius||bx*bx+by*by<=object_radius*object_radius;
        }
        if(character==4||character==11){
            // 0x4d4020 rotates into ellipse space and samples the smaller
            // shape's perimeter, with fast acceptance for contained shapes.
            constexpr float pi=3.14159265358979323846f;
            const float rotation=character==11?-angle:pi*.5f;
            const float c=std::cos(rotation),s=std::sin(rotation);
            const float u=dx*c-dy*s,v=dx*s+dy*c;
            const float r=object_radius,largest=std::max(minor,radius);
            auto inside=[](float x,float y,float a,float b){
                return x*x/(a*a)+y*y/(b*b)<=1.f;
            };
            if(r<std::min(minor,radius)&&inside(u,v,minor-r,radius-r))return true;
            if(r>largest&&u*u+v*v<=(r-largest)*(r-largest))return true;
            if(r<1||largest<1)return false;
            const bool sampleEllipse=r>largest;
            const int samples=std::max(8,int(sampleEllipse?(minor+radius)*.25f:r*.25f));
            const float step=2*pi/samples;
            float phase=-pi;
            for(int i=0;i<samples;++i,phase+=step){
                const float x=float(std::cos(double(phase))*(sampleEllipse?minor:r));
                const float y=float(std::sin(double(phase))*(sampleEllipse?radius:r));
                if(sampleEllipse){
                    if((u-x)*(u-x)+(v-y)*(v-y)<=r*r)return true;
                }else if(inside(u+x,v+y,minor,radius))return true;
            }
            return false;
        }
        // Orin's native 0x41ca40 explicitly passes angle 0 and dimensions
        // (2r,r) to 0x4d44e0, even though her visual follows movement angle.
        if(character==7||character==8){float a=character==7?0:angle,c=std::cos(a),s=std::sin(a),u=dx*c+dy*s,v=-dx*s+dy*c,w=radius*(character==7?2:4)*.5f,h=radius*.5f;float qx=std::max(std::abs(u)-w,0.f),qy=std::max(std::abs(v)-h,0.f);return qx*qx+qy*qy<=object_radius*object_radius;}
        if(character==14){
            // 0x427d70 tests the same radial contact point against the
            // outer and inner octagons, both rotated by Aura+0xa8+pi/8.
            constexpr float pi=3.1415927410125732f;
            float heading=angle+(pi/2.f)/4.f;
            while(heading>pi)heading-=2.f*pi;
            while(heading < -pi)heading+=2.f*pi;
            const float half=radius/2.f;
            return nativePolygonContactAt(px,py,x,y,128.f+half,heading,8,object_radius)&&
                !nativePolygonContactAt(px,py,x,y,128.f-half,heading,8,object_radius);
        }
        // Retail 0x4217e0 / 0x4d2a10 uses the radial circle contact point.
        if(character==10)return nativePolygonContactAt(px,py,x,y,radius,angle-1.570796327f,6,object_radius);
        if(character==18){
            // 0x42e420 -> 0x4d2070: radial contact point, followed by
            // rejection on any star edge intersecting its ray to the center.
            float qx=x-px,qy=y-py;
            const float squared=qx*qx+qy*qy;
            if(object_radius*object_radius>=squared)return true;
            const float distance=std::sqrt(squared);
            if(distance>=.01f){qx/=distance;qy/=distance;}
            const float contactX=px+qx*object_radius,contactY=py+qy*object_radius;
            constexpr float pi=3.1415927410125732f,tau=2.f*pi;
            float phase=angle-pi*.5f;
            const float step=tau/5.f/2.f;
            for(int i=0;i<10;++i){
                const float r0=i%2?minor:radius,r1=i%2?radius:minor;
                const float ax=float(std::cos(double(phase)))*r0+x;
                const float ay=float(std::sin(double(phase)))*r0+y;
                phase+=step;
                while(phase>pi)phase-=tau;
                while(phase < -pi)phase+=tau;
                const float bx=float(std::cos(double(phase)))*r1+x;
                const float by=float(std::sin(double(phase)))*r1+y;
                if(nativePolygonEdgeCrosses(ax,ay,bx,by,contactX,contactY,x,y))return false;
            }
            return true;
        }
        for(int i=0;i<count;++i){float u=px-centers[i].x,v=py-centers[i].y,r=radius+object_radius;if(u*u+v*v<=r*r)return true;}return false;
    }
};
}
