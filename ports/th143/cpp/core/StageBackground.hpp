// STD camera and fog interpolation, with original byte-address jump targets.
struct Vec {float x=0,y=0,z=0;Vec operator+(Vec b)const{return{x+b.x,y+b.y,z+b.z};}Vec operator-(Vec b)const{return{x-b.x,y-b.y,z-b.z};}Vec operator*(float k)const{return{x*k,y*k,z*k};}};
static float dot(Vec a,Vec b){return a.x*b.x+a.y*b.y+a.z*b.z;}static Vec cross(Vec a,Vec b){return{a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}static Vec norm(Vec a){float d=std::sqrt(dot(a,a));return d>0?a*(1/d):Vec{0,0,1};}
static Vec camera,direction,up,cameraOffset,targetOffset;static unsigned bgClear=0xff000000;static int cameraEffect=0;static float cameraEffectAge=0;static float fov=.62831855f,fogNear=500,fogFar=900,fogR=.75f*255,fogG=.75f*255,fogB=.69f*255;static Track cameraTrack,directionTrack,fogTrack,fogRangeTrack;static int stdIp=0,bgFrame=0;static float stdTime=0;
// 0040f320/00410520 retain byte-valued floats; the packed D3DCOLOR uses CVTT, not rounding.
static float fogChannel(float value){return (int(value)&255)/255.f;}
struct BgColor{float r,g,b,a;};
// 0047bac0 computes packed vertex bytes before texture modulation. Subtract
// the truncated delta (rather than truncating the final interpolated channel).
static BgColor backgroundTint(const VM&v,bool secondary,float fogAmount){
 int r=int(secondary?v.r2:v.r)&255,g=int(secondary?v.g2:v.g)&255,b=int(secondary?v.b2:v.b)&255,a=int(secondary?v.alpha2:v.alpha)&255;
 if(v.renderMode==6&&fogAmount>0){r=(r-int((r-int(fogR))*fogAmount))&255;g=(g-int((g-int(fogG))*fogAmount))&255;b=(b-int((b-int(fogB))*fogAmount))&255;float fade=v.colorMode<2?1-fogAmount*fogAmount*fogAmount:1-fogAmount;a=int(a*fade)&255;}
 return {r/255.f,g/255.f,b/255.f,a/255.f};
}
static float fromBits(unsigned u){float f;std::memcpy(&f,&u,4);return f;}
static void backgroundTickCurrent(bool advanceObjects=true){
 // 0040d630: object VMs (0040eef0), STD script, then eight inline overlays.
 // Both sets live outside the global ANM lists and update once at priority 0x11.
 if(advanceObjects){
 for(int n:bgAnims)tickVM(n);
 Vec motion{}; // native camera +104 is reset before STD, after retaining prior global motion for object ticks.
 const int count=stage_data::stdCode.size();for(int budget=0;stdIp<count&&budget<128;budget++){auto&i=stage_data::stdCode[stdIp];if(i.time>stdTime)break;++stdIp;auto F=[&](int k){return fromBits(i.args[k]);};float a[3],b[3];
 switch(i.op){case 1:for(int k=0;k<count;k++)if(stage_data::stdCode[k].offset==int(i.args[0])){stdIp=k;stdTime=int(i.args[1]);break;}break;
 case 2:{Vec next{F(0),F(1),F(2)};motion=next-camera;camera=next;break;}
 case 3:a[0]=camera.x;a[1]=camera.y;a[2]=camera.z;b[0]=F(2);b[1]=F(3);b[2]=F(4);begin(cameraTrack,int(i.args[0]),int(i.args[1]),a,b,3);break;
 case 4:direction={F(0),F(1),F(2)};break;
 case 5:a[0]=direction.x;a[1]=direction.y;a[2]=direction.z;b[0]=F(2);b[1]=F(3);b[2]=F(4);begin(directionTrack,int(i.args[0]),int(i.args[1]),a,b,3);break;
 case 6:up={F(0),F(1),F(2)};break;case 7:fov=F(0);break;
 case 8:fogR=(i.args[0]>>16)&255;fogG=(i.args[0]>>8)&255;fogB=i.args[0]&255;fogNear=F(1);fogFar=F(2);break;
 case 9:a[0]=fogR;a[1]=fogG;a[2]=fogB;b[0]=(i.args[2]>>16)&255;b[1]=(i.args[2]>>8)&255;b[2]=i.args[2]&255;begin(fogTrack,int(i.args[0]),int(i.args[1]),a,b,3);a[0]=fogNear;a[1]=fogFar;b[0]=F(3);b[1]=F(4);begin(fogRangeTrack,int(i.args[0]),int(i.args[1]),a,b,2);break;
 case 12:cameraEffect=i.args[0];cameraEffectAge=0;cameraOffset=targetOffset=Vec{};break;
 case 13:bgClear=i.args[0];break;
 case 14:{int slot=i.args[0];if(slot>=0&&slot<8){kill(bgOverlay[slot]);bgOverlay[slot]=i32(i.args[1])<0?-1:spawn(7,i.args[1],-1,false,3);bgOverlayLayer[slot]=i.args[2];if(bgOverlay[slot]>=0)vms[bgOverlay[slot]].visible=false;}break;}
 case 16:break; // Native dispatch table 0040ffd0[16] goes directly to the next instruction.
 case 19:for(int n:bgAnims)signal(n,int(i.args[0])+7);break;default:fail(2000+i.op);break;}}
 // 0040f320 executes STD instructions before advancing interpolators; 00409880 increments the timer before sampling.
 float cam[3]{camera.x,camera.y,camera.z},dir[3]{direction.x,direction.y,direction.z},fog[3]{fogR,fogG,fogB};advance(cameraTrack,cam,3);advance(directionTrack,dir,3);advance(fogTrack,fog,3);camera={cam[0],cam[1],cam[2]};direction={dir[0],dir[1],dir[2]};fogR=fog[0];fogG=fog[1];fogB=fog[2];float fr[2]{fogNear,fogFar};advance(fogRangeTrack,fr,2);fogNear=fr[0];fogFar=fr[1];
 // 0040f320, camera effect 1 is used by day03.std; its counter wraps at 512.
 if(cameraEffect==1){float a=cameraEffectAge*pi*2/512.f;cameraOffset={-20*std::sin(a),0,-10*std::sin(a*2)};targetOffset=cameraOffset*-.5f;up.x=-.01f*std::sin(a);cameraEffectAge+=nativeTimerDelta();if(int(cameraEffectAge)>=512)cameraEffectAge=0;}
 Vec eye=camera+cameraOffset;Vec look=direction+targetOffset;anmCamera[0]=eye.x;anmCamera[1]=eye.y;anmCamera[2]=eye.z;Vec nd=norm(look);anmDirection[0]=nd.x;anmDirection[1]=nd.y;anmDirection[2]=nd.z;
 anmMotion[0]=motion.x;anmMotion[1]=motion.y;anmMotion[2]=motion.z;
 stdTime+=nativeTimerDelta();
 }
 for(int n:bgOverlay)tickVM(n);++bgFrame;
}
struct BgTriangle {float key;float vertices[30];};static std::vector<BgTriangle> mesh;
static const Sprite* sprite(int bank,int id){for(auto&s:banks[bank].sprites)if(s.id==id)return &s;return nullptr;}
// A compact texture alias leaves the native 31-float triangle ABI unchanged.
// All 77 original archives contain at most 23 entries (the stride is 64).
static int backgroundTextureKey(int bank,int entry){return bank==7?7000+entry:1+bank*64+entry;}
static void buildMesh(int pass=-1){
 // Diagnostic/background APIs may draw before boot_commands. Capture the
 // same frame here as well, so cached STD meshes never use the prior shake.
 native_screen_shake::capture(state.frame);
 mesh.clear();Vec eye=camera+cameraOffset,forward=norm(direction+targetOffset),right=norm(cross(up,forward)),vertical=cross(forward,right);// 0040df80/0040e440 bind camera3's 408x472 viewport before clipping
 // to the 384x448 playfield. Express that projection in playfield NDC;
 // the common 472/448 zoom applies to both axes, including billboards.
 float tangent=std::tan(fov*.5f)*(448.f/472.f),aspect=384.f/448.f;
 struct Point{float x,y,z,w,u,v,r,g,b,a;};
 auto drawQuad=[&](int id,Vec center,float width,float height,bool screen,float rectangleWidth,float rectangleHeight){
  if(id<0)return;auto&vm=vms[id];const int bank=vm.bank;const Sprite*s=sprite(bank,vm.sprite);if(!s||!vm.alive||!vm.scriptVisible||!vm.flag316||(vm.alpha<=0&&(vm.renderMode!=6||vm.colorMode==0||vm.alpha2<=0)))return;
  u32 base=0;for(int e=0;e<s->entry;e++)base+=rd(banks[bank].bytes.data()+base+36);auto*header=banks[bank].bytes.data()+base;u32 thtx=rd(header+28);int tw=r16(header+thtx+8),th=r16(header+thtx+10);if(tw<=0||th<=0)return;
  bool billboard=vm.renderMode>=4&&vm.renderMode<=7;
  const bool pixelBillboard=vm.renderMode==4||vm.renderMode==6;
  // 0047b5f0 measures the projected unit vector, then multiplies by .5
  // before sprite dimensions/scale. 00482a90 leaves those dimensions in
  // original ANM texels; there is no compensating doubling in the loader.
  if(pixelBillboard){width*=.5f;height*=.5f;}
  // 0047c6d0 emits one native quad. Homogeneous GPU clipping keeps quads that
  // cross the near plane; rejecting their average depth drops visible geometry.
  constexpr int grid=1;
  float fogAmount=0;if(vm.renderMode==6){Vec delta=center-eye;float distance=std::sqrt(dot(delta,delta));if(distance>fogNear){fogAmount=(fogNear-distance)/(fogNear-fogFar);if(fogAmount>=1)return;}}
  const auto first=vm.renderMode==6?backgroundTint(vm,vm.colorMode==1,fogAmount):BgColor{vm.r/255.f,vm.g/255.f,vm.b/255.f,vm.alpha/255.f},second=backgroundTint(vm,true,fogAmount);
  float red=first.r,green=first.g,blue=first.b,alpha=first.a;
  // 0047db40 disables Z-write before dispatch. Modes 4..7 never re-enable it;
  // the projected mode-8 path alone restores the VM depth-write flag.
  int flags=vm.blend+16*(!vm.zWrite||screen||billboard)+32*((pass==1||pass==2)||(vm.renderMode!=8&&vm.renderMode!=24))+64*vm.wrapU+256*vm.wrapV;
  auto transform=[&](Vec p){const int order[6][3]={{0,1,2},{0,2,1},{1,0,2},{1,2,0},{2,0,1},{2,1,0}};for(int axis:order[std::clamp(vm.rotationOrder,0,5)]){float angle=axis==0?vm.rx:axis==1?vm.ry:vm.rot,c=std::cos(angle),s=std::sin(angle);if(axis==0)p={p.x,p.y*c-p.z*s,p.y*s+p.z*c};else if(axis==1)p={p.x*c+p.z*s,p.y,-p.x*s+p.z*c};else p={p.x*c-p.y*s,p.x*s+p.y*c,p.z};}return p;};
  if(vm.nativeEffect==5||vm.renderMode==24||vm.renderMode==25){
   int n=vm.nativeEffect==5?16:vm.ivars[0];if(n<2||n>4096)return;std::vector<Point> strip;strip.reserve(n*2);Vec trailPosition{};
   for(int j=0;j<n;j++)for(int edge=0;edge<2;edge++){
    Vec p;float va=alpha,uu=float(edge),vv=float(j)*vm.ivars[1]/(n-1);
    if(vm.nativeEffect==5){float radius=std::min(float(j)*2,8.f);p=trailPosition+Vec{edge?-radius:radius,0,0};vv=j/16.f;static const unsigned char alphas[32]={0,0,128,0,128,128,128,128,128,128,0,128,0,128,128,0,128,128,128,128,128,128,128,128,0,128,176,0,80,80,0,0};va=alphas[2*j+edge]/255.f;if(edge)trailPosition=trailPosition+Vec{vm.trail[j*3],vm.trail[j*3+1],vm.trail[j*3+2]};}
    else{float angle=vm.vars[3]-vm.vars[0]*.5f+vm.vars[0]*j/(n-1),half=vm.vars[1]*.5f,radius=vm.vars[2];if(vm.renderMode==25){radius+=edge?half:-half;half=0;}p={std::cos(angle)*radius,edge?-half:half,std::sin(angle)*radius};}
    p.x*=vm.sx*vm.scale2X;p.y*=vm.sy*vm.scale2Y;Vec q=center+transform(p)-eye;float d=dot(q,forward);strip.push_back({dot(q,right)/(tangent*aspect),dot(q,vertical)/tangent,d*(8030.f/7970.f)-(480000.f/7970.f),d,(s->x+uu*s->w*vm.uvScaleX)/tw+vm.uvOffsetX,(s->y+vv*s->h*vm.uvScaleY)/th+vm.uvOffsetY,vm.nativeEffect==5?1:red,vm.nativeEffect==5?1:green,vm.nativeEffect==5?1:blue,va});
   }
   for(int j=0;j<2*n-2;j++){BgTriangle t;t.key=backgroundTextureKey(bank,s->entry)+8000*(vm.nativeEffect==5?(flags&~32):flags);if(vm.pointFilter)t.key=-t.key;for(int k=0;k<3;k++)std::memcpy(t.vertices+10*k,&strip[j+k],40);mesh.push_back(t);}if(vm.nativeEffect!=5)return;
  }
  if(vm.renderMode==16||vm.renderMode==20||vm.renderMode==21||vm.renderMode==22){
   // 0047db40 calls the native-effect draw callback first, then continues
   // through the mode switch. 0047e240/570 emit XYZRHW screen rectangles,
   // ignoring the STD view/projection and the VM secondary scale.
   const float factor=vm.resolution==1?1.f:.5f;
   const float cx=center.x*factor,cy=center.y*factor,rw=rectangleWidth*factor,rh=rectangleHeight*factor;
   const bool solid=vm.renderMode==16||vm.renderMode==21;
   auto rectangle=[&](float h,float a,float a2){Point p[4];float co=std::cos(vm.rot),si=std::sin(vm.rot);
    for(int k=0;k<4;k++){bool rightSide=k==1||k==2,bottom=k>=2;float x=((rightSide?1.f:0.f)-(vm.anchorX==1?0.f:vm.anchorX==2?1.f:.5f))*rw,y=((bottom?1.f:0.f)-(vm.anchorY==1?0.f:vm.anchorY==2?1.f:.5f))*h;float px=cx+x*co-y*si,py=cy+x*si+y*co;
     p[k]={(px-320.f)/192.f,(240.f-py)/224.f,0,1,0,0,(rightSide&&!solid?vm.r2:vm.r)/255.f,(rightSide&&!solid?vm.g2:vm.g)/255.f,(rightSide&&!solid?vm.b2:vm.b)/255.f,(rightSide?a2:a)/255.f};}
    for(auto tri:std::array<std::array<int,3>,2>{{{{0,1,2}},{{0,2,3}}}}){BgTriangle t;t.key=7999+8000*(vm.blend+16+32+1024);for(int k=0;k<3;k++)std::memcpy(t.vertices+10*k,&p[tri[k]],40);mesh.push_back(t);}
   };
   if(vm.renderMode==21||vm.renderMode==22)rectangle(rh+.5f,float((int(vm.alpha)&255)>>1),float((int(solid?vm.alpha:vm.alpha2)&255)>>1));
   rectangle(rh,vm.alpha,solid?vm.alpha:vm.alpha2);return;
  }
  float cr=std::cos(vm.rx),sr=std::sin(vm.rx),cy=std::cos(vm.ry),sy=std::sin(vm.ry),cz=std::cos(vm.rot),sz=std::sin(vm.rot);
  for(int iy=0;iy<grid;iy++)for(int ix=0;ix<grid;ix++){
   Point p[4];
   for(int k=0;k<4;k++){
    float u=float(ix+((k==1||k==2)?1:0))/grid,v=float(iy+(k>=2?1:0))/grid;
    float x=(u-(vm.anchorX==1?0.f:vm.anchorX==2?1.f:.5f))*width,y=(v-(vm.anchorY==1?0.f:vm.anchorY==2?1.f:.5f))*height,z=0;
    if(!billboard&&!screen){Vec rotated=transform({x,y,z});x=rotated.x;y=rotated.y;z=rotated.z;}else{float nx=x*cz-y*sz;y=x*sz+y*cz;x=nx;}
    // 0047b95e..47ba53 rotate offsets in screen pixels, whose +Y is down.
    Vec world=center+(billboard?right*x+vertical*(pixelBillboard?-y:y):Vec{x,y,z});Vec q=world-eye;float d=dot(q,forward);
    if(screen)p[k]={(world.x-320)/192, (240-world.y)/224,0,1,0,0,red,green,blue,alpha};
    else p[k]={dot(q,right)/(tangent*aspect),dot(q,vertical)/tangent,d*(8030.f/7970.f)-(480000.f/7970.f),d,0,0,red,green,blue,alpha};
    // 004453c0 copies camera3 +fc/+100 into AnmManager +d0/+d4;
    // only quad modes0..7 reach 0047a0b0. Keep this screen translation
    // out of the world-space eye/direction and preserve homogeneous W.
    if(vm.renderMode>=0&&vm.renderMode<=7){const auto&shake=native_screen_shake::cachedOffset;float dx=shake.x,dy=shake.y;
     if(vm.renderMode==0&&(dx!=0||dy!=0)){float px=320.f+192.f*p[k].x/p[k].w,py=240.f-224.f*p[k].y/p[k].w;dx=std::nearbyint(px+dx)-std::nearbyint(px);dy=std::nearbyint(py+dy)-std::nearbyint(py);}
     if(dx!=0)p[k].x+=dx*p[k].w/192.f;if(dy!=0)p[k].y-=dy*p[k].w/224.f;
    }
    if(vm.renderMode==6&&((vm.colorMode==2&&(k==1||k==2))||(vm.colorMode==3&&k>=2))){p[k].r=second.r;p[k].g=second.g;p[k].b=second.b;p[k].a=second.a;}
    p[k].u=(s->x+u*s->w*vm.uvScaleX)/tw+vm.uvOffsetX;p[k].v=(s->y+v*s->h*vm.uvScaleY)/th+vm.uvOffsetY;
   }
   for(auto tri:std::array<std::array<int,3>,2>{{{{0,1,2}},{{0,2,3}}}}){BgTriangle t;t.key=backgroundTextureKey(bank,s->entry)+8000*flags;if(vm.pointFilter)t.key=-t.key;for(int k=0;k<3;k++)std::memcpy(t.vertices+10*k,&p[tri[k]],10*sizeof(float));mesh.push_back(t);}
  }
 };
 // 0040e440 draws global 31 then 32 with the STD camera at priority 6.
 // These are the visited global draw chains, not an allocation scan.
 if(pass==1||pass==2){for(const auto&entry:vmDraw[1])if(entry.layer==30+pass){int id=entry.id;if(id<0)continue;auto&v=vms[id];if(!v.visible)continue;auto*s=sprite(v.bank,v.sprite);if(!s)continue;
  Vec c{v.x+v.offsetX+v.motionX,v.y+v.offsetY+v.motionY,v.z+v.motionZ};bool screen=v.renderMode<4;if(screen){float factor=(v.hires||v.resolution==2)?.5f:1.f;c=c*factor;}
  drawQuad(id,c,s->w*v.sx*v.scale2X,s->h*v.sy*v.scale2Y,screen,s->w*v.sx,s->h*v.sy);
 }return;}
 // 0040ef90 calls 00410390 before the object list for each render layer.
 // 0040df80 handles 0..7 at priority 3; 0040e440 handles 8..11 at 6.
 const int firstLayer=pass==3?8:0,lastLayer=pass==0?8:pass==3?12:32;
 for(int layer=firstLayer;layer<lastLayer;layer++){
  for(int k=0;k<8;k++)if(bgOverlay[k]>=0&&bgOverlayLayer[k]==layer){auto&v=vms[bgOverlay[k]];auto*s=sprite(7,v.sprite);if(!s)continue;bool screen=v.renderMode<4;Vec c{v.x+v.motionX,v.y+v.motionY,v.z+v.motionZ};if(screen){c.x*=.5f;c.y*=.5f;}drawQuad(bgOverlay[k],c,s->w*v.sx*v.scale2X,s->h*v.sy*v.scale2Y,screen,s->w*v.sx,s->h*v.sy);}
  for(auto&inst:stage_data::bgInstances){auto&o=stage_data::bgObjects[inst.id];if(o.layer!=layer)continue;int id=bgAnims[inst.id];if(id<0)continue;auto&v=vms[id];auto*s=sprite(7,v.sprite);if(!s)continue;drawQuad(id,{inst.x+o.x+v.x+v.motionX,inst.y+o.y+v.y+v.motionY,inst.z+o.z+v.z+v.motionZ},(o.w?o.w:s->w*v.sx)*v.scale2X,(o.h?o.h:s->h*v.sy)*v.scale2Y,false,(o.w?o.w:s->w*v.sx),(o.h?o.h:s->h*v.sy));}
 }
}

// Persistent storage keeps command pointers valid after stage_bg_commands is
// used by a diagnostic renderer. The four passes share the main GL depth buffer.
#include "BackgroundTransition.hpp"
