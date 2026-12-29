#!/usr/bin/env python3
"""Run production player and item rules with controlled rendering, sound and item motion."""
from pathlib import Path
import argparse
import os
import re
import subprocess
import sys
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("game", choices=("th06", "th07"))
parser.add_argument("--print-source", action="store_true", help="Emit the fixture for the shared native compiler")
args = parser.parse_args()
game = args.game
ROOT = Path(__file__).resolve().parents[2] / 'ports' / game
SIX = game == "th06"
PLAYER = (ROOT / 'src/Player.cpp').read_text(encoding='utf-8')
ITEMS = (ROOT / 'src/ItemManager.cpp').read_text(encoding='utf-8')

def function(text, signature):
    start = text.index(signature)
    brace = text.index('{', start)
    while ';' in text[start:brace]:
        start = text.index(signature, start + 1)
        brace = text.index('{', start)
    depth, end = 1, brace + 1
    while depth:
        depth += (text[end] == '{') - (text[end] == '}')
        end += 1
    return text[start:end] + '\n'

stub = r'''
#include <eagler/gameplay/CooperativeRules.hpp>
#include <eagler/netplay/RollbackJournal.hpp>
#include "cooperative-life-cases.hpp"
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <vector>
#ifdef NDEBUG
#error Cooperative rule checks require assertions
#endif
using i32=int; using u8=uint8_t; using i8=int8_t; using u32=uint32_t; using f32=float;
#define TH_ENABLE_MULTIPLAYER_GAMEPLAY
#define TH06_MULTI_MAX_PLAYERS 3
#define TH07_MULTI_MAX_PLAYERS 3
#define ARRAY_SIZE_SIGNED(x) int(sizeof(x)/sizeof((x)[0]))
#define MAX_ITEMS 1100
constexpr int PLAYER_STATE_ALIVE=0, PLAYER_STATE_INVULNERABLE=1, PLAYER_STATE_DEAD=2,
 PLAYER_STATE_SPAWNING=3, PLAYER_STATE_REVIVABLE=4, PLAYER_STATE_SPIRIT=4,
 PLAYER_STATE_ELIMINATED=5, PLAYER_STATE_BORDER=6;
constexpr int ORB_UNFOCUSED=0, OPTION_UNFOCUSED=0, ORB_HIDDEN=1, OPTION_HIDDEN=1,
 BORDER_NONE=0, BORDER_ACTIVE=1, BORDER_READY=2, CHAR_SAKUYA=2, TH_BUTTON_SHOOT=1, TH_BUTTON_BOMB=2, TH_BUTTON_FOCUS=4,
 ITEM_POWER_BIG=2, ITEM_POWER_SMALL=1, ITEM_LIFE=3, ITEM_FULL_POWER=4, ITEM_BOMB=5,
 SOUND_1UP=0, SOUND_EXTEND=0, SOUND_POWERUP=0, SOUND_ITEM_GET=0, SOUND_DIR_CHANGING=0,
 AnmVmBlendMode_InvSrcAlpha=0, AnmVmBlendMode_One=1, ANM_SCRIPT_PLAYER_IDLE=0;
constexpr unsigned COLOR_WHITE=0xffffffff;
#define COLOR_SET_ALPHA(c,a) ((u32(a)<<24)|0xffffff)
struct ZunVec3 { float x=0,y=0,z=0; };
struct Timer { int n=0; Timer& operator=(int v){n=v;return *this;} operator int()const{return n;}
 void SetCurrent(int v){n=v;} float AsFramesFloat()const{return n;} int AsFrames()const{return n;}
 float AsFloat()const{return n;} int GetCurrent()const{return n;} void Decrement(int v){n-=v;}
 void operator--(int){--n;} };
struct Color { unsigned color=0; Color&operator=(unsigned c){color=c;return *this;} };
struct Sprite { float scaleX=1,scaleY=1; ZunVec3 scale; Color color; int blendMode=0;
 struct {int blendMode=0;}flags; };
struct Shooter {int initialRespawnTimer=6,initialBombs=4; float cherryPenaltyMultiplier=.2f;};
Shooter shooter;
struct Effect {
 int inUseFlag=1;
#ifdef TEST_TH07
 struct {int interpStartTimes[5]{},interpEndTimes[5]{},easeModes[5]{},intVars1[1]{};
   ZunVec3 scaleInterpInitial,scaleInterpFinal,angleVel;} vm;
#endif
};
struct Player {
 bool suppressRespawnClear=false;
 int borderInvulnerabilityTime=0; Effect*borderEffect=nullptr;
 u8 initParam=0; int playerState=0,orbState=0,optionState=0,
 respawnTimer=6,bulletGracePeriod=0,isFocus=0,lifeGiveTimer=0,lifeGiveTargetToken=0,
 powerGiveTaps=0,powerGiveWindow=0,hasBorder=0;
 float previousHorizontalSpeed=0,previousVerticalSpeed=0,
 verticalMovementSpeedMultiplierDuringBomb=1,horizontalMovementSpeedMultiplierDuringBomb=1;
 Timer invulnerabilityTimer,teamBombProtectionTimer; ZunVec3 pos,prevPos,positionCenter; Sprite playerSprite;
 struct {int isInUse=0;
#ifdef TEST_TH07
 int isFocus=0,bombDuration=0,cherryDrain=0;
 struct Clock {bool HasTicked()const{return false;} void operator=(int){}} bombTimer;
 void bombCalc(Player*){} void bombFocusCalc(Player*){}
#endif
 }bombInfo; Shooter*shooterData=&shooter; bool shoot=false,bomb=false,pressed=false,focus_pressed=false;
#ifdef TEST_TH07
 Timer borderTimer; Effect* effect=nullptr; int isBombing=0;
 void ActivateBorder(); void BreakBorderNaturally(); void UpdateBorderAndBombState(); i32 UpdateDeath();
#endif
 void BreakBorder(){hasBorder=0;} };
Player g_Players[3]; bool g_PlayerActive[3]; bool absent[3],departed[3];
int lives[3],bombs[3],power[3],g_powerGiveTaps[3],g_powerGiveWindow[3],g_teamWipeRetryFrames;
void EmitMissFeedback(Player*) {}
bool multiplayer=true,challenge=false,keepBullets=false;
struct Contribution {u32 challengeDeaths=0;}g_MultiplayerContributionStats[3];
namespace MultiplayerGameplay {bool IsMultiplayer(){return multiplayer;}
 bool KeepBulletsOnMiss(){return keepBullets;}
 bool IsChallengeMode(){return multiplayer&&challenge;}
 bool IsPlayerActive(u8 p){return p<3&&g_PlayerActive[p]&&!absent[p]&&!departed[p];}
 bool IsPlayerTemporarilyAbsent(u8 p){return absent[p];}
 bool IsPlayerPermanentlyDeparted(u8 p){return departed[p];}
 int GetPlayerCount(){return int(g_PlayerActive[0])+int(g_PlayerActive[1])+int(g_PlayerActive[2]);}
 int GetPlayerCharacter(u8){return 0;} }
bool IsPlayerActive(u8 p){return p<3&&g_PlayerActive[p];}
Player* GetPlayerById(u8 p){return p<3?&g_Players[p]:nullptr;}
bool IsPlayerSlotActive(u8 p){return IsPlayerActive(p);}
bool IsPlayerGameplayActive(u8 p){return IsPlayerActive(p)&&!absent[p];}
int GetActivePlayerCount(){return MultiplayerGameplay::GetPlayerCount();}
 TRANSFER_POLICY
int GetPlayerLives(u8 p){return lives[p];} int GetPlayerBombs(u8 p){return challenge?0:bombs[p];}
int GetPlayerPower(u8 p){return power[p];}
void SetPlayerLives(u8 p,int v){lives[p]=v;} void AddPlayerLives(u8 p,int v){lives[p]+=v;}
void SetPlayerBombs(u8 p,int v){bombs[p]=challenge?0:v;} void SetPlayerPower(u8 p,int v){power[p]=v;}
void AddPlayerPower(u8 p,int v){power[p]+=v;}
#define WAS_PRESSED_PLAYER(p,b) ((b)==TH_BUTTON_FOCUS?(p)->focus_pressed:(p)->pressed)
#define IS_PRESSED_PLAYER(p,b) ((b)==TH_BUTTON_BOMB?(p)->bomb:(p)->shoot)
struct Item {bool isInUse=false; int type=0,state=0; ZunVec3 position; bool settledLifeTransfer=false; int age=0;};
struct ItemManager {Item items[ITEM_CAPACITY+1]; std::vector<int> emitted;
 bool CanSpawnItems(int count)const;
 SPAWN_ITEM_DECL
 Item* SpawnSingleItem(const ZunVec3* position,int type,int state){
  for(int i=0;i<ITEM_CAPACITY;++i)if(!items[i].isInUse){items[i]={true,type,state,*position};
    const int itemType=type; Item*item=&items[i];
    SETTLEMENT_MARK
    emitted.push_back(type);return item;}
  return items+ITEM_CAPACITY; }
 SPAWN_DROP_DECL
 void RemoveAllItems(){} void ActivateAllItems(){} } g_ItemManager;
int GetItemTransferStateForPlayer(u8 p){return p+6;}
int GetLifeTransferSpawnState(u8 p){return p==0?4:p==1?3:5;}
struct {
 bool dialogue=false;int awards=0,starts=0;
 bool HasCurrentMsgIdx()const{return dialogue;}
 void ShowStatusPopup(int,int type){if(type==4)++awards;if(type==2)++starts;}
 struct {int flag0=0,flag1=0,flag2=0;}flags;
 int lifeDisplayUpdateFrames=0,bombDisplayUpdateFrames=0,powerDisplayUpdateFrames=0,pointDisplayUpdateFrames=0;}g_Gui;
struct {void PlaySoundByIdx(int,int=0){}}g_SoundPlayer;
struct MultiplayerPlayerResources {int livesRemaining=0,bombsRemaining=0,currentPower=0;};
MultiplayerPlayerResources g_MultiplayerPlayerResources[2];
MultiplayerPlayerResources*GetSidecarResources(u8 p){return p>0&&p<3?&g_MultiplayerPlayerResources[p-1]:nullptr;}
struct Config {int lifeCount=2;} config;
struct Globals {int cherryStart=0,bombsRemaining=0,livesRemaining=0,currentPower=0;} globals;
struct {int powerItemCountForScore=0,currentPower=0,difficulty=0,isInPracticeMode=0,
 extraLives=0,isInRetryMenu=0,livesRemaining=0,cherry=100000,isInReplay=0;
 int&bombsRemaining=bombs[0]; Config*defaultCfg=&config;
 ZunVec3 arcadeRegionSize{384,448,0}; Globals*globals=&::globals;
#ifdef TEST_TH07
 int cherryMax=0,cherryPlus=0,character=0,score=0,bombsUsed=0;
 bool replay=false;
 void IncreaseCherryMax(int v){cherryMax+=v;} void IncreaseCherry(int v){cherry+=v;}
 void AddScore(int v){score+=v;} bool CheckGameIntegrity(){return false;}
 void AddBombsUsed(int v){bombsUsed+=v;} void AddBombsRemaining(int v){globals->bombsRemaining+=v;}
 void AddLivesRemaining(int v){globals->livesRemaining+=v;} void AddCurrentPower(int v){globals->currentPower+=v;}
 void SetBombsRemainingAndComputeCsum(int v){globals->bombsRemaining=v;}
 void RegenerateGameIntegrityCsum(){}
#endif
 void IncreaseSubrank(int){} void DecreaseSubrank(int){} void CheckGameIntegrityOnDeath(int){} }g_GameManager;
constexpr int SUPERVISOR_STATE_GAMEMANAGER_REINIT=3;
struct {struct {int bombCount=4;}defaultConfig;int curState=0;}g_Supervisor;
struct {unsigned replayEventFlags=0;}replay;
auto*g_ReplayManager=&replay;
#ifdef TEST_TH07
using u16=uint16_t;
struct ReplayManager {static void RecordEventFlags(u16);};
#else
struct ReplayManager {static void RecordEventFlags(unsigned flags){replay.replayEventFlags|=flags;}};
#endif
struct {struct {int captureScore=123,isCapturing=1,isActive=0,usedBomb=0;}spellcardInfo;}g_EnemyManager;
struct {unsigned n=0;unsigned GetRandomU16(){return ++n;}}g_Rng;
struct Anm {void SetAndExecuteScriptIdx(Sprite*,int){} void SetAnmIdxAndExecuteScript(Sprite*,int){}}anm;
auto*g_AnmManager=&anm;
int GetPlayerAnmScript(Player*,int v){return v;}
float PlayerSpawnX(Player*){return 192;}
int g_CurFrameInput=0,g_CurFrameRawInput=0;
#ifdef TEST_TH07
constexpr int SOUND_BORDER_BREAK=1,SOUND_BORDER_ACTIVATE=2,SOUND_BORDER_ACTIVATE2=3,FALSE=0;
int g_LastFrameRawInput=0, g_cherryMaxBreakGrowth[3]{};
Player& g_Player=g_Players[0];
bool g_SharedBorderTransition=false;
int GetPlayerEffectSlot(Player*,int slot){return slot;}
struct {
 Effect pool[3]; int used=0;
 Effect* SpawnSpecialEffect(int,ZunVec3*,int,int,u32){assert(used<3);return &pool[used++];}
}g_EffectManager;
struct PlayerBombInfo {static void SubtractCherryDrain(int){}};
bool PlayerUsedTouch(Player*){return false;} bool PlayerUsedTouchToBomb(Player*){return false;}
namespace Touch {constexpr int DEATHBOMB_TOLERANCE=0;}
void AddPlayerBombs(u8 seat,int amount){bombs[seat]+=amount;}
struct {bool infiniteLives=false,infinitePower=false,infiniteBombs=false;} g_Overlay;
struct {bool mapInfiniteLivesToNoContinue=false;} g_AdvancedOptions;
#endif
namespace PracticeRuntime {
#ifdef TEST_TH07
 bool OverlayInfinitePower(); bool OverlayInfiniteLives(); bool OverlayInfiniteBombs();
 void OnLifeDecrement(){}
#else
 bool OverlayInfinitePower(){return false;}bool OverlayInfiniteLives(){return false;}
#endif
 bool OverlayAutoBomb(){return false;} void RecordTrackerMiss(){} }
int GetMultiplayerRankPenalty(int amount){return amount;}
struct BulletManager {int calls=0;ZunVec3 center;float radius=0;
 void ClearRescueBullets(const ZunVec3* p,float r){++calls;center=*p;radius=r;}
}g_BulletManager;
'''.replace('ITEM_CAPACITY', '512' if SIX else '1100').replace(
    'SPAWN_DROP_DECL', 'void SpawnEnemyDrop(const ZunVec3*,ItemType,int);' if SIX else
    'Item *SpawnEnemyDrop(ZunVec3*,i32,i32);')
