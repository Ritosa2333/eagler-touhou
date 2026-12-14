// Native ItemManager: 00436030 / 004350e0 / 00435ec0 / 00436480.
// Types 1..12 only affect the legacy drop count; 13/14 occupy the 4096 pool.
#pragma once
struct CollectibleItem {
 int state=0,type=0,delay=0,vm=-1;float x=0,y=0,vx=0,vy=0,speed=0,angle=0,homing=0;GameClock clock;
};
static std::array<CollectibleItem,4096> collectibleItems;
static std::vector<int> freeItems;
static int itemSpawnBatch=0,itemCollected13=0,itemPickupSoundSerial=0,itemGrazeSoundSerial=0;
struct ItemScore {bool alive=false;int value=0;float x=0,y=0,speed=2;GameClock clock;};
static std::array<ItemScore,25> itemScores;static int itemScoreCursor=0;
static void resetItems(){
 for(auto&i:collectibleItems)i=CollectibleItem{};freeItems.clear();for(int n=0;n<4096;n++)freeItems.push_back(n);
 itemSpawnBatch=itemCollected13=itemPickupSoundSerial=itemGrazeSoundSerial=itemScoreCursor=0;for(auto&s:itemScores)s=ItemScore{};
}
// 00419900 inserts slots at the free-list head, so allocation starts at 4095.
// The caller increments ItemMgr+de21d8 before this call, even when full.
static int spawnItem(int type,float x,float y,float speed,float angle){
 if((type!=13&&type!=14)||freeItems.empty())return -1;
 int n=freeItems.back();freeItems.pop_back();auto&i=collectibleItems[n];i=CollectibleItem{};
 i.state=5;i.type=type;i.x=x;i.y=y;i.speed=speed;i.angle=angle;i.vx=float(std::cos(double(angle))*speed);i.vy=float(std::sin(double(angle))*speed);
 if(type==13)i.delay=1;
 else if(itemSpawnBatch<256)i.delay=enemyDropCount%4;
 else if(itemSpawnBatch<512)i.delay=enemyDropCount%8+4;
 else if(itemSpawnBatch<1024)i.delay=enemyDropCount%16+8;
 else i.delay=enemyDropCount%32+16;
 ++itemSpawnBatch;return n;
}
// 0044f6f0: every successful graze consumes ECL RNG, creates type13 at
// the contact point, and puts effect14 halfway between that point and Player.
// Pool exhaustion does not suppress the counter, RNG or graze effect.
static void grazeItem(float x,float y){
 if(ui.graze<99999999)++ui.graze;
 float angle=(float(random32())*4.656612873077393e-10f-1.f)*pi;
 ++enemyDropCount;spawnItem(13,x,y,1.6f,angle);
 create(10,14,320+(status.px+x)*.5f,16+(status.py+y)*.5f);soundRequestAt(0x2a,x);++itemGrazeSoundSerial;
}
static void releaseItem(int n){auto&i=collectibleItems[n];if(!i.state)return;kill(i.vm);i.vm=-1;i.state=0;freeItems.push_back(n);}
static void compactItems(const VMIndexMap&map){for(auto&i:collectibleItems)i.vm=remapIndex(i.vm,map);}
static void itemScore(float x,float y,int value){auto&s=itemScores[itemScoreCursor];itemScoreCursor=(itemScoreCursor+1)%25;s=ItemScore{};s.alive=true;s.x=x;s.y=y;s.value=value;}
// Floating scores have their own callback at 0x15, before Skill and Player.
// 0045d5a0: raw-DT displacement, unscaled .95 damping, CTimer lifetime >60.
static void updateItemScores(){for(auto&s:itemScores)if(s.alive){s.y-=s.speed*gameTimeScale;s.speed*=.949999988079071f;s.clock.step();if(s.clock.current>60)s.alive=false;}}
static void collectItem(int n){auto&i=collectibleItems[n];if(i.type==13)++itemCollected13;
 int value=std::min(1000,(itemCollected13/10+1)*10);ui.score=nativeScoreAdd(ui.score,value/10);itemScore(i.x,i.y,value);soundRequestAt(0x25,i.x);++itemPickupSoundSerial;releaseItem(n);
}
static void updateItems(int nativePlayerState=-1,float playerScale=1.f,bool forceCollect=false){
 if(nativePlayerState<0)nativePlayerState=status.phase==2?2:1;
 itemSpawnBatch=0;
 const bool autoCollect=((nativePlayerState!=2&&nativePlayerState!=4)&&status.py<128)||forceCollect;
 for(int n=0;n<4096;n++){
  auto&i=collectibleItems[n];if(!i.state)continue;
  // Countdown uses raw callback invocations, including DT=0. A newly
  // initialised embedded ANM gets its birth tick, but cannot move yet.
  if(i.state==5){if(--i.delay<0){i.state=2;i.vm=create(9,i.type==13?103:104,320+i.x,16+i.y,3);}continue;}
  if(i.state==1){
   if(autoCollect){i.state=3;i.homing=5.f;}
   else{i.x+=i.vx*gameTimeScale;i.y+=i.vy*gameTimeScale;i.vy+=.03f*gameTimeScale;if(i.vy>=0)i.vx=0;if(i.vy>2)i.vy=2;if(i.y>472){releaseItem(n);continue;}}
  }
  if(i.state==2){
   i.x+=i.vx*gameTimeScale;i.y+=i.vy*gameTimeScale;i.speed-=.03f*gameTimeScale;
   i.vx=float(std::cos(double(i.angle))*i.speed);i.vy=float(std::sin(double(i.angle))*i.speed);
   if(i.speed<=0){i.state=3;i.homing=5.f;}
   else{if(i.y>472)releaseItem(n);else tickVM(i.vm);continue;}
  }
  if(i.state==4&&autoCollect){i.state=3;i.homing=5.f;}
  if(i.state==3||i.state==4){
   float dx=status.px-i.x,dy=status.py-i.y,angle=(dx==0&&dy==0)?pi/2:float(std::atan2(double(dy),double(dx)));
   i.vx=float(std::cos(double(angle))*i.homing);i.vy=float(std::sin(double(angle))*i.homing);i.x+=i.vx*gameTimeScale;i.y+=i.vy*gameTimeScale;
   if(i.homing<12)i.homing+=.2f;
   if(nativePlayerState==4){i.state=1;i.vx=i.vy=0;}
  }
  // Player+18310 is the 15px rectangle; focus only changes nearby attraction.
  if(nativePlayerState!=2){float dx=std::abs(i.x-status.px),dy=std::abs(i.y-status.py);
   if(dx<=15*playerScale&&dy<=15*playerScale){collectItem(n);continue;}
   float near=(input&64)?50.f:30.f;if(i.state!=3&&i.state!=4&&dx<=near*playerScale&&dy<=near*playerScale){i.state=4;i.homing=5.f/3.f;}
  }
  tickVM(i.vm);i.clock.step();
 }
}
static void collectItemDraws(std::vector<DrawVM>&out,std::vector<bool>&owned){
 // Embedded ANMs receive their position in the owner draw callback, and no
 // top-edge marker is initialised for types13/14 (table second column=-1).
 for(auto&i:collectibleItems)if(i.vm>=0&&i.vm<used){owned[i.vm]=true;if(i.state&&i.delay<=0&&i.y>=-8){vms[i.vm].offsetX=320+i.x;vms[i.vm].offsetY=16+i.y;out.push_back({i.vm,12,32.f});}}
}
// 0045d380 uses TextManager's ascii bank; 0045d6c0 draws sprite263 digits,
// then sprite274/284 for each digit's four-frame disappearance transitions.
static void drawItemScores(){CommandPriorityScope priority(45.f);
 for(auto&s:itemScores)if(s.alive&&s.clock.value>0){char digits[16];std::snprintf(digits,sizeof digits,"%d",s.value);int count=std::strlen(digits),age=s.clock.current;
  float spacing=age<8?8.f/s.clock.value:8.f,x=320+s.x-count*spacing*.5f,y=16+s.y;
  float dx=status.px-s.x,dy=status.py-s.y;int distance=int(dx*dx+dy*dy),alpha=distance>16384?208:distance>4096?48+(distance-4096)*160/12288:48;
  for(int k=0;k<count;k++,x+=spacing){int threshold=(28-count+k)*2;if(age>=threshold+4)continue;
   int sprite=(age<threshold-4?263:age<threshold?274:284)+(digits[k]-'0');
   for(const auto&sp:banks[3].sprites)if(sp.id==sprite){commands.push_back({float(3000+sp.entry),sp.x,sp.y,sp.w,sp.h,x-sp.w*.5f,y-sp.h*.5f,sp.w,sp.h,0,alpha/255.f,1,1,1,0,20});break;}
  }
 }
}
