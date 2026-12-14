// Persistent TH143 score-file fields and conditions: 00456620, 00433940,
// 00449990, 00433830, 004624e0. Scene records keep the original item marks.
#pragma once
#include "ItemData.hpp"
static void achievementAwarded(int id);
namespace progress {
// Flat, versioned browser ABI. Notifications are persisted as the native LIFO
// help stack; achievement popups themselves are transient and never replayed.
static std::array<int,160> data{{1}};
enum {Day=1,Tier=2,Secondary=3,Tutorial=4,Story=5,Deaths=6,PlayCentis=7,
      Awards=8,Seen=78,Pending=118,Stack=119,Music=159};
static int revision=0;
static double wallStart=-1;
// Score+ef74 stores nine heard flags. The reserved final ABI cell keeps them
// separate from Music Room's temporary warning/preview state and old saves.
static bool musicHeard(int track){return track>=0&&track<9&&(testUnlocks||track==0||(data[Music]&(1<<track)));}
static void hearMusic(int track){if(testUnlocks||track<0||track>=9||(data[Music]&(1<<track)))return;data[Music]|=1<<track;++revision;}
static bool achievement(int id){return id>=0&&id<70&&data[Awards+id]!=0;}
static void award(int id,bool notify=true){if(id<0||id>=70||achievement(id)||replay::playback())return;data[Awards+id]=1;++revision;if(notify)achievementAwarded(id);}
static int itemTier(){return testUnlocks?2:data[Tier];}
static bool secondaryEnabled(){return testUnlocks||data[Secondary]!=0;}
static int unlockedDays(){return testUnlocks?10:data[Day]+1;}
static bool tutorialDone(){return testUnlocks||data[Tutorial]!=0;}
static bool storyDone(int day){int bit=day==2?0:day==4?1:day==5?2:day==7?3:-1;return testUnlocks||(bit>=0&&(data[Story]&(1<<bit)));}
static void enqueueHint(int id,bool repeat=false){if(id<0||id>=40||(!repeat&&data[Seen+id])||data[Pending]>=40)return;for(int k=0;k<data[Pending];k++)if(data[Stack+k]==id)return;data[Stack+data[Pending]++]=id;++revision;}
static int peekHint(){return testUnlocks||!data[Pending]?-1:data[Stack+data[Pending]-1];}
static int popHint(){int id=peekHint();if(id>=0){--data[Pending];++revision;}return id;}
static void markHint(int id){if(id>=0&&id<40){data[Seen+id]=1;++revision;}}
static bool hintSeen(int id){return id>=0&&id<40&&data[Seen+id]!=0;}
static int distinctClears(int id=-1){int total=0;for(int d=0;d<10;d++)for(int s=0;s<menu_data::days[d];s++){auto&r=sceneRecords[d][s];if(id<0?r.clears>0:(r.mask&(1<<(id==9?9:item_data::idToCell[id]))))++total;}return total;}
struct ItemInfo {int level=1,cleared=0,count=0,parameter=0,countBoost=0,parameterBoost=0;};
struct ItemLevel {int threshold,count,parameter;};
static constexpr int levelHints[9][6]={{-1,20,11,20,11,20},{-1,21,12,21,12,21},{-1,13,13,13,13,-1},{-1,14,14,14,-1,-1},{-1,15,15,-1,-1,-1},{-1,16,16,16,25,-1},{-1,17,17,17,26,-1},{-1,18,18,27,-1,-1},{-1,19,19,-1,-1,-1}};
static constexpr ItemLevel levels[9][6]={
 {{0,5,60},{3,5,84},{6,6,84},{9,6,106},{14,7,106},{20,7,120}},
 {{0,4,100},{3,5,100},{6,5,120},{9,6,120},{14,6,140},{20,7,140}},
 {{0,7,30},{3,7,60},{8,7,90},{14,7,120},{20,7,150},{-1,0,0}},
 {{0,1,480},{5,1,540},{10,1,600},{15,1,660},{-1,0,0},{-1,0,0}},
 {{0,5,60},{7,6,60},{15,7,60},{-1,0,0},{-1,0,0},{-1,0,0}},
 {{0,3,128},{5,3,154},{10,3,179},{14,3,205},{20,4,205},{-1,0,0}},
 {{0,3,60},{5,3,90},{10,3,120},{15,3,180},{20,4,180},{-1,0,0}},
 {{0,2,720},{5,2,900},{10,2,1080},{15,3,1080},{-1,0,0},{-1,0,0}},
 {{0,3,400},{7,4,400},{15,5,400},{-1,0,0},{-1,0,0},{-1,0,0}}
};
static ItemInfo itemInfo(int id,bool boost=false){ItemInfo r;if(id<0||id>=9)return r;r.cleared=distinctClears(id);for(int k=0;k<6;k++){auto&v=levels[id][k];if(v.threshold<0||r.cleared<v.threshold)break;r.level=k+1;r.count=v.count;r.parameter=v.parameter;}
 if(boost){static constexpr int count[9]{2,0,2,0,2,0,1,1,1},parameter[9]{0,20,0,60,0,51,0,0,0};r.countBoost=count[id];r.parameterBoost=parameter[id];r.count+=r.countBoost;r.parameter+=r.parameterBoost;}return r;}
static void scanAchievements(bool notify){int count=distinctClears();static constexpr int thresholds[]{5,10,20,30,40,50,60};for(int k=0;k<7;k++)if(count>=thresholds[k])award(k+1,notify);if(count>=75)award(0,notify);
 for(int d=0;d<10;d++){int n=0;for(int s=0;s<menu_data::days[d];s++)n+=sceneRecords[d][s].clears>0;if(n==menu_data::days[d])award(20+d,notify);}if(sceneRecords[9][0].clears>0||[&](){for(int s=0;s<menu_data::days[9];s++)if(sceneRecords[9][s].clears)return true;return false;}())award(9,notify);
 for(int id=0;id<10;id++){int n=distinctClears(id);for(int k=0;k<4;k++){static constexpr int threshold[]{3,10,20,75};if(n>=threshold[k])award(30+k*10+id,notify);}}
}
static void enterSelector(){if(testUnlocks)return;int day=data[Day];if(day<9){int count=0;for(int s=0;s<menu_data::days[day];s++)count+=sceneRecords[day][s].clears>0;if(count>=4){data[Day]++;enqueueHint(30+day);++revision;}}}
// 0045f326: TitleInf constructor marks congratulations before enqueueing.
static void titleCreated(){if(distinctClears()>=75&&!hintSeen(39)){enqueueHint(39);markHint(39);}}
static void completeStory(int day,bool firstTry=false){if(testUnlocks||replay::playback())return;
 if(day==0){data[Tutorial]=1;if(firstTry)award(10);}
 else if(day==2&&!storyDone(day)){data[Tier]=1;data[Story]|=1;enqueueHint(6);enqueueHint(4);enqueueHint(5);award(11);}
 else if(day==4&&!storyDone(day)){data[Tier]=2;data[Story]|=2;enqueueHint(9);enqueueHint(8);enqueueHint(7);award(12);}
 else if(day==5&&!storyDone(day)){data[Story]|=4;enqueueHint(10);award(13);}
 else if(day==7&&!storyDone(day)){data[Story]|=8;award(8);}
 ++revision;
}
static void enableSecondary(){data[Secondary]=1;++revision;}
static void onClear(int day,int scene,int attempts,int clears,int score,int mask){if(replay::playback())return;std::array<int,9> before;for(int id=0;id<9;id++)before[id]=itemInfo(id).level;setSceneRecord(day,scene,attempts,clears,score,mask);scanAchievements(true);
 for(int id=0;id<9;id++)if(itemInfo(id).level!=before[id])enqueueHint(levelHints[id][itemInfo(id).level-1]);++revision;
}
static void onDeath(){if(replay::playback())return;if(data[Deaths]<99999999)++data[Deaths];for(int k=0;k<3;k++)if(data[Deaths]>=100*(k+1))award(17+k);++revision;}
static void clock(double seconds,bool eligible){if(!std::isfinite(seconds))return;if(wallStart>=0&&eligible&&seconds>=wallStart){double delta=seconds-wallStart;if(delta<10){int centis=int(delta*100);if(centis>0){data[PlayCentis]=int(std::min(double(INT32_MAX),data[PlayCentis]+double(centis)));wallStart+=centis*.01;++revision;}}else wallStart=seconds;}else wallStart=seconds;if(!eligible)wallStart=seconds;
 static constexpr int thresholds[]{360000,1800000,3600000};for(int k=0;k<3;k++)if(data[PlayCentis]>=thresholds[k])award(14+k);
}
static bool restore(const int*source,int count){if(!source||count!=160||source[0]!=1)return false;for(int k=0;k<160;k++)if(source[k]<0)return false;if(source[Day]>9||source[Tier]>2||source[Secondary]>1||source[Tutorial]>1||source[Story]>15||source[Pending]>40||source[Music]>511)return false;for(int k=0;k<70;k++)if(source[Awards+k]>1)return false;for(int k=0;k<40;k++)if(source[Seen+k]>1||source[Stack+k]>39)return false;std::copy(source,source+160,data.begin());wallStart=-1;++revision;return true;}
// Existing browser records predate narrative persistence. Keep visited days
// accessible, infer only milestones evidenced by a clear, and do not notify.
static void migrate(){for(int d=0;d<10;d++)for(int s=0;s<menu_data::days[d];s++)if(sceneRecords[d][s].attempts)data[Day]=std::max(data[Day],d);if(sceneRecords[0][0].clears)data[Tutorial]=1;
 for(int d:{2,4,5,7})if(sceneRecords[d][0].clears){int bit=d==2?0:d==4?1:d==5?2:3;data[Story]|=1<<bit;if(d==2)data[Tier]=std::max(data[Tier],1);if(d==4)data[Tier]=2;if(d==5)data[Secondary]=1;award(d==2?11:d==4?12:d==5?13:8,false);}
 scanAchievements(false);++revision;}
}