stub = stub.replace('SPAWN_ITEM_DECL', 'void SpawnItem(const ZunVec3*,int,int);' if SIX else 'Item* SpawnItem(ZunVec3*,int,int);')
# ItemType is an integer in the fixture; production enum conversion is separately compiled.
stub = stub.replace('using i32=int;', 'using ItemType=int; using i32=int;')
# Item motion is stubbed. Use the actual spawn marker, collision guard and
# life award so changes to an item's homing state cannot grant the gift again.
policy = function(ITEMS, 'bool IsMultiplayerTransferState(')
if SIX:
    policy = ''.join(re.findall(r'constexpr i8 ITEM_STATE_TRANSFER_P[13] = [^;]+;', ITEMS)) + policy
stub = stub.replace('TRANSFER_POLICY', policy)
marker = re.search(r'item->settledLifeTransfer = [^;]+;', ITEMS).group()
stub = stub.replace('SETTLEMENT_MARK', marker)
constant_names = ['LIFE_GIVE_WAIT_RELEASE_TOKEN','RESOURCE_TRANSFER_DISTANCE_SQ',
 'POWER_GIVE_TAPS_REQUIRED','POWER_GIVE_TAP_WINDOW','POWER_GIVE_AMOUNT','POWER_GIVE_PROMPT_AFTER',
 'REVIVABLE_DRIFT_SPEED','PLAYER_SPIRIT_DRIFT_SPEED','RESCUE_BOMBS','RESCUE_POWER','RESCUE_CLEAR_RADIUS']
