// LaserLine / LaserInfinite / LaserCurve from 004395b0..004427b0.
#pragma once
#include "NativeIntersection.hpp"
struct LaserPoint {float x=0,y=0,angle=0,speed=0;};
struct LaserPath {float start=0,end=999999;int kind=0;LaserPoint origin;float acceleration=0,turn=0;std::vector<LaserPoint> cache;};
struct Laser {
 bool alive=true,hitPlayer=false;int kind=0,id=0,age=0,phase=2,phaseAge=0,orb=-1,tip=-1,grace=30,inhibit=0,wait=0,protect=0;
 float length=0,maximum=0,distance=0,travel=0,width=0,targetWidth=0,rotationRate=0,dx=0,dy=0;
 GameClock clock,phaseClock,graceClock,waitClock,protectClock;
 int timing[5]{};Projectile body;ShotConfig source;std::vector<LaserPath> paths;std::vector<LaserPoint> nodes;
};
static std::vector<Laser> lasers;
struct ReflectedLaser {ShotConfig source;int owner;};static std::vector<ReflectedLaser> reflectedLasers;
static void compactLasers(const VMIndexMap&map){for(auto&l:lasers){l.body.vm=remapIndex(l.body.vm,map);l.orb=remapIndex(l.orb,map);l.tip=remapIndex(l.tip,map);}}
static const Sprite* laserSprite(int vm){if(vm<0)return nullptr;auto&v=vms[vm];int id=v.spriteOverride>=0?v.spriteOverride:v.sprite;if(v.bulletType>=0){auto&t=native_data::bulletTypes[v.bulletType];int k=4*v.bulletColor+id;if(t.sprites[0]>=0&&k>=0&&k<64)id=t.sprites[k];}for(auto&s:banks[v.bank].sprites)if(s.id==id)return &s;return nullptr;}
static LaserPoint pathPoint(LaserPath&p,float time){float t=time-p.start;LaserPoint v=p.origin;
 if(p.kind==0){v.x+=std::cos(v.angle)*t*v.speed;v.y+=std::sin(v.angle)*t*v.speed;return v;}
 if(p.kind==1){if(p.turn<-990){float speedSum=p.acceleration*t+2*v.speed;v.x+=std::cos(v.angle)*speedSum*(t+1)*.5f;v.y+=std::sin(v.angle)*speedSum*(t+1)*.5f;v.speed+=p.acceleration*t;}else{float x=float(std::cos(double(v.angle))*v.speed)+float(std::cos(double(p.turn))*p.acceleration),y=float(std::sin(double(v.angle))*v.speed)+float(std::sin(double(p.turn))*p.acceleration);v.x+=x*t;v.y+=y*t;v.speed=std::sqrt(x*x+y*y);v.angle=std::atan2(y,x);}return v;}
 // 0043fe40: discrete polar integration, followed by its fractional frame.
 if(p.cache.empty())p.cache.push_back(v);int whole=std::max(0,int(t));if(whole>100000){fail(20711);return v;}
 while(int(p.cache.size())<=whole){auto n=p.cache.back();n.x+=float(std::cos(double(n.angle))*n.speed);n.y+=float(std::sin(double(n.angle))*n.speed);n.angle=normalizeAngle(n.angle+p.turn);n.speed+=p.acceleration;p.cache.push_back(n);}
 v=p.cache[whole];float remainder=t-std::floor(t);v.x+=float(std::cos(double(v.angle))*v.speed)*remainder;v.y+=float(std::sin(double(v.angle))*v.speed)*remainder;return v;
}
static void appendLaserPath(Laser&l,int kind,float at,float acceleration,float turn,float duration){auto&old=l.paths.back();old.end=at;LaserPoint origin=pathPoint(old,at);LaserPath p;p.kind=kind;p.start=at;p.origin=origin;p.acceleration=acceleration;p.turn=turn;l.paths.push_back(std::move(p));if(duration>=0){auto&last=l.paths.back();last.end=at+duration;LaserPath after;after.start=last.end;after.origin=pathPoint(last,last.end);l.paths.push_back(std::move(after));}}
// 004402c0 constructs each remaining node backwards from its predecessor.
// Preserve even the Cartesian branch's native speed/angle quirks.
static LaserPoint previousLaserPoint(const LaserPath&p,const LaserPoint&next,float time){LaserPoint v=next;
 if(p.kind==0){v.speed=p.origin.speed;v.angle=p.origin.angle;v.x-=std::cos(v.angle)*v.speed;v.y-=std::sin(v.angle)*v.speed;}
 else if(p.kind==1){if(p.turn<-990){float speed=next.speed-p.acceleration;v.x-=std::cos(p.origin.angle)*speed;v.y-=std::sin(p.origin.angle)*speed;v.speed=p.origin.speed-p.acceleration;}
  else{float dx=float(std::cos(double(next.angle))*(-next.speed))+float(std::cos(double(p.turn))*(-p.acceleration)),dy=float(std::sin(double(next.angle))*(-next.speed))+float(std::sin(double(p.turn))*(-p.acceleration));v.x+=dx;v.y+=dy;v.speed=std::sqrt(dx*dx+dy*dy);v.angle=std::atan2(dy,dx);}}
 else{float part=time-std::floor(time);v.x-=float(std::cos(double(next.angle))*next.speed)*part;v.y-=float(std::sin(double(next.angle))*next.speed)*part;v.speed-=p.acceleration;v.angle=normalizeAngle(v.angle-p.turn);float rest=(1.f-time)+std::floor(time);v.x-=float(std::cos(double(v.angle))*v.speed)*rest;v.y-=float(std::sin(double(v.angle))*v.speed)*rest;}return v;
}
static void killLaser(Laser&l){l.alive=false;kill(l.body.vm);kill(l.orb);kill(l.tip);}
// 00439060 checks manager+0x5d4 > 0xff before heap allocation.
static void createLaser(const ShotConfig&c,int kind,int id){if(lasers.size()>=256)return;if(c.type<0||c.type>=43||c.color<0||c.color>=16){fail(702);return;}Laser l;l.graceClock.set(30);l.source=c;l.kind=kind;l.id=id;l.phase=kind==1?3:2;l.maximum=c.laser[1];l.length=kind==2?0:c.laser[0];l.distance=c.laser[2];l.targetWidth=c.laser[3];l.width=kind==1?2:l.targetWidth;l.travel=kind!=2&&l.length>l.maximum?.01f:0;l.rotationRate=c.spread;std::copy(c.laserTime,c.laserTime+5,l.timing);
 auto&b=l.body;b.x=(c.fixedOrigin?c.originX:status.bx)+c.x+std::cos(c.angle)*c.radius;b.y=(c.fixedOrigin?c.originY:status.by)+c.y+std::sin(c.angle)*c.radius;b.angle=normalizeAngle(c.angle);b.speed=c.speed1;b.owner=currentEnemy;b.type=c.type;b.color=c.color;b.transforms=c.transforms;b.transform=c.initialTransform;bulletVelocity(b,b.speed);l.source.originX=b.x;l.source.originY=b.y;l.source.fixedOrigin=true;l.source.x=l.source.y=l.source.radius=0;
 if(kind==2){b.vm=create(9,c.type==1?294:c.type+114,0,0,3);if(b.vm>=0&&c.type!=1)vms[b.vm].spriteOverride=511+c.color;LaserPath p;p.origin={b.x,b.y,b.angle,b.speed};l.paths.push_back(p);l.nodes.assign(std::clamp(c.laserTime[0],2,4096),p.origin);}
 else if(!bulletGraphic(b,c.type,c.color))return;
 signalNow(b.vm,2);if(b.vm>=0){auto&v=vms[b.vm];v.blend=1;v.renderMode=1;v.layer=12;v.visible=kind!=2;v.anchorX=0;v.anchorY=2;}
 l.orb=create(9,c.color+56,320+b.x,16+b.y,3);signalNow(l.orb,2);if(l.orb>=0){vms[l.orb].blend=1;vms[l.orb].layer=12;}
 if(kind==0){l.tip=create(9,c.color+82,0,0,3);if(l.tip>=0)vms[l.tip].layer=12;}
 lasers.push_back(std::move(l));
}
static void cancelLaser(Laser&,bool);
static void laserTransforms(Laser&l){auto&b=l.body;
 for(int pass=0;pass<32;pass++){bool changed=false;
  for(int budget=0;budget<64&&b.transform>=0&&b.transform<18;budget++){auto&t=b.transforms[b.transform];if(!t.kind||(!t.async&&b.transformFlags)||(l.kind==2&&(b.transformFlags&t.kind)))break;++b.transform;
   if(l.kind==1){if(t.kind==0x80)l.inhibit=t.p[0];else if(t.kind==0x400)l.phase=3;else if(t.kind==0x100000&&b.vm>=0)vms[b.vm].blend=t.p[0]?1:0;continue;}
   if(l.kind==2&&(t.kind==4||t.kind==8)){appendLaserPath(l,t.kind==4?1:2,float(t.p[1]),t.f[0],t.f[1],float(t.p[0]));continue;}
   TransformState a;a.kind=t.kind;a.duration=t.p[0];std::copy(t.p,t.p+4,a.p);std::copy(t.f,t.f+4,a.f);
   switch(t.kind){
    case 1:case 8:case 0x1000:b.transformFlags|=t.kind;break; // 004387b0 / 004387d0 / 00438820 deliberately return zero.
    case 4:{float angle=transformAngle(b,t.f[1]);a.x=std::cos(angle)*t.f[0];a.y=std::sin(angle)*t.f[0];b.actions.push_back(a);b.transformFlags|=4;break;}
    case 0x10:a.f[1]=t.f[1]<=-998?b.speed:t.f[1];a.p[3]=0;b.actions.push_back(a);b.transformFlags|=0x10;break;
    case 0x40:if(t.p[0]>0){--t.p[0];a.p[0]=t.p[0];a.p[2]=0;a.f[0]=t.f[0]<0?b.speed:t.f[0];b.actions.push_back(a);b.transformFlags|=0x40;}break;
    case 0x80:l.inhibit=t.p[0];break;
    case 0x100:if(l.kind==2){l.protect=t.p[0];l.protectClock.set(l.protect);b.transformFlags|=0x100;}break;
    case 0x200:kill(b.vm);b.vm=create(9,native_data::bulletTypes[std::clamp(t.p[0],0,42)].script+t.p[1],0,0,3);if(b.vm>=0)vms[b.vm].visible=l.kind!=2;break;
    case 0x400:l.phase=3;break;
    case 0x800:soundRequestAt(t.p[0],b.x);break; // 00439970 / 00440c80 use Laser+54 as XMM2.
    case 0x2000:{ // 00439970 / 00440c80, packed two-entry bullet emitter.
     if(b.transform>=18){fail(20715);break;}auto&next=b.transforms[b.transform++];u32 packed=u32(t.p[0]);ShotConfig c;c.playShotSound=false;c.changeSound=0; // Both native splitters zero the temporary shooter+36c.
     c.type=(packed>>16)&255;c.color=(packed>>8)&255;c.mode=(packed>>24)&127;c.initialTransform=packed&255;c.way=uint16_t(t.p[1]);c.layers=uint16_t(next.p[0]);
     c.speed1=t.f[0];c.speed2=t.f[1];c.angle=next.f[0];c.spread=next.f[1];std::memcpy(&c.radius,&next.p[1],4);
     c.fixedOrigin=true;c.originX=b.x+std::cos(b.angle)*l.length;c.originY=b.y+std::sin(b.angle)*l.length;c.transforms=b.transforms;emitForOwner(c,b.owner);
     if(packed&0x80000000u){cancelLaser(l,false);++b.transform;}break;
    }
    case 0x8000:l.id=t.p[0];break;
    case 0x10000:b.transform=t.p[0];break;
    case 0x100000:if(b.vm>=0)vms[b.vm].blend=t.p[0]?1:0;break;
    case 0x80000000:if(t.p[0]>0){l.wait=t.p[0];l.waitClock.set(l.wait);b.transformFlags|=t.kind;}break;
    // The native laser dispatchers skip the remaining bullet-only flags.
    default:break;
   }
  }
  bool hadFlags=b.transformFlags!=0;
  for(auto&a:b.actions){bool done=false;if(a.kind==4){if(a.age>=a.duration)done=true;else{b.speed+=a.f[0]*gameTimeScale;b.vx+=a.x*gameTimeScale;b.vy+=a.y*gameTimeScale;if(std::abs(b.vx)>1e-4f||std::abs(b.vy)>1e-4f)b.angle=std::atan2(b.vy,b.vx);a.step();}}
   else if(a.kind==0x10&&a.p[2]==0){float speed=b.speed;if(a.age<a.duration)speed-=a.clock.value*b.speed/std::max(1,a.duration);else{b.angle+=a.f[0];b.speed=a.f[1];speed=b.speed;a.reset();done=++a.p[3]>=a.p[1];}bulletVelocity(b,speed);if(!done)a.step();}
   else if(a.kind==0x40&&l.kind==0){
    // 0043a060 creates a new beam at the wall intersection; the old beam continues.
    float ex=b.x+std::cos(b.angle)*l.length,ey=b.y+std::sin(b.angle)*l.length;
    auto reflect=[&](bool horizontal,float wall){done=true;if(a.p[1]&16)return;
     // Failed intersections leave the native stored shooter origin untouched.
     if(horizontal)nativeIntersection(l.source.originX,l.source.originY,-256,wall,256,wall,ex,ey,b.x,b.y);
     else nativeIntersection(l.source.originX,l.source.originY,wall,-192,wall,640,ex,ey,b.x,b.y);
     auto c=l.source;c.fixedOrigin=true;c.x=c.y=c.radius=0;c.angle=normalizeAngle(horizontal?-b.angle:-b.angle-pi);c.speed1=a.f[0];c.transforms=b.transforms;reflectedLasers.push_back({std::move(c),b.owner});};
    if((a.p[1]&1)&&ey<0)reflect(true,0);if((a.p[1]&2)&&ey>448)reflect(true,448);if((a.p[1]&4)&&ex<-192)reflect(false,-192);if((a.p[1]&8)&&ex>192)reflect(false,192);
   }
   if(done){b.transformFlags&=~a.kind;a.kind=0;changed=true;}}
  b.actions.erase(std::remove_if(b.actions.begin(),b.actions.end(),[](auto&a){return !a.kind;}),b.actions.end());
  if(b.transformFlags&0x80000000){if(l.wait<=0){b.transformFlags&=~0x80000000u;changed=true;}else{l.waitClock.step(-nativeTimerDelta());l.wait=l.waitClock.current;}}
  if(b.transformFlags&0x100){l.protectClock.step(-nativeTimerDelta());l.protect=l.protectClock.current;if(l.protect<=0){b.transformFlags&=~0x100u;changed=true;}}
  if(hadFlags&&l.inhibit>0)--l.inhibit;if(!changed)break;
 }
}
// 0044e990 returns outer Graze before checking native player states2/3/4.
static int laserContact(float x,float y,float angle,float length,float width){if(length<=0)return 0;float half=native_player_collision::halfExtent(stage_data::hitRadius,skillSecondaryEnabled(4));int contact=native_player_collision::beam(status.px-x,status.py-y,angle,length,width,half,half);if(!contact)return 0;bool hit=contact==native_player_collision::Hit;
 if(hit){if(playerControlActive()&&!testInvulnerable&&!ui.invulnerable){if(!skillOnHit()){playerDie();}return 1;}return 0;}return 2;
}
static void laserGraze(float x,float y){grazeItem(x,y);}
// 00405c70 finds the near ray/circle intersection (radius32), without
// clamping a negative near point; 0043ac60/0043cf80 use Player on failure.
static void laserGrazePoint(float x,float y,float angle){
 float co=std::cos(angle),si=std::sin(angle),dx=status.px-x,dy=status.py-y,along=dx*co+dy*si,perp=dy*co-dx*si;
 if(std::abs(perp)>32||along< -32||(along<0&&along*along+perp*perp>1024)){laserGraze(status.px,status.py);return;}
 float f=perp/32.f,near=along-std::sqrt(std::max(0.f,1.f-f*f))*32.f;laserGraze(x+co*near,y+si*near);
}
static bool laserHit(float x,float y,float angle,float length,float width,GameClock&grazeClock){int contact=laserContact(x,y,angle,length,width);if(contact==2){if(grazeClock.current%3==0)laserGrazePoint(x,y,angle);grazeClock.step();}return contact==1;}
static void cutHitLaser(int index);
static void updateLaser(int index){auto&l=lasers[index];l.hitPlayer=false;if(!l.alive)return;auto&b=l.body;laserTransforms(l);if(!l.alive)return;
 if(l.kind==0){if(l.length>=l.maximum){l.travel+=b.speed*gameTimeScale;b.x+=b.vx*gameTimeScale;b.y+=b.vy*gameTimeScale;if(l.distance>0&&l.travel+l.length>l.distance){l.length=l.maximum=l.distance-l.travel;if(l.length<=0){killLaser(l);return;}}}else l.length=std::min(l.maximum,l.length+b.speed*gameTimeScale);}
 else if(l.kind==1){if(l.length<l.maximum)l.length=std::min(l.maximum,l.length+b.speed*gameTimeScale);b.angle=normalizeAngle(b.angle+l.rotationRate*gameTimeScale);if(l.timing[4]&1){b.x=enemies[primaryEnemy].x+enemies[primaryEnemy].rx;b.y=enemies[primaryEnemy].y+enemies[primaryEnemy].ry;}b.x+=l.dx*gameTimeScale;b.y+=l.dy*gameTimeScale;
  if(l.phase==3){if(l.phaseAge>=l.timing[0]){l.phase=4;l.phaseAge=0;l.phaseClock.set();}}
  else if(l.phase==4){if(l.phaseAge<l.timing[1])l.width=l.targetWidth*l.phaseClock.value/std::max(1,l.timing[1]);else{l.phase=2;l.phaseAge=0;l.phaseClock.set();l.width=l.targetWidth;}}
  if(l.phase==2&&l.phaseAge>=l.timing[2]){l.phase=5;l.phaseAge=0;l.phaseClock.set();}
  if(l.phase==5){if(l.phaseAge>=l.timing[3]){killLaser(l);return;}l.width=l.targetWidth-l.phaseClock.value*l.targetWidth/std::max(1,l.timing[3]);}l.phaseClock.step();l.phaseAge=l.phaseClock.current;
 }else{for(int k=0;k<int(l.nodes.size());k++){float time=l.clock.value-k;if(time<0){l.nodes[k]=l.paths.front().origin;continue;}for(auto&p:l.paths)if(p.start<=time&&time<p.end){l.nodes[k]=k?previousLaserPoint(p,l.nodes[k-1],time):pathPoint(p,time);break;}}}
 bool inside=false;auto inBounds=[&](float x,float y){return x+l.width>-192&&x-l.width<192&&y+l.width>0&&y-l.width<448;};
 if(l.kind==2){for(auto&p:l.nodes)inside|=inBounds(p.x,p.y);}else inside=inBounds(b.x,b.y)||inBounds(b.x+std::cos(b.angle)*l.length,b.y+std::sin(b.angle)*l.length);
 if(l.kind!=1&&l.grace<=0&&!(b.transformFlags&0x100)&&!inside){killLaser(l);return;}if(l.grace>0||l.kind==2&&(b.transformFlags&0x100)){l.graceClock.step(-nativeTimerDelta());l.grace=l.graceClock.current;}
 if(l.kind==0&&l.length>16&&l.width>3){float w=l.width<32?l.width*.5f:(l.width-16)*.5f;l.hitPlayer=laserHit(b.x+std::cos(b.angle)*l.length*.1f,b.y+std::sin(b.angle)*l.length*.1f,b.angle,l.length*.8f,w,b.clock);}
 if(l.kind==1&&(l.phase==4||l.phase==2)&&l.length>16){float w=l.width<16?l.width*.5f:l.width<48?(l.width-16)*.25f+8:l.width-(l.width+16)/3;l.hitPlayer=laserHit(b.x,b.y,b.angle,l.length*.9f,w,b.clock);}
 // 0043fcde..0043fd02: wide curves use constant 004c9d1c = 0.3f.
 // At width64 the native contact width is25.6, not40; the larger box
 // generated an extra graze and advanced main RNG in Day7 Scene8.
 if(l.kind==2){float distance=0;bool grazed=false;for(int k=0;k+1<int(l.nodes.size());k++){auto&p=l.nodes[k];distance+=p.speed;if(distance<16)continue;float w=l.width<=32?l.width*.5f:(l.width-32)*.3f+16,x=p.x+std::cos(p.angle)*p.speed*.5f,y=p.y+std::sin(p.angle)*p.speed*.5f;int contact=laserContact(x,y,p.angle,p.speed,w);if(contact==1)l.hitPlayer=true;if(contact==2&&!grazed&&b.age%3==0){laserGraze(x,y);grazed=true;}}b.clock.step();b.age=b.clock.current;}
 // Native virtual contact callback splits immediately, before later list nodes.
 if(l.hitPlayer){cutHitLaser(index);if(!l.alive)return;}
 if(b.vm>=0){auto&v=vms[b.vm];v.offsetX=320+b.x;v.offsetY=16+b.y;v.rot=b.angle+pi/2;v.visible=l.kind!=2;const auto*s=laserSprite(b.vm);if(s&&l.kind!=2){v.sx=l.width/std::max(1.f,s->w);v.sy=l.length/std::max(1.f,s->h);}}
 if(l.orb>=0){auto&v=vms[l.orb];v.visible=l.kind==2?l.age<=int(l.nodes.size()):l.travel==0;v.offsetX=320+(l.kind==2?l.nodes.back().x:b.x);v.offsetY=16+(l.kind==2?l.nodes.back().y:b.y);}
 if(l.tip>=0){vms[l.tip].offsetX=320+b.x+std::cos(b.angle)*l.length;vms[l.tip].offsetY=16+b.y+std::sin(b.angle)*l.length;}
 // 0043a820 / 0043ccd0 / 0043f7c0: embedded animations, not global VMs.
 tickVM(b.vm);if(l.kind==2||l.travel==0)tickVM(l.orb);tickVM(l.tip);if(l.kind!=1){l.clock.step();l.age=l.clock.current;}
 }
