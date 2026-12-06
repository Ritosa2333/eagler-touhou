// Bullet creation 00413b30, transform dispatcher 00414630,
// and per-frame transform functions 00415960..004170a0.
#pragma once
static void emit(const ShotConfig&cfg);
static void cancelBullet(Projectile&b,bool hit=false,int itemMode=0);
static void emitForOwner(const ShotConfig&cfg,int owner){saveEnemy();int previous=currentEnemy;useEnemy(owner);emit(cfg);saveEnemy();useEnemy(previous);}
static float normalizeAngle(float a){for(int k=0;k<35&&a>pi;k++)a-=tau;for(int k=0;k<35&&a<-pi;k++)a+=tau;return a;}
static float skillAimX();static float skillAimY();
static float bulletAim(const Projectile&b){return float(std::atan2(double(skillAimY()-b.y),double(skillAimX()-b.x)));}
static float transformAngle(const Projectile&b,float a){if(a<=-990)return b.angle;return normalizeAngle(a>=990?bulletAim(b):a);}
// 00418440 uses x87 fsincos, scales, then stores Float32. Rounding sin/cos
// to Float32 before multiplication changes projectile positions by one ULP.
static void bulletVelocity(Projectile&b,float speed){b.vx=float(std::cos(double(b.angle))*double(speed));b.vy=float(std::sin(double(b.angle))*double(speed));}
static bool bulletGraphic(Projectile&b,int type,int color){if(type<0||type>=43||color<0||color>=16){fail(602);return false;}if(b.vm>=0)kill(b.vm);auto&t=native_data::bulletTypes[type];b.vm=create(9,t.script,320+b.x,16+b.y,3);b.type=type;b.color=color;b.w=b.h=t.radius;b.sizeGroup=t.sizeGroup;if(b.vm<0)return false;auto&v=vms[b.vm];v.bulletType=type;v.bulletColor=color;v.layer=12;return true;}
// 00412a70 uses the resolved sprite dimensions (native +38 width, +34 height),
// not the hit radius or a fixed 32/40px margin. Bounds: x +/-192, y -64..448.
static bool bulletOutside(const Projectile&b){
 if(b.vm<0)return false;auto&v=vms[b.vm];int id=v.spriteOverride>=0?v.spriteOverride:v.sprite;
 if(v.bulletType>=0){const auto&t=native_data::bulletTypes[v.bulletType];int k=4*v.bulletColor+id;if(t.sprites[0]>=0&&k>=0&&k<64)id=t.sprites[k];}
 for(const auto&s:banks[v.bank].sprites)if(s.id==id){float hx=s.w*b.bulletScale*.5f,hy=s.h*b.bulletScale*.5f;return b.x+hx<=-192.f||192.f<=b.x-hx||b.y+hy<=-64.f||448.f<=b.y-hy;}return false;
}
static void prepareTransforms(Projectile&b){for(int budget=0;budget<64&&b.alive&&b.transform>=0&&b.transform<18;budget++){
 auto&t=b.transforms[b.transform];u32 kind=t.kind;if(!kind||(!t.async&&(b.transformFlags&~0x100u))||(b.transformFlags&kind))break;
 ++b.transform;TransformState a;a.kind=kind;a.duration=t.p[0];std::copy(t.p,t.p+4,a.p);std::copy(t.f,t.f+4,a.f);bool timed=false;
 switch(kind){
 case 1:a.duration=17;timed=true;break;
 case 2:signal(b.vm,7+t.p[0]);b.appearing=true;b.x-=b.vx*4;b.y-=b.vy*4;break;
 case 4:case 0x200000:{a.f[0]=kind==4?t.f[0]:(t.f[0]-b.speed)/std::max(1,t.p[0]);float angle=transformAngle(b,t.f[1]);a.x=float(std::cos(double(angle))*double(a.f[0]));a.y=float(std::sin(double(angle))*double(a.f[0]));timed=true;break;}
 case 8:timed=true;break;
 case 0x10:{int mode=t.p[2];a.f[1]=t.f[1]<=-999?b.speed:t.f[1];a.x=b.speed;a.y=mode==0?transformAngle(b,t.f[0]):mode==2?normalizeAngle(float(std::atan2(double(skillAimY()-b.storedY),double(skillAimX()-b.storedX)))+t.f[0]):mode==3?normalizeAngle(b.storedAngle+t.f[0]):t.f[0];if(mode==5||mode==6)a.y=(float(random32())*(2.f/4294967296.f)-1)*t.f[0];a.p[3]=0;timed=true;break;}
 case 0x40:a.x=384;a.y=448;if(t.p[1]&32){a.x=t.f[1];a.y=t.f[2];}a.p[2]=0;timed=true;break;
 case 0x80:b.cancelInhibit=t.p[0];break;
 case 0x100:timed=true;break;
 case 0x200:{bool preserve=t.p[1]&0x8000;bulletGraphic(b,t.p[0],t.p[1]&0x7fff);if(!preserve)signal(b.vm,2);break;}
 case 0x400:if(t.p[0]==1)b.suppressCancelBurst=true;cancelBullet(b);break;
 case 0x800:soundRequestAt(t.p[0],b.x);break; // 00414d6f uses Bullet+bc0.
 case 0x2000:{if(b.transform>=18){fail(20013);b.alive=false;break;}auto&next=b.transforms[b.transform++];ShotConfig c;c.playShotSound=false;c.changeSound=0;c.fixedOrigin=true;c.originX=b.x;c.originY=b.y;c.type=next.p[0];c.color=next.p[1];c.mode=t.p[0];c.initialTransform=t.p[1];c.way=t.p[2];c.layers=t.p[3];c.angle=t.f[0]<=-998?b.angle:normalizeAngle(t.f[0]);c.spread=t.f[1];c.speed1=t.f[2]<=-998?b.speed:t.f[2];c.speed2=t.f[3];c.transforms=b.transforms;emitForOwner(c,b.owner);if(next.p[2])cancelBullet(b);break;}
 case 0x10000:b.transform=t.p[0];break;
 case 0x80000:fail(20019);b.alive=false;break;
 case 0x100000:if(b.vm>=0)vms[b.vm].blend=t.p[0]?1:0;break;
 case 0x400000:begin(b.bulletScaleTrack,t.p[0],t.p[1],t.f,t.f+1,1);b.transformFlags|=0x400000;break;
 case 0x800000:b.storedX=b.x;b.storedY=b.y;b.storedAngle=b.angle;b.storedSpeed=b.speed;break;
 case 0x1000000:{int n=allocateEnemy(b.owner,b.x,b.y,10000);if(n>=0){std::copy(t.p,t.p+4,enemies[n].integers);std::copy(t.f,t.f+4,enemies[n].floats);thread(t.sub,n);enemyBirth(n);}break;}
 case 0x2000000:b.sizeGroup=t.p[0];break;
 case 0x4000000:case 0x80000000:if(t.p[0]>0){a.clock.set(float(t.p[0]));a.age=a.clock.current;timed=true;}break;
 default:fail(20000+int(std::log2(double(kind))));b.alive=false;break;
 }
 if(timed){b.transformFlags|=kind;b.actions.push_back(a);}
 }}