constants = ''
for name in constant_names:
    match = re.search(r'(?:constexpr|const)\s+(?:i32|f32)\s+'+name+r'\s*=\s*[^;]+;',PLAYER)
    if match:
        constants += match.group(0)+'\n'
    elif name.startswith('POWER_'):
        header = (ROOT / 'src/Player.hpp').read_text(encoding='utf-8')
        match = re.search(r'(?:constexpr|const)\s+(?:i32|f32)\s+'+name+r'\s*=\s*[^;]+;',header)
        if match: constants += match.group(0)+'\n'

signatures = (['bool IsTerminalPlayerState(', 'bool IsLivingTransferPlayer(', 'f32 TransferDistanceSquared(', 'bool InTransferRange(',
 'Player *SelectPowerTransferReceiver(', 'void FindLifeRecipients(', 'Player *SelectLifeTransferReceiver(', 'void ResetTransferInputState(',
 'void RevivePlayerFromTeammate(', 'void UpdatePowerTransfer(', 'void UpdateLifeTransfer('] if SIX else
 ['bool IsPlayerActiveForProximity(', 'bool IsPlayerActiveForLifeTransfer(',
 'Player *SelectPowerTransferReceiver(', 'bool IsPowerTransferArmed(', 'void UpdatePowerTransfer(',
 'void FindLifeRecipients(', 'Player *SelectLifeTransferReceiver(', 'void UpdateLifeTransfer('])
