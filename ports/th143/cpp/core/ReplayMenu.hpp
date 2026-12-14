// 004650c0/00465690: 25 numbered saves + 50 user Replay entries.
// 004492a0/004494d0: save slots and 13x7 native nickname grid.
#pragma once
#include <ctime>
namespace replay_menu {
struct Entry {bool present=false;std::array<uint8_t,replay::metadataSize> meta{};char row[128]{},saveRow[112]{};};
static std::array<Entry,75> entries;static bool storageReady=false;
static int remembered=0,chosen=0,playDelay=0,saveFrame=0,saveSlot=0,nameSelected=0,nameLength=0;
static int saveSerial=0,saveResult=0;static bool nameMode=false,waiting=false;
static double wallTime=0,selectedTime=0;static char nickname[13]="            ",name[13]="            ";
static std::tm selectedDate{};
// 004492a0 timestamps the current recording when the save slot is chosen;
// 00449890 uses CRT local time for the name-entry metadata row.
static void captureSaveTime(){selectedTime=wallTime;std::time_t timestamp=std::time_t(std::max(selectedTime,0.));if(const auto*local=std::localtime(&timestamp))selectedDate=*local;else selectedDate={};}
static constexpr char characters[]="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-=.,!?@:;[]()_/{}|~^#$%&*   ";
static bool setEntry(int slot,const uint8_t*meta,const char*row,const char*saveRow){if(slot<0||slot>=75)return false;auto&e=entries[slot];e=Entry{};if(meta){e.present=true;std::memcpy(e.meta.data(),meta,replay::metadataSize);std::snprintf(e.row,sizeof(e.row),"%s",row?row:"");std::snprintf(e.saveRow,sizeof(e.saveRow),"%s",saveRow?saveRow:"");}return true;}
static void beginSave(){saveFrame=0;saveSlot=0;nameMode=waiting=false;saveResult=0;}
// Return 1 only when leaving the slot screen; save completion returns to slots.
static int saveTick(uint32_t pressed){++saveFrame;if(waiting)return 0;if(saveFrame<10)return 0;
 if(!nameMode){int old=saveSlot;if(pressed&1)saveSlot=(saveSlot+24)%25;if(pressed&2)saveSlot=(saveSlot+1)%25;if(old!=saveSlot)soundRequest(10);if(pressed&(8|256)){soundRequest(9);return 1;}if(pressed&4){std::memcpy(name,nickname,13);nameLength=12;while(nameLength&&name[nameLength-1]==' ')--nameLength;nameSelected=nameLength?90:0;nameMode=true;saveFrame=0;captureSaveTime();soundRequest(7);}return 0;}
 int old=nameSelected;if(pressed&1)nameSelected=(nameSelected+78)%91;if(pressed&2)nameSelected=(nameSelected+13)%91;if(pressed&16)nameSelected+=(nameSelected%13==0?12:-1);if(pressed&32)nameSelected+=(nameSelected%13==12?-12:1);if(old!=nameSelected)soundRequest(10);
 if(pressed&4){if(nameSelected<=88){name[nameLength<12?nameLength:nameLength-1]=nameSelected==88?' ':characters[nameSelected];if(nameLength<12)++nameLength;if(nameLength==12)nameSelected=90;soundRequest(7);}else if(nameSelected==89){if(nameLength){name[--nameLength]=' ';soundRequest(9);}}else{soundRequest(17);waiting=true;saveResult=0;++saveSerial;}return 0;}
 if(pressed&(8|256)){soundRequest(9);if(nameLength)name[--nameLength]=' ';else{nameMode=false;saveFrame=0;}}return 0;
}
static void saved(bool ok){waiting=false;saveResult=ok?1:-1;if(ok){std::memcpy(nickname,name,13);nameMode=false;saveFrame=0;}}
}
