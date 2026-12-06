// 00467e00 queues once per earned nickname; 00467ed0 is priority 13.
// The original trophy.anm owns every position, fade, ribbon and sparkle.
#pragma once
namespace achievement_ui {
static std::deque<int> queue;
static int phase=0,current=-1;static GameClock clock;
static void reset(){queue.clear();phase=0;current=-1;clock.set();}
static void award(int id){if(queue.size()<128)queue.push_back(id);}
static void tick(){
 if(phase==2){for(int n=0;n<used;n++)if(vms[n].bank==18)vms[n].alive=false;phase=0;current=-1;clock.set();return;}
 if(!phase&&!queue.empty()&&findScript(18,0)){
  current=queue.front();queue.pop_front();phase=1;clock.set();
  int before=used;spawn(18,0,-1,false,2);
  // Scripts 4/5 are invisible GDI write targets; child 6 samples their
  // shared 512x54 image, composed directly from original trophy.txt.
  for(int n=before;n<used;n++)if(vms[n].bank==18&&vms[n].script==6)vms[n].textKey=94000+current;
  soundRequest(0x56);
 }
 if(phase&&clock.current>=180){phase=queue.empty()?2:0;clock.set();}
 clock.step();
}
}
static void achievementAwarded(int id){achievement_ui::award(id);}