functions = '' if SIX else function((ROOT / 'src/MultiplayerResources.cpp').read_text(encoding='utf-8'), 'i32 GetPlayerInitialBombs(')
functions += ''.join(function(PLAYER,s) for s in signatures)
functions += function((ROOT / 'src/MultiplayerResources.cpp').read_text(encoding='utf-8'), 'void ResetMultiplayerPlayerResources(')
functions += function(PLAYER, 'i32 GetBossParticipantCount(')
functions += function((ROOT / 'src/BombData.cpp').read_text(encoding='utf-8'), 'static void GrantBombInvulnerability(')
functions += function(PLAYER, 'void UpdateTeamBombProtection(')
functions += function(PLAYER, 'void PrepareMultiplayerStageRevival(')
functions += function(ITEMS, 'bool ItemManager::CanSpawnItems(')
functions += function(ITEMS, 'void ItemManager::SpawnItem(' if SIX else 'Item *ItemManager::SpawnItem(')
functions += function(ITEMS, 'void ItemManager::SpawnEnemyDrop(' if SIX else 'Item *ItemManager::SpawnEnemyDrop(')
if SIX:
    a = PLAYER.index('    if (p->playerState == PLAYER_STATE_DEAD)')
    b = PLAYER.index('    if (p->bulletGracePeriod != 0)',a)
    functions += '''void DeathTick(Player*p) { bool multiplayer=::multiplayer;
      int livesRemaining=GetPlayerLives(p->initParam); bool canRespawn=livesRemaining>0||challenge; float scaleFactor1,scaleFactor2;\n'''+PLAYER[a:b]+'}\n'
else:
    functions += function(PLAYER, 'void ClearSharedBorderState(')
    functions += function(PLAYER,'i32 UpdateMultiplayerDeath(')
    functions += 'void DeathTick(Player*p){p->UpdateDeath();}\n'
    def source(name):
        return (ROOT / 'src' / name).read_text(encoding='utf-8')
    functions += function(source('ReplayManager.cpp'), 'void ReplayManager::RecordEventFlags(')
    practice = source('PracticeRuntime.cpp')
    functions += '#define TH_ENABLE_THPRAC\nnamespace PracticeRuntime {\n'
    for option in ('Lives', 'Power', 'Bombs'):
        functions += function(practice, f'bool OverlayInfinite{option}(')
    functions += '}\n'
    for signature in ('bool IsSharedBorderParticipant(', 'bool IsSharedBorderActive(',
                      'void ActivateSharedBorder(', 'void Player::ActivateBorder(',
                      'void Player::BreakBorderNaturally(', 'void Player::UpdateBorderAndBombState(',
                      'i32 Player::UpdateDeath('):
        functions += function(PLAYER, signature)
    # Keep the actual per-seat dialogue settlement and the single-player fallthrough.
    run = function(source('Gui.cpp'), 'ZunResult GuiImpl::RunMsg(')
    end = run.index('if (g_Player.playerState != PLAYER_STATE_DEAD)')
    start = run.rindex('#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY', 0, end)
    functions += 'void dialogueTick(){\n' + run[start:end] + '}\n'

if SIX:
    functions += function(ITEMS, 'static i32 ItemPlayerLives(')
    functions += function(ITEMS, 'static void SetItemPlayerLives(')
else:
    functions += 'void ExtendFromLifeItem(Player* p){AddPlayerLives(p->initParam,1);}'
guard = 'curItem' if SIX else 'item'
functions += 'void CollectLife(Item *item, Player *targetPlayer) { Item *curItem=item; do {\n'
pickup = ITEMS.rindex('targetPlayer->CalcItemBoxCollision(', 0, ITEMS.index('case ITEM_LIFE:'))
functions += function(ITEMS[pickup:], 'if (' + guard + '->settledLifeTransfer)')
functions += 'switch(item->type) {' + ITEMS[ITEMS.index('case ITEM_LIFE:'):ITEMS.index('case ITEM_FULL_POWER:', ITEMS.index('case ITEM_LIFE:'))]
functions += '} item->isInUse=false; } while(false); }\n'