static void stepTransforms(Projectile&b){for(int pass=0;pass<32;pass++){if(!(b.transformFlags&0x4000000))prepareTransforms(b);bool finished=false,hadFlags=b.transformFlags!=0;
 for(auto&a:b.actions){if(!a.kind)continue;bool done=false;switch(a.kind){
 case 1:if(a.age>16)done=true;else{bulletVelocity(b,b.speed+5-a.clock.value*5.f/16);a.step();}break;
 case 4:case 0x200000:if(a.age>=a.duration)done=true;else{b.speed+=a.f[0]*gameTimeScale;b.vx+=a.x*gameTimeScale;b.vy+=a.y*gameTimeScale;if(std::abs(b.vx)>1e-4f||std::abs(b.vy)>1e-4f){b.angle=normalizeAngle(float(std::atan2(double(b.vy),double(b.vx))));if(a.kind==4)b.speed=float(std::sqrt(double(b.vx*b.vx+b.vy*b.vy)));}a.step();}break;
 case 8:if(a.age>=a.duration)done=true;else{b.angle=normalizeAngle(b.angle+a.f[1]*gameTimeScale);b.speed+=a.f[0]*gameTimeScale;bulletVelocity(b,b.speed);a.step();}break;
 case 0x10:if(a.age<a.duration){bulletVelocity(b,b.speed-b.speed*a.clock.value/std::max(1,a.duration));a.step();}else{int mode=a.p[2];if(mode==0||mode==5)b.angle=normalizeAngle(b.angle+a.y);else if(mode==1||mode==6)b.angle=normalizeAngle(bulletAim(b)+a.y);else b.angle=normalizeAngle(a.y);b.speed=a.f[1];bulletVelocity(b,b.speed);a.reset();done=++a.p[3]>=a.p[1];if(!done)a.step();}break;
 case 0x40:{bool hit=false;float left=-a.x*.5f,right=a.x*.5f,top=224-a.y*.5f,bottom=224+a.y*.5f;int sides=a.p[1];if((sides&1)&&b.y<top){if(!(sides&16)){b.y=2*top-b.y;b.angle=normalizeAngle(-b.angle);}hit=true;}if((sides&2)&&b.y>=bottom){if(!(sides&16)){b.y=2*bottom-b.y;b.angle=normalizeAngle(-b.angle);}hit=true;}if((sides&8)&&b.x>=right){if(!(sides&16)){b.x=2*right-b.x;b.angle=normalizeAngle(-b.angle-pi);}hit=true;}if((sides&4)&&b.x<left){if(!(sides&16)){b.x=2*left-b.x;b.angle=normalizeAngle(-b.angle-pi);}hit=true;}if(hit){if(a.f[0]>-999)b.speed=a.f[0];b.angle=normalizeAngle(b.angle);bulletVelocity(b,b.speed);done=++a.p[2]>=a.p[0];}break;}
 case 0x100:a.step();done=a.age>=a.duration;break;
 // Native 00412a70 counts down and truncates toward zero, including slow-time fractions.
 case 0x4000000:case 0x80000000:if(a.clock.current<1)done=true;else{a.clock.step(-nativeTimerDelta());a.age=a.clock.current;}break;
 default:break;}
 if(done){b.transformFlags&=~a.kind;a.kind=0;finished=true;}}
 b.actions.erase(std::remove_if(b.actions.begin(),b.actions.end(),[](auto&a){return !a.kind;}),b.actions.end());if(hadFlags&&b.cancelInhibit)--b.cancelInhibit;if(!finished)break;
 }}
