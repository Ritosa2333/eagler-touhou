// Included by the single-player and MP browser fixtures inside PracticeTests.
static void CombatEdges(){
 auto start=[](int stage,int warp){
  Start(stage,warp);
  return static_cast<CStage*>(CGame::s_pCurGame->m_pCurScheme);
 };
 auto& rng=original::Demo();
 auto* s=start(6,2);
 auto& p=*s->m_pChara;
 auto& boss=*static_cast<CBossStageEx*>(s->m_pBoss);
 auto wave=[&](int side,float x,float y,bool hit){
  boss.m_bFireWave[side]=true;boss.m_bFireWave[1-side]=false;boss.m_fireWaveY[side]=316;
  p.m_curX=x;p.m_curY=y;p.m_bMiss=false;
  boss.StepFireWave();
  if(p.m_bMiss!=hit)throw std::runtime_error("EX fire wall fractional touch");
 };
 wave(0,1424,4351.5f,true);wave(0,1424,4352,false);
 wave(0,1439.5f,4224,true);wave(0,1440,4224,false);
 wave(1,4719.5f,4224,false);wave(1,4720,4224,true);

 auto clear=[](){
  web::graphics::BeginFrame();glDisable(GL_SCISSOR_TEST);glColorMask(1,1,1,1);
  glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);
 };
 auto lit=[&](int x,int y){
  unsigned char rgba[4]={};
  web::graphics::Flush();
  glReadPixels(s->m_playAreaUpperLeftX+x,479-s->m_playAreaUpperLeftY-y,1,1,GL_RGBA,GL_UNSIGNED_BYTE,rgba);
  return rgba[0]||rgba[1]||rgba[2];
 };
 boss.m_bFireWave[0]=true;boss.m_bFireWave[1]=false;boss.m_fireWaveY[0]=128;
 clear();boss.DrawFireWave();
 if(!lit(40,8))throw std::runtime_error("EX fire wall top row");
 CCurvingBullet curves;curves.m_pStage=s;curves.Initialize();
 curves.AddBullet(640,640,0,64,11);
 auto& b=curves.m_bullet[0];
 b.color[0]=1;b.demoHeadX=3133;b.demoHeadY=5009;
 b.nodeX[0]=3182;b.nodeY[0]=4919;
 b.nodeX[1]=1600;b.nodeX[2]=2400;
 clear();curves.Draw();
 if(!lit(192,320)||!lit(100,40)||lit(150,40))throw std::runtime_error("Curved bullet head or trail spacing");
 web::graphics::Present();

 const int cursors[]={2,3,3,4,5,6};
 for(int i=0;i<256;++i)rng.ring[i]=i;
 for(int free=0;free<=5;++free){
  s->m_pItem->Initialize();
  for(int i=0;i<ITEM_N_RECORD-free;++i)s->m_pItem->m_item[i].flag=1;
  rng.ringIndex=0;p.OnMissDropItem();
  if(rng.ringIndex!=cursors[free]||s->m_pItem->FreeSlots())throw std::runtime_error("Miss drop slot allocation");
 }

 for(int frame:{32,33,40}){
  s=start(3,0);s->m_playerPerformance=32;
  CBossStage4Mai mai;mai.m_pStage=s;mai.m_curX=2941;mai.m_curY=1332;mai.Initialize();
  mai.m_curPhaseFrame=68;mai.m_nModeChange=0;mai.Phase9ShootType1();
  mai.m_nModeChange=1;mai.m_curX=3072;mai.m_curY=1024;
  rng.ringIndex=64;
  for(int t=32;t<=frame;++t){mai.m_curPhaseFrame=t;mai.Phase9ShootType2();}
  s->m_pCharaBullet->AddBullet(2958,1353,20,CHARA_BULLET_TYPE_NORMAL,0,0,0,12);
  mai.m_largeBullet.Step();
  int count=0;
  for(const auto& bullet:s->m_pEnemyBullet->m_bullets)if(bullet.flag)++count;
  if(count!=(frame==32?8:frame==33?6:22)||rng.ringIndex!=(frame==32?81:77))
   throw std::runtime_error("Mai P9 cross-round revenge bullets");
 }

 const bool previous=practice::Options().fastRetry;
 practice::Options().fastRetry=true;
 for(int bomb:{0,1,7,-1}){
  s=start(0,0);
  if(practice::Enabled(practice::Invincible))practice::Toggle(practice::Invincible);
  auto& player=*s->m_pChara;
  player.m_invulnerableTimeLeft=0;player.m_bMiss=true;player.m_bBombDisabled=false;s->m_nCurBomb=8;
  for(int t=0;t<8;++t){
   s->m_curGameKeyState=t==bomb?16:0;player.Step();
   if(s->m_fastRetryCountdown||practice::TakeFastRetryRequest()!=(bomb<0&&t==7))
    throw std::runtime_error("Fast retry outside confirmed Miss");
  }
  if(s->m_nMiss!=(bomb<0)||s->m_nCurBomb!=(bomb<0?8:7))throw std::runtime_error("Deathbomb inventory");
 }
 practice::Options().fastRetry=previous;
}