main = r'''
void reset(int count=3){
 challenge=false;keepBullets=false;for(auto&stats:g_MultiplayerContributionStats)stats={};
 shooter.initialBombs=4;g_ItemManager=ItemManager{};g_BulletManager=BulletManager{};g_Rng.n=0;g_teamWipeRetryFrames=0;
 for(int i=0;i<3;++i){g_Players[i]=Player{};g_Players[i].initParam=i;g_PlayerActive[i]=i<count;
 absent[i]=departed[i]=false;lives[i]=2;bombs[i]=4;power[i]=100;g_powerGiveTaps[i]=g_powerGiveWindow[i]=0;}
}
void hold(Player*p,int n){p->isFocus=1;for(int i=0;i<n;++i){p->focus_pressed=true;UpdateLifeTransfer(p);p->focus_pressed=false;UpdateLifeTransfer(p);}}
void tap(Player*p,int n){for(int i=0;i<n;++i){p->pressed=true;UpdatePowerTransfer(p);p->pressed=false;UpdatePowerTransfer(p);}}
struct LifeFixture {
 unsigned held=0;
 void reset(){::reset();held=0;}
 void place(unsigned seat,int stock,int x,bool spirit){
  auto& player=g_Players[seat];
  player.pos=player.positionCenter={192.f+x,200.f,0};
  player.playerState=spirit?PLAYER_STATE_SPIRIT:PLAYER_STATE_ALIVE;
  SetPlayerLives(seat,stock);
 }
 void step(unsigned mask){
  for(unsigned i=0;i<3;++i){
   auto& player=g_Players[i];
   player.focus_pressed=(mask&~held)&(1u<<i);
   player.isFocus=bool(mask&(1u<<i));
   UpdateLifeTransfer(&player);
  }
  held=mask;
  for(auto&item:g_ItemManager.items){
   if(!item.isInUse||item.type!=ITEM_LIFE||++item.age<20)continue;
   int seat=0;
   while(seat<3&&TRANSFER_STATE(seat)!=item.state)++seat;
   assert(seat<3);
   item.state=1; // The transfer is now homing, not rising.
   CollectLife(&item,&g_Players[seat]);
   assert(!item.isInUse);
  }
 }
 int lives(unsigned seat)const{return GetPlayerLives(seat);}
 bool ghost(unsigned seat)const{return g_Players[seat].playerState==PLAYER_STATE_SPIRIT;}
};
void checkLifeCorrection(){
 LifeFixture world;
 world.reset();
 world.place(0,2,0,false);
 world.place(1,2,4,false);
 world.place(2,2,12,false);
 for(int tap=0;tap<4;++tap){world.step(1);world.step(0);}
 // Record the fifth step with the real journal, then replay it after
 // a late movement changes which partner is nearest.
 Netplay::RollbackJournal journal;
 assert(journal.Reset({2,128*1024,16}));
 assert(journal.BeginFrame(8));
 auto touch=[&](auto& state){assert(journal.Touch(&state,sizeof(state)));};
 touch(world);touch(g_Players);touch(lives);touch(g_ItemManager.items);
 world.step(1);
 assert(journal.EndFrame());
 assert(lives[0]==1&&lives[1]==3&&lives[2]==2);
 assert(journal.UndoTo(8));
 assert(lives[0]==2&&lives[1]==2&&lives[2]==2);
 assert(!g_ItemManager.items[0].isInUse);
 world.place(1,2,18,false);
 world.step(1);
 assert(lives[0]==1&&lives[1]==2&&lives[2]==3);
 assert(g_ItemManager.items[0].state==TRANSFER_STATE(2));
 for(int n=0;n<30;++n)world.step(0);
 assert(lives[0]==1&&lives[1]==2&&lives[2]==3);
}
#ifdef TEST_TH07
void testBorderAndPractice();
#endif
void test(){
#ifdef TEST_TH07
 testBorderAndPractice();
#endif
 checkLifeCorrection();
 LifeFixture world;
 eagler::test::CheckLifeTransfers(world);
 // Reusing a freed slot for an ordinary life must still award one stock.
 reset();hold(&g_Players[0],5);assert(lives[0]==1&&lives[1]==3);
 auto&gift=g_ItemManager.items[0];
 gift.state=0;CollectLife(&gift,&g_Players[2]);
 assert(!gift.isInUse&&lives[1]==3&&lives[2]==2);
 ZunVec3 here;g_ItemManager.SpawnItem(&here,ITEM_LIFE,0);
 assert(gift.isInUse);CollectLife(&gift,&g_Players[2]);
 assert(!gift.isInUse&&lives[2]==3);
 reset();absent[1]=true;g_Players[1].playerState=PLAYER_STATE_SPIRIT;
 hold(&g_Players[0],5);
 assert(lives[0]==1&&lives[2]==3&&g_Players[1].playerState==PLAYER_STATE_SPIRIT);
 for(int count: {2,3}){
  reset(count);ZunVec3 origin;g_ItemManager.SpawnItem(&origin,ITEM_POWER_SMALL,0);
  for(int copy=1;copy<count;++copy)assert(g_ItemManager.items[copy].position.x!=g_ItemManager.items[copy-1].position.x);
  reset(count);g_ItemManager.SpawnItem(&origin,ITEM_LIFE,TRANSFER_STATE(1));
  assert(g_ItemManager.emitted.size()==1); // Gifts are never multiplied.
 }

#ifdef TEST_TH07
 reset();
 Player& pending=g_Players[1];
 pending.hasBorder=BORDER_READY;
 pending.playerState=PLAYER_STATE_SPIRIT;
 pending.invulnerabilityTimer=13;
 ClearSharedBorderState(&pending);
 assert(pending.hasBorder==BORDER_NONE&&pending.playerState==PLAYER_STATE_SPIRIT);
 assert(pending.invulnerabilityTimer==13&&pending.borderInvulnerabilityTime==0);
 Player& active=g_Players[0];
 active.hasBorder=BORDER_ACTIVE;
 active.playerState=PLAYER_STATE_BORDER;
 Effect effect;
 active.borderEffect=&effect;
 ClearSharedBorderState(&active);
 assert(active.hasBorder==BORDER_NONE&&active.playerState==PLAYER_STATE_INVULNERABLE);
 assert(active.invulnerabilityTimer==40&&active.borderInvulnerabilityTime==40);
 assert(active.borderEffect==nullptr&&effect.inUseFlag==0);
 for(int native: {0,1,2,3,4,5}){
  reset();shooter.initialBombs=native;const int expected=std::max(1,native-1);
  assert(GetPlayerInitialBombs(1)==expected);
  ResetMultiplayerPlayerResources(1);assert(g_MultiplayerPlayerResources[0].bombsRemaining==expected);
  g_Players[1].playerState=PLAYER_STATE_SPIRIT;lives[1]=5;hold(&g_Players[0],5);
  assert(bombs[1]==expected&&lives[1]==5&&power[1]==64);
 }

#endif
 reset();
 for(auto&item:g_ItemManager.items)item.isInUse=true;
 hold(&g_Players[0],5);
 assert(lives[0]==2&&g_ItemManager.emitted.empty());
 g_ItemManager.items[0].isInUse=false;
 hold(&g_Players[0],5);
 assert(lives[0]==1&&g_ItemManager.emitted.size()==1&&g_ItemManager.emitted[0]==ITEM_LIFE);
 reset();g_Supervisor.curState=3;g_Players[1].playerState=PLAYER_STATE_SPIRIT;
 PrepareMultiplayerStageRevival(&g_Players[0]);PrepareMultiplayerStageRevival(&g_Players[1]);
 assert(bombs[0]==4&&bombs[1]==INITIAL_BOMBS);g_Supervisor.curState=0;
 reset();assert(g_ItemManager.CanSpawnItems(0));assert(g_ItemManager.CanSpawnItems(6));
 for(auto&i:g_ItemManager.items)i.isInUse=true;
 assert(!g_ItemManager.CanSpawnItems(1));
 for(int i=0;i<5;++i)g_ItemManager.items[i].isInUse=false;
 assert(!g_ItemManager.CanSpawnItems(6));tap(&g_Players[0],5);assert(power[0]==100);
 g_ItemManager.items[5].isInUse=false;assert(g_ItemManager.CanSpawnItems(6));
 tap(&g_Players[0],5);assert(power[0]==80);assert(g_ItemManager.emitted.size()==6);
 assert(std::count(g_ItemManager.emitted.begin(),g_ItemManager.emitted.end(),ITEM_POWER_BIG)==2);
 tap(&g_Players[0],5);assert(power[0]==80); // Full pool never debits a second time.
 reset();power[1]=power[2]=128;tap(&g_Players[0],5);assert(power[0]==100);
 reset();power[0]=19;tap(&g_Players[0],5);assert(power[0]==19);
 reset();lives[1]=lives[2]=8;hold(&g_Players[0],180);assert(lives[0]==2);
 reset(2);g_Players[2].playerState=PLAYER_STATE_SPIRIT;lives[2]=0;
 assert(SelectLifeTransferReceiver(&g_Players[0])==&g_Players[1]); // Inactive spectator never selected.
 for(int count: {2,3}){
  reset(count);g_Players[1].playerState=PLAYER_STATE_SPIRIT;lives[1]=0;power[1]=0;bombs[1]=0;
  hold(&g_Players[0],4);assert(lives[0]==2);assert(g_Players[1].playerState==PLAYER_STATE_SPIRIT);
  hold(&g_Players[0],1);assert(lives[0]==1);assert(lives[1]==0);
  assert(bombs[0]==4&&bombs[1]==INITIAL_BOMBS&&power[1]==64);
  assert(g_Players[1].bulletGracePeriod==0&&g_BulletManager.calls==0);
  assert(g_Players[1].playerState==PLAYER_STATE_INVULNERABLE);
  assert(g_Players[1].invulnerabilityTimer==240);
  hold(&g_Players[0],180);assert(lives[0]==1); // Same hold/retransmitted level is one donation.
  g_Players[0].isFocus=0;UpdateLifeTransfer(&g_Players[0]);
  hold(&g_Players[0],5);assert(lives[0]==0); // Explicit release and repress permits a new paid gift.
 }
 reset();g_Players[1].playerState=PLAYER_STATE_SPIRIT;lives[1]=3;
 hold(&g_Players[0],5);assert(lives[1]==3); // Rescue preserves banked shared extends.
 reset(2);g_Players[1].playerState=PLAYER_STATE_SPIRIT;lives[1]=8;
 hold(&g_Players[0],5);assert(lives[1]==8&&g_Players[1].playerState==PLAYER_STATE_INVULNERABLE);
 reset();lives[0]=0;g_Players[1].playerState=PLAYER_STATE_SPIRIT;lives[1]=0;
 hold(&g_Players[0],180);assert(g_Players[1].playerState==PLAYER_STATE_SPIRIT);
 for(int stock: {0,1,3}){
  reset();Player*p=&g_Players[0];lives[0]=stock;power[0]=80;p->playerState=PLAYER_STATE_DEAD;
  p->respawnTimer=1;DeathTick(p);
  assert(g_ItemManager.emitted.size()==(stock?18u:5u));
  assert(power[0]==(stock?64:0));
  if(!stock)assert(std::count(g_ItemManager.emitted.begin(),g_ItemManager.emitted.end(),ITEM_FULL_POWER)==5);
  p->invulnerabilityTimer=30;DeathTick(p);
  assert(lives[0]==(stock?stock-1:0));assert(lives[1]==2&&lives[2]==2);
  assert(bombs[0]==(stock?INITIAL_BOMBS:TERMINAL_BOMBS));
 }
 reset();ZunVec3 position;
 for(int item: {ITEM_LIFE,ITEM_BOMB,ITEM_POWER_SMALL,ITEM_POWER_BIG})g_ItemManager.SpawnEnemyDrop(&position,item,0);
 assert(g_ItemManager.emitted.size()==10); // 3P doubles stage LIFE/BOMB, triples ordinary P.
 for(int count: {2,3}){
  reset(count);ZunVec3 origin;for(int kind: {ITEM_POWER_SMALL,ITEM_POWER_BIG,ITEM_FULL_POWER,ITEM_LIFE,ITEM_BOMB})g_ItemManager.SpawnEnemyDrop(&origin,kind,0);
  assert(g_ItemManager.emitted.size()==unsigned(2*count+(count==3?5:3)));
  g_Players[1].playerState=PLAYER_STATE_SPIRIT;
  assert(GetBossParticipantCount()==count-1); // Ghost does not lower the fixed drop multiplier.
  g_ItemManager.SpawnEnemyDrop(&origin,ITEM_POWER_SMALL,0);
  assert(g_ItemManager.emitted.size()==unsigned(3*count+(count==3?5:3)));
 }
 reset();assert(SelectLifeTransferReceiver(&g_Players[0])==&g_Players[1]);
 assert(SelectPowerTransferReceiver(&g_Players[0])==&g_Players[1]);
 assert(GetBossParticipantCount()==3);g_Players[1].playerState=PLAYER_STATE_DEAD;assert(GetBossParticipantCount()==3);
 g_Players[1].playerState=PLAYER_STATE_SPIRIT;assert(GetBossParticipantCount()==2);
 absent[2]=true;assert(GetBossParticipantCount()==1);absent[2]=false;departed[2]=true;assert(GetBossParticipantCount()==1);
 departed[2]=false;g_Players[1].playerState=PLAYER_STATE_ALIVE;assert(GetBossParticipantCount()==3);
 for(int count: {2,3})for(int donorBombs: {0,1,4}){
  reset(count);bombs[0]=donorBombs;g_Players[1].playerState=PLAYER_STATE_SPIRIT;lives[1]=0;bombs[1]=3;
  hold(&g_Players[0],5);assert(bombs[0]==donorBombs&&bombs[1]==INITIAL_BOMBS);AddPlayerLives(1,1);
  Player*p=&g_Players[1];p->playerState=PLAYER_STATE_DEAD;p->respawnTimer=1;DeathTick(p);
  p->invulnerabilityTimer=30;DeathTick(p);
  assert(bombs[1]==INITIAL_BOMBS&&lives[1]==0&&bombs[0]==donorBombs&&lives[0]==1);
 }


 // Authored Bomb invulnerability reaches every operating teammate and keeps
 // longer existing protection when another player starts a shorter Bomb.
 reset();g_Players[0].playerState=PLAYER_STATE_INVULNERABLE;g_Players[0].invulnerabilityTimer=500;
 g_Players[2].playerState=PLAYER_STATE_SPIRIT;
 GrantBombInvulnerability(&g_Players[0],200);
 assert(g_Players[0].invulnerabilityTimer==500&&g_Players[1].invulnerabilityTimer==200);
 assert(g_Players[1].playerState==PLAYER_STATE_INVULNERABLE&&g_Players[2].playerState==PLAYER_STATE_SPIRIT);
 GrantBombInvulnerability(&g_Players[1],360);
 assert(g_Players[0].invulnerabilityTimer==500&&g_Players[1].invulnerabilityTimer==360);
 // A Bomb does not skip or lengthen the teammate's respawn animation.
 // Its own timer carries the remaining authored protection into active play.
 reset();g_Players[1].playerState=PLAYER_STATE_SPAWNING;g_Players[1].invulnerabilityTimer=0;
 GrantBombInvulnerability(&g_Players[0],420);
 assert(g_Players[1].playerState==PLAYER_STATE_SPAWNING&&g_Players[1].invulnerabilityTimer==0);
 for(int n=0;n<30;++n)UpdateTeamBombProtection(&g_Players[1]);
 assert(g_Players[1].teamBombProtectionTimer==390);
 g_Players[1].playerState=PLAYER_STATE_INVULNERABLE;g_Players[1].invulnerabilityTimer=240;
 UpdateTeamBombProtection(&g_Players[1]);assert(g_Players[1].invulnerabilityTimer==389);
 for(int n=0;n<389;++n){g_Players[1].playerState=PLAYER_STATE_ALIVE;g_Players[1].invulnerabilityTimer=0;
  UpdateTeamBombProtection(&g_Players[1]);}
 assert(g_Players[1].teamBombProtectionTimer==0&&g_Players[1].playerState==PLAYER_STATE_ALIVE);
 // Challenge misses always use ordinary death drops, even with zero spare lives.
 for(int stock: {0,1,3}){
  reset();challenge=true;lives[0]=stock;Player*p=&g_Players[0];
  for(int n=0;n<20;++n){
   // A replacement core must consume the negotiated challenge rule on
   // each respawn, including a change from keeping to clearing bullets.
   keepBullets = (n % 2 == 0);
   g_ItemManager=ItemManager{};power[0]=80;p->playerState=PLAYER_STATE_DEAD;p->respawnTimer=1;
   DeathTick(p);p->invulnerabilityTimer=30;DeathTick(p);
   assert(p->suppressRespawnClear == keepBullets);
   assert(g_ItemManager.emitted.size()==18&&power[0]==64);
   assert(std::count(g_ItemManager.emitted.begin(),g_ItemManager.emitted.end(),ITEM_FULL_POWER)==0);
   assert(lives[0]==stock&&bombs[0]==0&&p->playerState==PLAYER_STATE_SPAWNING);
   assert(g_MultiplayerContributionStats[0].challengeDeaths==unsigned(n+1));
  }
  p->playerState=PLAYER_STATE_ALIVE;p->pos=p->positionCenter={};
  hold(p,5);assert(lives[0]==(stock?stock-1:0));
  assert(g_MultiplayerContributionStats[0].challengeDeaths==20);
 }
 // Exact deterministic re-execution of production rescue from a copied pre-frame fixture.
 reset();g_Players[1].playerState=PLAYER_STATE_SPIRIT;lives[1]=0;
 hold(&g_Players[0],4);auto before0=g_Players[0],before1=g_Players[1];
 int beforeLives[3],beforeBombs[3],beforePower[3];std::copy(lives,lives+3,beforeLives);std::copy(bombs,bombs+3,beforeBombs);std::copy(power,power+3,beforePower);
 hold(&g_Players[0],1);auto expected0=g_Players[0],expected1=g_Players[1];int expectedLives=lives[0];
 g_Players[0]=before0;g_Players[1]=before1;std::copy(beforeLives,beforeLives+3,lives);std::copy(beforeBombs,beforeBombs+3,bombs);std::copy(beforePower,beforePower+3,power);
 hold(&g_Players[0],1);assert(lives[0]==expectedLives);
 assert(std::memcmp(&expected0,&g_Players[0],sizeof(Player))==0);
 assert(std::memcmp(&expected1,&g_Players[1],sizeof(Player))==0);
}
int main(){test();std::puts("production cooperative transfer/death/drop rule fixtures: PASS");}
'''
startup = r"""
 reset();g_GameManager.isInReplay=0;bombs[0]=4;
 START_RESET
 assert(g_MultiplayerPlayerResources[0].bombsRemaining==INITIAL_BOMBS);
 assert(g_MultiplayerPlayerResources[1].bombsRemaining==INITIAL_BOMBS);
 START_EXTRA
""".replace('START_RESET', 'ResetMultiplayerPlayerResources();' if SIX else
            'ResetMultiplayerPlayerResources(1);ResetMultiplayerPlayerResources(2);').replace(
 'START_EXTRA', 'assert(bombs[0]==2);g_GameManager.isInReplay=1;bombs[0]=5;ResetMultiplayerPlayerResources();assert(bombs[0]==5);' if SIX else
 'assert(g_MultiplayerPlayerResources[0].livesRemaining==2);assert(g_MultiplayerPlayerResources[0].currentPower==0);')