static void updateLasers(){
 // 00438e93 caches next before the current node's virtual update. A fragment
 // appended before the old tail is visited can therefore run in this tick.
 lasers.reserve(256);for(int k=lasers.empty()?-1:0;k>=0;){int next=k+1<int(lasers.size())?k+1:-1;updateLaser(k);
  if(!reflectedLasers.empty()){saveEnemy();int owner=currentEnemy;auto pending=std::move(reflectedLasers);reflectedLasers.clear();for(auto&r:pending){useEnemy(r.owner);createLaser(r.source,0,0);}useEnemy(owner);}k=next;
 }lasers.erase(std::remove_if(lasers.begin(),lasers.end(),[](auto&l){return !l.alive;}),lasers.end());}

static void cancelLaser(Laser&,bool);
static void laserInstruction(int op,const double*a){if(op==700||op==701||op==702||op==703||op==711){int slot=int(a[0]);if(slot<0||slot>=18){fail(op);return;}auto&c=enemy().shooters[slot];if(op==700)for(int k=0;k<4;k++)c.laser[k]=a[k+1];else if(op==701)for(int k=0;k<5;k++)c.laserTime[k]=int(a[k+1]);else createLaser(c,op==702?0:op==703?1:2,op==703?int(a[1]):0);return;}
 for(auto&l:lasers)if(l.alive&&l.id==int(a[0])){switch(op){case 704:l.body.x=a[1];l.body.y=a[2];break;case 705:l.dx=a[1];l.dy=a[2];break;case 706:l.body.speed=a[1];break;case 707:l.width=a[1];break;case 708:l.body.angle=a[1];break;case 709:l.rotationRate=a[1];break;case 710:cancelLaser(l,false);break;}}}
