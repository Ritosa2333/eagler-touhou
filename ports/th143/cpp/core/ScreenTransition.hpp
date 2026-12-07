// TH143 effect-table slot 0: 0040a1d0 / 0040a310 / 0040a380 / 0040a8f0.
// screenswitch.anm script 0 is invisible. Its native owner updates four
// embedded mask VMs and a fifth texture VM, using the original DAT scripts.
#pragma once
namespace screen_transition {
static constexpr int bank=17,embeddedDomain=4;
static constexpr int maskBegin=-90001,maskComposite=-90002,maskEnd=-90003;
static int owner=-1,loading=-1,pattern=-1;
static std::array<int,4> masks{{-1,-1,-1,-1}};
static bool opening=false;
static bool live(int n){return n>=0&&n<used&&vms[n].alive;}
static void reset(){owner=loading=pattern=-1;masks.fill(-1);opening=false;}
static void discard(){for(int n:masks)if(live(n))vms[n].alive=false;if(live(pattern))vms[pattern].alive=false;if(live(owner))vms[owner].alive=false;reset();}
static void remap(const VMIndexMap&map){auto one=[&](int&n){n=n>=0&&n<int(map.size())?map[n]:-1;};one(owner);one(loading);one(pattern);for(int&n:masks)one(n);}
static int embedded(int script,float x=0,float y=0){return spawn(bank,script,-1,false,embeddedDomain,x,y);}
// 0041ce10 registers in the world list. Resolution 2 halves these pixels.
static void showLoading(){if(live(loading))return;loading=spawn(3,17,-1,false,1,960,784);}
static void beginClose(){
 discard();
 // 0041af40 registers script 0 before installing the owner callbacks.
 owner=spawn(bank,0,-1,false,2);if(owner<0)return;
 for(int i=0;i<4;i++)masks[i]=embedded(i+3,320,240);
 pattern=embedded(11);vms[owner].layer=30;
 // Interrupt 7 repeats these translations and selects full-screen mode.
 showLoading();
}
// 00432fd0 fresh Stage clock 0, after resources and managers are ready.
static void finishLoading(){if(live(loading))signal(loading,1);loading=-1;if(live(owner))signal(owner,1);}
static bool tickOwner(int index,float dt){
 if(index!=owner||!live(owner))return false;
 int interrupt=vms[owner].pendingInterrupt;vms[owner].pendingInterrupt=0;
 if(interrupt==1){
  opening=true;
  // 0040ab20 leaves root translation (+59c) intact; each replacement then
  // receives one synchronous full tick before the ordinary callback tick.
  for(int i=0;i<4;i++){
   float x=live(masks[i])?vms[masks[i]].offsetX:320,y=live(masks[i])?vms[masks[i]].offsetY:240;
   if(live(masks[i]))vms[masks[i]].alive=false;
   masks[i]=embedded(i+7,x,y);
  }
 }
 int alive=0;for(int n:masks){if(live(n))tickVM(n,dt);if(live(n))++alive;}
 // 0040a310 returns 1 when every mask dies; texture VM 11 is not ticked on
 // that final callback and is freed with the owner's embedded allocation.
 if(!alive){if(live(pattern))vms[pattern].alive=false;vms[owner].alive=false;return true;}
 if(live(pattern))tickVM(pattern,dt);return true;
}
// The original Stage constructor retains the Effect and ASCII managers.
// Preserve their clocks, UV phase and intrusive traversal order while the
// port resets its shared VM storage for a fresh scene.
static void clearWorldPreserving(){
 VMIndexMap map(used,-1);int count=0;
 for(int k=0;k<used;k++)if(vms[k].alive){bool keep=k==owner||k==pattern;
  for(int n:masks)keep=keep||k==n;
  keep=keep||vms[k].bank==18||(vms[k].bank==3&&vms[k].script>=14&&vms[k].script<=17);
  if(keep)map[k]=count++;
 }
 remapVMChains(map);remap(map);
 for(int k=0;k<used;k++)if(map[k]>=0){VM copy=vms[k];copy.parent=copy.parent>=0?map[copy.parent]:-1;copy.nativeOwner=copy.nativeOwner>=0?map[copy.nativeOwner]:-1;vms[map[k]]=std::move(copy);}
 used=count;mainRoot=cursorRoot=-1;
}
static void collectDraws(std::vector<DrawVM>&out){
 if(!live(owner))return;
 auto position=std::find_if(out.begin(),out.end(),[](const DrawVM&entry){return entry.id==owner;});
 if(position==out.end())return; // A new root is drawn only after UI traversal.
 // UI layer 30 maps to 41 in 00483830, callback priority 80. Keep the
 // operation consecutive at the owner's position, including other layer-41
 // instances before it and the Now Loading children appended after it.
 std::vector<DrawVM> group{{maskBegin,41,80}};for(int n:masks)if(live(n))group.push_back({n,41,80});
 group.push_back({maskComposite,41,80});if(live(pattern))group.push_back({pattern,41,80});group.push_back({maskEnd,41,80});
 position=out.erase(position);out.insert(position,group.begin(),group.end());
}
static bool drawSpecial(int id){int mode=id==maskBegin?1:id==maskComposite?2:id==maskEnd?0:-1;if(mode<0)return false;
 commands.push_back({-428.f,float(mode),0,0,0,0,0,0,0,0,0,0,0,0,0,41});return true;
}
}
// Forward-declare before tickVM and dispatch after its live check.
static bool screenTransitionTick(int index,float dt){return screen_transition::tickOwner(index,dt);}