// 004125c0 links exactly 2000 pool slots. Cancelled state-4 bullets keep
// their slot until the embedded ANM terminates (00412a70 / 00413410).
static void emit(const ShotConfig&cfg){++status.emissions;float x=(cfg.fixedOrigin?cfg.originX:status.bx)+cfg.x,y=(cfg.fixedOrigin?cfg.originY:status.by)+cfg.y,aim=float(std::atan2(double(skillAimY()-y),double(skillAimX()-x)));
 for(int j=0;j<cfg.layers;j++)for(int i=0;i<cfg.way;i++){if(bullets.size()>=2000)goto emitted;float angle=cfg.angle,speed=cfg.layers<2?cfg.speed1:cfg.speed1+(cfg.speed2-cfg.speed1)*j/(cfg.layers-1);
  if(cfg.mode==0||cfg.mode==1){float d=cfg.way%2?float((i+1)/2)*cfg.spread:float(i/2)*cfg.spread+cfg.spread*.5f;if(i&1)d=-d;angle+=d+(cfg.mode==0?aim:0);}
  else if(cfg.mode>=2&&cfg.mode<=5)angle+=tau*i/cfg.way+j*cfg.spread+((cfg.mode==2||cfg.mode==4)?aim:0)+((cfg.mode>=4)?pi/cfg.way:0);
  else if(cfg.mode==6||cfg.mode==8){angle+=(float(random32())*(2.f/4294967296.f)-1)*cfg.spread;if(cfg.mode==8)speed=cfg.speed1+float(random32())*(1.f/4294967296.f)*cfg.speed2;}
  else if(cfg.mode==7){angle+=tau*i/cfg.way+j*cfg.spread;speed=cfg.speed1+float(random32())*(1.f/4294967296.f)*cfg.speed2;}
  else if(cfg.mode==9||cfg.mode==10){float d=tau*i/cfg.way+(cfg.layers%2?float((j+1)/2):float(j/2)+.5f)*cfg.spread;if(j&1)d=-d;angle+=d+(cfg.mode==9?aim:0);if(cfg.layers>1)speed=cfg.speed1+(cfg.speed2-cfg.speed1)*(cfg.layers%2?((j+1)&~1):(j&~1))/(cfg.layers-1);}
  else if(cfg.mode==11||cfg.mode==12){float d=tau*i/cfg.way+(cfg.mode==12?pi/cfg.way:0);angle+=d;speed*=(1-std::abs(std::cos(d))*cfg.speed2);}
  else{fail(607);return;}
  // 00413b30 applies two bounded normalization passes (34 reductions per pass).
  // Long-running spiral patterns can exceed one pass before spawning.
  auto spawnAngle=[](float value){int n=0;while(value>pi){value-=tau;if(n++>=33)break;}while(value<-pi){value+=tau;if(n++>=33)break;}return value;};
  Projectile pending;auto&b=pending;b.angle=spawnAngle(spawnAngle(angle));
  // 00413b30 uses the normalized stored angle for radius offset, but the
  // original unwrapped angle for initial velocity passed to 00418440.
  // Reducing by Float32 2*pi before fsincos changes the initial velocity.
  b.x=x+float(std::cos(double(b.angle))*double(cfg.radius));b.y=y+float(std::sin(double(b.angle))*double(cfg.radius));b.speed=speed;b.owner=currentEnemy;b.transforms=cfg.transforms;b.transform=cfg.initialTransform;b.vx=float(std::cos(double(angle))*double(speed));b.vy=float(std::sin(double(angle))*double(speed));if(enemy().bulletNoSpawnRadius>0&&(b.x-status.px)*(b.x-status.px)+(b.y-status.py)*(b.y-status.py)<enemy().bulletNoSpawnRadius)continue;if(!bulletGraphic(b,cfg.type,cfg.color))continue;
  // Link the parent before running transforms: recursive children insert
  // ahead of it, and the parent's pool slot is already occupied.
  pending.poolSlot=freeBulletSlots.back();freeBulletSlots.pop_back();bullets.push_back(std::move(pending));auto&born=bullets.back();++status.totalBullets;
  const auto&first=born.transforms[std::clamp(born.transform,0,17)];if(first.kind==2){if(first.p[0]!=1)signal(born.vm,first.p[0]+7);born.appearing=true;born.x-=born.vx*4;born.y-=born.vy*4;++born.transform;}else signal(born.vm,2);prepareTransforms(born);tickVM(born.vm);
 }
 emitted: if(cfg.playShotSound)soundRequestAt(cfg.shotSound,x); // 00415765: also runs after pool exhaustion.
}
static bool bulletInstruction(int op,const double*a){int slot=int(a[0]);if(slot<0||slot>=18)slot=0;auto&c=enemy().shooters[slot];
 switch(op){case 600:c=ShotConfig{};break;case 601:emit(c);break;
 case 602:c.type=int(a[1]);c.color=int(a[2]);break;case 603:c.x=a[1];c.y=a[2];break;case 604:c.angle=a[1];c.spread=a[2];break;case 605:c.speed1=a[1];c.speed2=a[2];break;case 606:c.way=int(a[1]);c.layers=int(a[2]);break;case 607:c.mode=int(a[1]);break;case 608:c.shotSound=int(a[1]);c.changeSound=int(a[2]);break;
 case 609:case 610:case 611:case 612:{int offset=op>=611?1:2,index=op>=611?c.nextTransform:int(a[1]);if(index<0||index>=18){fail(op);break;}auto&t=c.transforms[index];t=BulletTransform{};t.async=int(a[offset]);t.kind=u32(int64_t(a[offset+1]));int nc=(op==610||op==612)?4:2;for(int k=0;k<nc;k++)t.p[k]=int(a[offset+2+k]);for(int k=0;k<nc;k++)t.f[k]=a[offset+2+nc+k];c.nextTransform=index+1;break;}
 case 614:{int source=int(a[1]);if(source>=0&&source<18)c=enemy().shooters[source];break;}
 // 0042bc00: x87 fsincos multiplies the radius before storing Float32.
 case 626:c.x=float(std::cos(double(float(a[1])))*double(float(a[2])));c.y=float(std::sin(double(float(a[1])))*double(float(a[2])));break;case 627:c.radius=a[1];break;
 case 628:c.originX=a[1];c.originY=a[2];c.fixedOrigin=a[1]>=-999;break;
 case 640:if(a[1]>=0&&a[1]<18)c.transforms[int(a[1])].sub=int(a[2]);break;
 case 641:c.nextTransform=std::max(0,c.nextTransform-1);break;
 default:return false;}return true;
}