static void laserOverlayOne(Laser&l){if(!l.alive||l.kind!=2||l.body.vm<0)return;auto&v=vms[l.body.vm];auto*s=laserSprite(l.body.vm);if(!s)return;int n=l.nodes.size();
 auto edge=[&](int k,bool right){auto&p=l.nodes[k];float angle=p.angle;if(k)angle=normalizeAngle(angle+normalizeAngle(l.nodes[k-1].angle-angle)*.5f);angle+=right?-pi/2:pi/2;return std::array<float,4>{320+p.x+std::cos(angle)*l.width*.5f,16+p.y+std::sin(angle)*l.width*.5f,float(k)/float(n-1),s->y+(right?s->h:0)};};
 for(int k=0;k+1<n;k++){auto a=edge(k,false),b=edge(k,true),c=edge(k+1,false),d=edge(k+1,true);for(auto tri:{std::array<std::array<float,4>,3>{a,b,c},std::array<std::array<float,4>,3>{b,d,c}})commands.push_back({float(-10000000-(9000+s->entry)),tri[0][0],tri[0][1],tri[0][2],tri[0][3],tri[1][0],tri[1][1],tri[1][2],tri[1][3],tri[2][0],tri[2][1],tri[2][2],tri[2][3],1,float(v.blend+16*int(v.pointFilter)),12});}
}
#include "LaserCancel.hpp"
