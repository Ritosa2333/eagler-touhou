// Spell start/end: 00418e30 / 004195f0. The ANM script IDs and banks
// are selected from the executable's per-scene table, not substituted artwork.
#pragma once
static int spellRoots[6]{-1,-1,-1,-1,-1,-1},spellId=-1;
// SpellMgr+7c is global; EnemyInf+4030 is a separate damage-pool flag.
static int spellFlags=0,spellBonus=0,spellInitialBonus=0,spellDuration=0;
static GameClock spellClock;static float spellX=0,spellY=0;
static bool spellActive(){return (spellFlags&1)!=0;}
static int sceneOrdinal(){int n=stage_data::scene;for(int k=0;k<stage_data::day;k++)n+=menu_data::days[k];return n;}
static void spellDiscard(){for(int k=0;k<3;k++)signal(spellRoots[k],1);for(int k=3;k<6;k++)kill(spellRoots[k]);for(int&n:spellRoots)n=-1;spellId=-1;spellFlags&=~0x21;}
static void spellReset(){for(int&n:spellRoots)n=-1;spellId=-1;spellFlags=spellBonus=spellInitialBonus=spellDuration=0;spellClock.set();spellX=spellY=0;}
static void spellEnd(){if(spellActive()){if(spellFlags&2){ui.score=nativeScoreAdd(ui.score,spellBonus/10);soundRequest(46);}if(spellFlags&0x80)soundRequest(69);spellDiscard();}enemy().spellFlags&=~1;}
static void spellTimeout(){if(!(spellFlags&8))spellFlags|=0x80;}
static void spellStart(int id,int duration,int textKey){spellDiscard();spellId=id;spellFlags=(spellFlags&~0xf8)|3;spellClock.set();spellDuration=duration;spellBonus=spellInitialBonus=(stage_data::day+4)*50000;spellX=status.bx;spellY=status.by;soundRequest(33);
 // 304(layer22/23) selects coordinate mode2: 00431af0 adds
 // DAT_0053b108/10c = (screenWidth/2,16*scale), from 00445878.
 // text2 is resolution2 (half-size); ascii0/1 are resolution3.
 spellRoots[0]=create(3,0,320,16);spellRoots[1]=create(5,2,640,32);spellRoots[2]=create(3,1,320,16);if(spellRoots[1]>=0)vms[spellRoots[1]].textKey=textKey;
 // 00419248/004192b2 write VM+4b4: variable10002 (004743d7), not
 // variable10000 at+4ac. Preserve the DAT's segment count and override time.
 spellRoots[3]=create(10,3,320+status.bx,16+status.by);if(spellRoots[3]>=0)for(int k=spellRoots[3];k<used;k++)if(uiDescendant(k,spellRoots[3])&&(vms[k].script==1||vms[k].script==2))vms[k].ivars[2]=duration;
 // 0041931b..00419365 independently creates effect.anm script10 before
 // the scene spell backgrounds. Layer5 uses viewport origin(320,16).
 // Its original children4..9 expire at140; SpellMgr retains no handle.
 create(10,10,320,16);
 auto&s=native_data::scenes[sceneOrdinal()];bool alternate=(stage_data::day<6&&s.alternateBank!=-1)||(id>=52&&id<64);int bank=alternate?s.alternateBank:s.spellBank,script=alternate?s.alternateScript:s.spellScript,bank2=alternate?s.alternateBank2:s.spellBank2,script2=alternate?s.alternateScript2:s.spellScript2;
 // Native ANM layer 3..19 implies coordinate mode 1 (00474710/00431af0):
 // root placement adds DAT_0053b110/114 = screen center X / playfield top.
 if(bank>=0)spellRoots[4]=create(enemyBank(bank),script,320,16);if(bank2>=0)spellRoots[5]=create(enemyBank(bank2),script2,320,16);enemy().spellFlags|=1;enemy().spellDamagePool=status.hp*7;enemyResetTimer();
}
// Spell callback 00418920, priority31 (after Items29, before Front33).
// Decay is per callback after CTimer300, including callbacks at DT=0.
static void spellTick(){if(!spellActive())return;
 // Purple 0041894d: skip bonus decay, without stopping spell animation.
 if(!thprac::timeLock()&&spellClock.current>299&&!(spellFlags&8))spellBonus=((spellBonus-(spellInitialBonus-spellInitialBonus/3)/(spellDuration-300))/10)*10;
 spellClock.step();
 if(spellClock.current>119){bool invert=spellFlags&0x100,near=spellFlags&4;
  if(!near&&(!invert?status.py<96:status.py>352)){for(int k=0;k<3;k++)signal(spellRoots[k],3);spellFlags|=4;}
  else if(near&&(!invert?status.py>128:status.py<320)){for(int k=0;k<3;k++)signal(spellRoots[k],2);spellFlags&=~4;}
 }
 if(primaryEnemy>=0&&enemies[primaryEnemy].alive){auto&e=enemies[primaryEnemy];spellX+=(e.x+e.rx-spellX)*.05000000074505806f;spellY+=(e.y+e.ry-spellY)*.05000000074505806f;}
 if(spellRoots[3]>=0){vms[spellRoots[3]].offsetX=320+spellX;vms[spellRoots[3]].offsetY=16+spellY;}
}
// 0041e060 detaches the spell circle VM through its normal delete flag.
static void spellHideCircle(){kill(spellRoots[3]);spellRoots[3]=-1;}

// 00418d30 queues font2 at draw12; coordinate-mode1 is painted by ASCII
// draw51 before its camera2 switch. The ascii1 owner supplies alpha only.
static void drawSpellBonus(){
 int owner=spellRoots[2];if(!spellActive()||owner<0||owner>=used||!vms[owner].alive)return;
 int alpha=std::clamp(int(vms[owner].alpha),0,255);if(alpha==0)return;
 char value[32];bool eligible=(spellFlags&2)!=0;
 if(eligible)std::snprintf(value,sizeof(value),"%8d",spellBonus);else std::strcpy(value,"$");
 // 0040b660 adds the coordinate-mode1 origin (320,16). Font2 has
 // eight-by-ten digit cells, advance7, no shadow and left/top alignment.
 float x=eligible?434.f:450.f,y=52.f;
 const auto&shake=native_screen_shake::cachedOffset;
 // ASCII still uses camera1 here. Its mode0 quads round physical pixels;
 // all font2 glyph edges in this string are integral at rasterScale2.
 const float dx=std::nearbyint(shake.projectionX*2.f)*.5f,dy=std::nearbyint(shake.projectionY*2.f)*.5f;
 CommandPriorityScope priority(51.f);
 for(const char*p=value;*p;p++,x+=7.f){
  if(*p==' ')continue;int id=*p=='$'?260:*p=='-'?208:int(*p)+0x94;
  for(const auto&s:banks[3].sprites)if(s.id==id){
   commands.push_back({float(3000+s.entry),s.x,s.y,s.w,s.h,x+dx,y+dy,s.w,s.h,0,alpha/255.f,1,1,1,0,22});break;
  }
 }
}
