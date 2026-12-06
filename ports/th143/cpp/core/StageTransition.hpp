// Supervisor state 12 -> 00432a30/00432f00 retains Player and Skill managers.
// This is NOT the result menu's Next Scene: 0044aae0 requests state19.
// Only the new Stage/Enemy/STD owners are replaced. 00432fd0 starts Main at
// CTimer 30; 0044c440 resets shot/focus clocks without touching body ANM/position.
#pragma once
// 0044aae0 row1 -> Supervisor19 -> 00432a30 clears bit4 and destroys the
// old STD/Player/Skill/Front managers. 004458a0 also sets +6f8=1, so the
// new 00432440 resets score/graze and constructs fresh equipment objects.
// Only NowLoading (0041ce10) survives the asynchronous resource gap.
static void prepareNextAttempt(){
 native_screen_shake::clear();story::reset();backgroundDiscardTransition();screen_transition::discard();
 nextScenePending=nextSceneTransition=false;nextAttemptPending=true;
 status.active=0;status.bullets=status.shots=0;gameTimeScale=1.f;input=0;
 uiOwnedRoots.clear();uiRoot=uiDim=uiManual=uiResult=uiHintVM=-1;uiAction=uiDelay=0;ui.kind=0;
 itemRoot=itemStats=itemHelp=-1;manual=ManualState{};
 screen_transition::clearWorldPreserving();pageRoots.clear();bgRoot=logoRoot=versionRoot=-1;
 player=focusVM=bossActor=chargeEffect=-1;for(int&n:bossAnims)n=-1;frontHudInit();
 skillHud=skillStats=skillCount=skillVM=skillSecondaryRoot=skillSecondaryHudCount=-1;
 skillHudActive=skillHudReady=false;for(int&n:skillRoots)n=-1;for(int&n:skillPhotos)n=-1;
 skillMode=skillSecondaryMode=0;skillPlayerFlags=0;skillOverrideMotion=false;skillCapture={};ui.invulnerable=ui.itemTime=0;
 bullets.clear();shots.clear();lasers.clear();reflectedLasers.clear();
 for(auto&t:threads)t=Thread{};resetEnemies();enemies[0].alive=false;resetItems();resetDamageAreas();spellReset();
 bgAnims.clear();for(int&n:bgOverlay)n=-1;
 screen_transition::showLoading();
}
static void prepareNextScene(){
 story::reset();
 backgroundPrepareNextScene();
 std::vector<int> keep{player,skillVM,skillHud,skillStats,skillCount,skillSecondaryRoot,skillSecondaryHudCount};
 for(int n:skillRoots)keep.push_back(n);for(int n:skillPhotos)keep.push_back(n);
 for(auto&s:shots)if(s.alive)keep.push_back(s.vm);
 for(auto&b:bullets)keep.push_back(b.vm);for(auto&l:lasers){keep.push_back(l.body.vm);keep.push_back(l.orb);keep.push_back(l.tip);}
 // The front frame is owned by the retained Front manager, unlike boss rings.
 for(int k=0;k<used;k++)if(vms[k].alive&&vms[k].bank==8&&vms[k].script==0&&vms[k].parent<0)keep.push_back(k);
 for(int k=0;k<used;k++)if(vms[k].alive){bool retained=vms[k].bank==18||backgroundKeepsVM(k);for(int n:keep)if(n>=0&&uiDescendant(k,n)){retained=true;break;}if(!retained)kill(k);}
 focusVM=-1;bossActor=chargeEffect=-1;for(int&n:bossAnims)n=-1;frontHudInit();
 // 00432a30 disables Bullet callbacks without resetting the retained pool.
 // Laser callbacks remain enabled; 004322e0 destroys those nodes at clock30.
 for(auto&b:bullets)b.drawQueued=false;for(auto&t:threads)t=Thread{};
 resetEnemies();enemies[0].alive=false;resetItems();spellReset();
 startTimer=-1;status.active=0;status.bullets=0;status.emissions=0;status.totalBullets=0;status.hp=0;status.time=0;
 nextScenePending=true;nextSceneTransition=false;
}
static void startNextScene(){
 nextScenePending=false;nextSceneTransition=true;
 // stage_start represents the initial Stage(15) callback, just as on first load.
 // The remaining Player/Enemy/world callbacks execute in the first boot_step.
 nextSceneClock.set(1);gameTimeScale=1.f;if(!replay::playback())++attempts;state.unknown=state.lastUnknown=0;
 replayPrepare(true);clearAwarded=false;
 status.active=1;status.frame=0;status.phase=1;status.unknown=status.lastUnknown=status.pc=0;
 ui.kind=ui.frame=ui.selected=ui.confirm=0;ui.dialogue=-1;ui.line=0;
 stageMenuClock.set();resetDeathClock();failedOp=0;flags=3;bossBank=12;
 deathSub=stage_data::deathSub;escapeSub=stage_data::escapeSub;moveAngle=moveSpeed=0;moveTrack=enemyPosition=Track{};
 stdIp=stdTime=0;bgClear=0xff000000;cameraEffect=cameraEffectAge=0;cameraOffset=targetOffset=Vec{};camera={};direction={0,0,1};up={0,1,0};cameraTrack=directionTrack=fogTrack=fogRangeTrack=Track{};
 for(int&n:bgOverlay)n=-1;bgAnims.resize(stage_data::bgObjects.size());
 for(size_t k=0;k<bgAnims.size();k++){bgAnims[k]=spawn(7,stage_data::bgObjects[k].script,-1,false,3);if(bgAnims[k]>=0)vms[bgAnims[k]].visible=false;}
 backgroundStartNextScene();state.screen=11;state.screenFrame=0;
 // 004447e0/004446e0 changes the requested scene track at the Main boundary.
}
static void finishNextScene(){
 nextSceneTransition=false;status.frame=0;stageMenuClock.set();
 // 004125c0 / 004322e0: the retained Bullet/Laser pools reset at this boundary.
 for(auto&b:bullets)kill(b.vm);bullets.clear();freeBulletSlots.clear();for(int n=0;n<2000;n++)freeBulletSlots.push_back(n);cancelledItemCount=0;
 for(auto&l:lasers)killLaser(l);lasers.clear();reflectedLasers.clear();
 // 0044c440 clears bits 0x24, 1 and 0x12 of Player+1847c; Skill objects stay.
 skillPlayerFlags&=~0x37u;ui.invulnerable=(skillPlayerFlags&0x20)!=0;
 shotClock=-1;playerFocusClock.set();playerFireClock.set();playerShotClock.set(-1);
 for(auto&s:shots)kill(s.vm);shots.clear();status.shots=0;resetDamageAreas();
 if(focusVM>=0){skillKillTree(focusVM);focusVM=-1;}
 resetItems();resetEnemies();for(auto&t:threads)t=Thread{};
 replayActivate();thread(stage_data::mainSub,0);enemyBirth(0);useEnemy(primaryEnemy);
 sceneTitleStart(requestedStoryMode==2&&!replay::playback());
 int track=native_data::scenes[sceneOrdinal()].track;progress::hearMusic(track);if(state.track!=track){state.track=track;++state.audioSerial;}
}