if not SIX:
    stub = "#define TEST_TH07\n" + stub
    border = (ROOT.parents[1] / 'tests/th07/border-and-practice.hpp').read_text(encoding='utf-8')
    main += '\n' + border
main = main.replace("TRANSFER_STATE", "GetItemTransferStateForPlayer" if SIX else "GetLifeTransferSpawnState")
main = main.replace('void test(){', 'void test(){'+startup).replace('TERMINAL_BOMBS', '4' if SIX else '3')
main = main.replace('INITIAL_BOMBS', '2' if SIX else '3')
program = (stub + constants + functions + main).encode('utf-8')
if args.print_source:
    sys.stdout.buffer.write(program)
    sys.exit(0)
with tempfile.TemporaryDirectory(prefix='coop-rules-') as temp:
    source=Path(temp)/'rules.cpp'
    source.write_bytes(program)
    emxx=os.environ.get('EMXX')
    common=ROOT.parents[1]/'common'
    compiler=emxx or os.environ.get('CXX','g++' if os.name == 'nt' else 'c++')
    output=Path(temp)/('rules.cjs' if emxx else ('rules.exe' if os.name == 'nt' else 'rules'))
    command=[compiler,'-std=c++20' if emxx else '-std=c++17','-O0','-g','-I',common/'include','-I',Path(__file__).resolve().parent,
             source,common/'core/netplay/RollbackJournal.cpp','-o',output]
    if emxx:
        # O0 reset() constructs a second 1,100-slot item pool on the stack.
        command+=['-sSTACK_SIZE=1048576','-sSAFE_HEAP=1','-sENVIRONMENT=node','-sEXIT_RUNTIME=1']
    subprocess.run(command,check=True)
    subprocess.run(['node',output] if emxx else [output],check=True)
