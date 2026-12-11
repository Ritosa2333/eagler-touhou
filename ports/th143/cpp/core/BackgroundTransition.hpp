// Native STD transitions: 004101d0/00410320, 0040d630 and 0040e440.
// Next Scene stays within one day, so both owners share immutable day ANM/STD
// data while retaining independent inline ANM VMs and camera/script clocks.
struct BackgroundState {
 Vec camera,direction,up,cameraOffset,targetOffset;unsigned clear;int effect,ip,frame;float effectAge,time,fov,near,far,r,g,b;
 Track cameraTrack,directionTrack,fogTrack,fogRangeTrack;std::vector<int> anims;std::array<int,8> overlay,overlayLayer;
};
static BackgroundState oldBackground;
static bool backgroundPrepared=false,backgroundTransition=false;
static float backgroundOldRemaining=0,backgroundNewRemaining=0;
struct BackgroundFade {bool active=false;GameClock clock;int alpha=0;};
static BackgroundFade backgroundFadeOut,backgroundFadeIn;
static int backgroundMeshFrame=-1,backgroundDrawFrame=-1;static std::vector<int> backgroundDrawAlphas;
static void swapBackground(BackgroundState&s){
 using std::swap;swap(camera,s.camera);swap(direction,s.direction);swap(up,s.up);swap(cameraOffset,s.cameraOffset);swap(targetOffset,s.targetOffset);swap(bgClear,s.clear);swap(cameraEffect,s.effect);swap(stdIp,s.ip);swap(bgFrame,s.frame);swap(cameraEffectAge,s.effectAge);swap(stdTime,s.time);swap(fov,s.fov);swap(fogNear,s.near);swap(fogFar,s.far);swap(fogR,s.r);swap(fogG,s.g);swap(fogB,s.b);swap(cameraTrack,s.cameraTrack);swap(directionTrack,s.directionTrack);swap(fogTrack,s.fogTrack);swap(fogRangeTrack,s.fogRangeTrack);swap(bgAnims,s.anims);for(int k=0;k<8;k++){swap(bgOverlay[k],s.overlay[k]);swap(bgOverlayLayer[k],s.overlayLayer[k]);}
}
static bool backgroundKeepsVM(int id){
 if(!backgroundPrepared)return false;
 for(int v=id;v>=0&&v<used;v=vms[v].parent){if(std::find(oldBackground.anims.begin(),oldBackground.anims.end(),v)!=oldBackground.anims.end()||std::find(oldBackground.overlay.begin(),oldBackground.overlay.end(),v)!=oldBackground.overlay.end())return true;}
 return false;
}
static void backgroundDiscardTransition(){
 if(backgroundPrepared){for(int id:oldBackground.anims)kill(id);for(int id:oldBackground.overlay)kill(id);}
 oldBackground=BackgroundState{};oldBackground.overlay.fill(-1);backgroundPrepared=backgroundTransition=false;backgroundOldRemaining=backgroundNewRemaining=0;backgroundFadeOut=BackgroundFade{};backgroundFadeIn=BackgroundFade{};backgroundMeshFrame=backgroundDrawFrame=-1;backgroundDrawAlphas.clear();
}
static void backgroundPrepareNextScene(){
 backgroundDiscardTransition();BackgroundState scratch{};swapBackground(scratch);oldBackground=scratch;swapBackground(scratch);backgroundPrepared=true;
}
static void backgroundStartNextScene(){
 if(!backgroundPrepared)return;backgroundTransition=true;backgroundOldRemaining=30;backgroundNewRemaining=60;bgFrame=0;camera={0,0,-600};direction={0,300,600};up={0,1,0};backgroundFadeOut=BackgroundFade{};backgroundFadeOut.active=true;backgroundFadeOut.clock.set();backgroundFadeIn=BackgroundFade{};backgroundMeshFrame=backgroundDrawFrame=-1;backgroundDrawAlphas.clear();
}
static void compactBackgroundTransition(const VMIndexMap&map){if(!backgroundPrepared)return;for(int&id:oldBackground.anims)id=remapIndex(id,map);for(int&id:oldBackground.overlay)id=remapIndex(id,map);}
static void backgroundFadeTick(BackgroundFade&fade,bool entering){
 if(!fade.active)return;int age=fade.clock.current;if(age>=(entering?30:32)){fade.active=false;return;}
 float value=fade.clock.value*255.f/30.f;fade.alpha=std::max(0,entering?int(255.f-value):age>=30?255:int(value));fade.clock.step();
}
static void backgroundTick(){
 if(!backgroundTransition){backgroundTickCurrent();return;}
 if(backgroundOldRemaining>0){swapBackground(oldBackground);backgroundTickCurrent();swapBackground(oldBackground);}
 if(backgroundNewRemaining<60)backgroundTickCurrent(backgroundNewRemaining<30);
 // Fade objects update at priority 0x14, immediately after the STD owner.
 backgroundFadeTick(backgroundFadeOut,false);backgroundFadeTick(backgroundFadeIn,true);
}
struct BackgroundDrawPass {int offset,count,flags,pass;float near,far,r,g,b;};
static std::vector<BgTriangle> drawMesh;static int drawMeshRanges[4][2]{};
static std::vector<BackgroundDrawPass> backgroundDrawPasses;
static void appendBackgroundPasses(bool objects,bool clear,bool black){
 for(int pass=0;pass<4;pass++){
  if((pass==0||pass==3)&&!objects)mesh.clear();else buildMesh(pass);
  const int offset=drawMesh.size(),count=mesh.size();drawMeshRanges[pass][0]=offset;drawMeshRanges[pass][1]=count;
  drawMesh.insert(drawMesh.end(),mesh.begin(),mesh.end());
  if(count||(pass==0&&clear))backgroundDrawPasses.push_back({offset,count,(pass==0&&clear?1:0)|(pass==1?2:0),pass,fogNear,fogFar,fogChannel(fogR),fogChannel(fogG),fogChannel(fogB)});
  if(pass==0&&clear&&black){auto&p=backgroundDrawPasses.back();p.flags|=4;}
 }
}
static void buildDrawMesh(){
 if(backgroundTransition&&backgroundMeshFrame==state.frame)return;
 backgroundMeshFrame=state.frame;drawMesh.clear();backgroundDrawPasses.clear();
 if(!backgroundTransition){appendBackgroundPasses(true,true,false);return;}
 // Same-priority callbacks insert the newer STD before the previous owner.
 // Its early black clear is overwritten by the still-active old background.
 if(backgroundNewRemaining<60)appendBackgroundPasses(backgroundNewRemaining<30,true,backgroundNewRemaining>0&&bgFrame<=33);
 if(backgroundOldRemaining>0){swapBackground(oldBackground);appendBackgroundPasses(true,true,false);swapBackground(oldBackground);}
}
static void backgroundDrawTransition(){
 if(!backgroundTransition)return;
 if(backgroundDrawFrame!=state.frame){
  backgroundDrawFrame=state.frame;backgroundDrawAlphas.clear();
  // 0040df80 creates this callback after priority0x14 has updated that frame.
  if(backgroundNewRemaining>0&&backgroundNewRemaining<30){backgroundFadeIn=BackgroundFade{};backgroundFadeIn.active=true;backgroundFadeIn.alpha=255;backgroundFadeIn.clock.set();backgroundNewRemaining=1;}
  for(const auto*fade:{&backgroundFadeIn,&backgroundFadeOut})if(fade->active)backgroundDrawAlphas.push_back(fade->alpha);
  // 0040e440 advances the countdown during draw. The command-buffer API can
  // be queried repeatedly, so execute this native callback once per game frame.
  const float dt=nativeTimerDelta();if(backgroundOldRemaining>0)backgroundOldRemaining=std::max(0.f,backgroundOldRemaining-dt);if(backgroundNewRemaining>0)backgroundNewRemaining=std::max(0.f,backgroundNewRemaining-dt);
 }
 // 004712f0 fills the screen, clipped by the current STD viewport. Its new
 // priority10 callback precedes the older 4831e0 camera-reset callback.
 for(int alpha:backgroundDrawAlphas){CommandPriorityScope priority(10.f);commands.push_back({-606,5,0,0,0,128,16,384,448,0,alpha/255.f,0,0,0,0,0});}
}
