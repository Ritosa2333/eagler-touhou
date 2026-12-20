#pragma once
#include "PracticeSections.h"
namespace th5w { namespace practice {
// Versioned replay payload: fixed-width x86 integers, never raw bool/padding.
struct Config {
 int mode,stage,warp,frame,lives,bombs,score,power,graze,points,totalPoints,dream,rank,lockRank,section,rage,trigger,startHP,dialogue;
 Config():mode(0),stage(0),warp(0),frame(0),lives(8),bombs(8),score(0),power(128),graze(0),points(0),totalPoints(0),dream(0),rank(16),lockRank(0),section(0),rage(0),trigger(0),startHP(-1),dialogue(0){}
 bool HasDialogue() const {
  if(!mode||warp!=2||rage)return false;
  if(!section)return true;
  const Section* selected=SelectedSection(stage,warp,section);
  if(!selected)return false;
  if(stage==6)return selected->variant?selected->phase==2:section==1;
  return section==1;
 }
 static constexpr unsigned KurumiIntroVersion=5;
 // v6 includes frame zero in background pre-roll and honors Extra practice Bomb refills.
 static constexpr unsigned ReplayVersion=6;
 struct WarpTarget {
  int frame;
  bool kurumiIntro;
 };
 WarpTarget Target(unsigned version=ReplayVersion) const {
  if(!mode||!warp)return {-1,false};
  if(warp==1){
   constexpr int midboss[]={3100,2600,1600,2800,-1,-1,5400};
   return {midboss[stage],false};
  }
  // ST01.STD spawns Kurumi as its last enemy before the dialogue gate.
  if(stage==1&&warp==2&&version>=KurumiIntroVersion&&(!section||(HasDialogue()&&dialogue)))
   return {6830,true};
  return {warp==3?frame:60000,false};
 }
 static int Bound(int n,int lo,int hi){return n<lo?lo:n>hi?hi:n;}
 static int RankMin(int difficulty){const int v[]={4,11,20,22,16};return v[Bound(difficulty,0,4)];}
 static int RankMax(int difficulty){const int v[]={16,24,32,34,20};return v[Bound(difficulty,0,4)];}
 void Clamp(int difficulty){
  mode=Bound(mode,0,1);stage=Bound(stage,0,6);warp=Bound(warp,0,3);frame=Bound(frame,0,60000);
  lives=Bound(lives,0,8);bombs=Bound(bombs,0,8);score=Bound(score,0,99999990)/10*10;
  power=Bound(power,1,128);graze=Bound(graze,0,999);points=Bound(points,0,999);totalPoints=Bound(totalPoints,0,99999);dream=Bound(dream,0,7);
  int count=0;Sections(stage,warp,count);section=mode?Bound(section,0,count):0;
  const Section* selected=SelectedSection(stage,warp,section);
  rage=selected?Bound(rage,0,selected->rageCount):0;
  trigger=0;
  startHP=selected&&selected->continuous&&startHP!=-1?Bound(startHP,selected->endHP+1,selected->startHP):-1;
  dialogue=HasDialogue()&&dialogue?1:0;
  lockRank=lockRank?1:0;rank=Bound(rank,RankMin(difficulty),RankMax(difficulty));
 }
 bool Valid(int difficulty) const {
  Config copy=*this;copy.Clamp(difficulty);
  return mode==copy.mode&&stage==copy.stage&&warp==copy.warp&&frame==copy.frame&&lives==copy.lives&&bombs==copy.bombs&&score==copy.score&&power==copy.power&&graze==copy.graze&&points==copy.points&&totalPoints==copy.totalPoints&&dream==copy.dream&&rank==copy.rank&&lockRank==copy.lockRank&&section==copy.section&&rage==copy.rage&&trigger==copy.trigger&&startHP==copy.startHP&&dialogue==copy.dialogue;
 }
 // Older TPC5 recordings allowed locked Rank outside the native range.
 // Preserve their simulation values when reading or saving a replay only.
 bool ValidReplay(int difficulty) const {
  Config copy=*this;
  if(lockRank==1){
   if(rank<0||rank>64)return false;
   copy.rank=Bound(rank,RankMin(difficulty),RankMax(difficulty));
  }
  return copy.Valid(difficulty);
 }
};
static_assert(sizeof(Config)==19*4,"Practice replay field size");
} }
