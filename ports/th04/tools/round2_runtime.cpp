// Run th04-round2 in a scratch directory containing both archives.
// Access checks are disabled only for this translation unit to exercise the actual VM,
// scene transitions and OpenGL renderer without adding public test APIs.
#include "portable/Platform.hpp"
#include "Game/Game.h"
#include "Game/Stage/Stage.h"
#include "Game/Stage/Summary/Summary.h"
#include "Game/Stage/Chara/Chara.h"
#include "Game/Practice/Practice.h"
#include "gameLib/th5DatFile/CD2CDG/CD2CDGFile.h"
#include "Game/Original/OriginalFeatures.h"
#include <cassert>
#include <array>
#include "Game/Stage/Background/Background.h"
#include <memory>
#include <cstdio>
#include "Game/TitleScreen/TitleScreen.h"
#include "Game/SelectCharaScreen/SelectCharaScreen.h"
#include "Game/Stage/Dialogue/Dialogue.h"
#include "Game/SchemeSwitcher.h"
#include "Game/MusicRoom/MusicRoom.h"
extern "C" void th05_key(int,int);
#include "Game/Stage/Enemy/Enemy.h"
#include "Game/Stage/PopupNumber/PopupNumber.h"
#include "Game/Stage/CharaBullet/CharaBullet.h"
#include "Game/Stage/SparkEffect/SparkEffect.h"
#include "Game/Stage/Boss/BossStage1.h"
#include "Game/Stage/Boss/BossStage3.h"
#include "Game/Stage/FloatingText/FloatingText.h"
#include "Game/Stage/Boss/BossStage4.h"
#include "Game/Stage/EnemyBullet/EnemyBullet.h"
#include "Game/Stage/Boss/BossStage6.h"
#include "Game/Stage/Boss/BossStageEx.h"
#include "Game/Stage/MidBoss/MidBoss.h"
#include "Game/Stage/StageResource.h"
#include "portable/Graphics.hpp"

namespace th5w {
struct PracticeTests {
 static void checkCoopBomb(CGlobalVariableAndStatistics& v) {
    v.m_playChara=v.m_playShotType=v.m_playStage=0;
    v.m_playDifficulty=1;
    v.m_bPracticeMode=v.m_bReplayMode=false;
    for (int count:{2,3}) for (int bomber=0;bomber<count;++bomber) for (bool respawn:{false,true}) {
        CStage::localPlayers=count;
        v.OnBeginGame();
        v.m_randomSeed[0]=318;
        auto s=std::make_unique<CStage>();
        s->Initialize();
        s->m_bLogo=false;
        const int other=(bomber+1)%count;
        auto* p=s->Player(other);
        p->SetPower(64);
        p->m_invulnerableTimeLeft=0;
        p->m_bMiss=!respawn;
        p->m_nextLifeComeTimeLeft=respawn?1:0;
        for(int t=0;t<=39;++t) {
            CStage::localInput[bomber]=t==0?16:0;
            s->StepFrame(CStage::localInput[0]);
            assert(s->Bombs(bomber)==2);
            assert(s->m_pEnemyBullet->GetClearBulletTimeLeft()==191-t);
            assert(p->m_nextLifeComeTimeLeft==0 && p->m_invulnerableTimeLeft==255-t);
        }
        assert(s->Lives(other)==(respawn?2:3) && p->GetPower()==64);
        assert(s->m_nMiss==0 && s->m_playerPerformance==16);
        v.m_replay.CloseStage();
    }
    // All seats press X. Only valid deathbombs spend stock, with a single field effect.
    for(int count:{2,3}) for(int victims=1;victims<(1<<count);++victims) {
        CStage::localPlayers=count;
        v.OnBeginGame();
        auto s=std::make_unique<CStage>();
        s->Initialize();
        for(int i=0;i<count;++i) if(victims&(1<<i)) {
            auto* p=s->Player(i);
            p->m_nextLifeComeTimeLeft=33;
            p->m_cannotControlTimeLeft=65;
            s->SetInputAge(i,3);
        }
        for(int t=0;t<3;++t) s->StepFrame(0);
        for(int i=0;i<count;++i) CStage::localInput[i]=16;
        s->StepFrame(16);
        assert(s->m_nBomb==1 && (victims&(1<<s->m_bomber->m_seat)));
        for(int i=0;i<count;++i) {
            CStage::localInput[i]=0;
            assert(s->Bombs(i)==((victims&(1<<i))?2:3));
            assert(!s->Player(i)->m_nextLifeComeTimeLeft && !s->Player(i)->m_cannotControlTimeLeft);
        }
        assert(!s->m_nMiss);
        v.m_replay.CloseStage();
    }
    // During catch-up P1's sample is too late, P2's is still on time.
    CStage::localPlayers=2;
    v.OnBeginGame();
    auto s=std::make_unique<CStage>();
    s->Initialize();
    for(int i:{0,1}) {
        s->Player(i)->m_nextLifeComeTimeLeft=33;
        s->SetInputAge(i,3);
    }
    for(int t=0;t<3;++t) s->StepFrame(0);
    s->SetInputAge(0,2);
    CStage::localInput[1]=16;
    s->StepFrame(16);
    CStage::localInput[1]=0;
    assert(s->Player(0)->m_nextLifeComeTimeLeft==32 && s->Bombs(0)==3);
    assert(s->Player(1)->m_nextLifeComeTimeLeft==0 && s->Bombs(1)==2);
    v.m_replay.CloseStage();
    CStage::localPlayers=1;
 }
 static void checkCombat(CGlobalVariableAndStatistics& v) {
    auto begin=[&](int seats,int stage=0,int rank=1,int chara=1) {
        CStage::localPlayers=seats;
        v.m_playStage=stage;
        v.m_playDifficulty=rank;
        v.m_playChara=chara;
        v.m_playShotType=0;
        v.OnBeginGame();
        v.m_randomSeed[stage]=stage==5?320:318;
        auto s=std::make_unique<CStage>();
        s->Initialize();
        s->m_bLogo=false;
        return s;
    };
    for(int seats:{1,2,3}) for(bool impact:{false,true}) {
        auto s=begin(seats);
        auto* p=s->Player(0);
        auto* shots=s->m_pCharaBullet;
        p->m_invulnerableTimeLeft=0;
        if(impact) {
            p->SetPower(128);
            shots->m_laserTime=191;
            p->m_bMiss=true;
        } else {
            p->m_nextLifeComeTimeLeft=33;
            p->m_cannotControlTimeLeft=65;
        }
        const auto x=p->GetCurX();
        const int stock=s->Bombs(0);
        s->m_curFrame=0;
        s->StepFrame(8|32|16);
        assert(s->Bombs(0)==stock-1 && !p->m_nextLifeComeTimeLeft);
        assert(p->GetCurX()==x && !p->m_charaShootTimer);
        if(impact) {
            assert(shots->m_laserTime==32);
            assert(s->GetDamageFromChara(x,1000,1024,64,false)==0);
        }
        v.m_replay.CloseStage();
    }
    for(int seats:{1,2,3}) {
        auto s=begin(seats,0,3);
        int live=seats==1?0:1;
        for(int i=0;i<seats;i++) if(i!=live)s->Lives(i)=0;
        s->Player(live)->DropBomb();
        s->m_curFrame=1524;
        for(int j=0;j<13;j++)assert(s->GetDamageFromChara(100,100,8,8,false)==5);
        for(int i=0;i<seats;i++)assert(s->PlayerDamage(i)==(i==live?65:0));
        assert(s->GetDamageFromChara(100,100,8,8,true)==1);
        v.m_replay.CloseStage();
    }
    {
        auto s=begin(2,5);
        s->Lives(0)=0;s->Lives(1)=1;
        s->m_nLifeOnContinue=5;
        s->m_curNPointItem=64;
        s->m_curNGraze=88;
        s->m_dreamScore=0;
        for(int i:{0,1})s->Player(i)->SetPower(21);
        s->m_pBoss=new CBossStage6;
        s->m_pBoss->m_bSuccessDefeat=true;
        int score=s->m_curScore;
        s->m_pSummary->CaptureSnapshot();
        const auto& snap=s->m_pSummary->m_snapshot;
        assert(!snap.components[4] && snap.bonus==49440 && s->m_curScore-score==49440);
        v.m_replay.CloseStage();
    }
    v.m_playChara=0;
    CStage::initialSpares=3;
    CStage::initialBombs=2;
    {
        auto s=begin(3,0,3,0);
        for(int i=0;i<1524;i++)s->StepFrame(0);
        int score=s->m_curScore;
        auto& e=s->m_pEnemy->m_enemy[12];
        int hp=e.life;
        CStage::localInput[1]=16;
        s->StepFrame(0);
        CStage::localInput[1]=0;
        assert(!s->Alive(0) && s->Alive(1) && !s->Alive(2));
        assert(s->PlayerDamage(0)==0 && s->PlayerDamage(1)==65 && s->PlayerDamage(2)==0);
        assert(hp==32 && e.life==27 && s->m_curScore-score==305);
        v.m_replay.CloseStage();
    }
    CStage::initialSpares=0;
    for(int live:{0,1}) {
        auto s=begin(2,0,1,0);
        for(int i:{0,1})s->Player(i)->m_curX=192*16;
        s->Player(live)->m_invulnerableTimeLeft=10000;
        for(int i=0;i<=5831;i++){
            s->StepFrame(0);
            if(i==5498)assert(s->m_playerPerformance==12);
            if(i==5499)assert(s->m_playerPerformance==13);
        }
        assert(s->Alive(live) && !s->Alive(1-live));
        bool found=false;
        for(const auto& b:s->m_pEnemyBullet->m_bullets)
            if(b.flag==1 && b.age<2 && b.curAngle==102 && b.curSpeed==29)found=true;
        assert(found);
        v.m_replay.CloseStage();
    }
    CStage::initialSpares=2;
    CStage::initialBombs=3;
    unsigned noShot=0;
    for(int shot:{0,1}){
        auto s=begin(3,0,1,0);
        for(int i=0;i<480;i++){
            CStage::localInput[1]=i==478&&shot?32:0;
            s->StepFrame(0);
        }
        int n=0;
        for(auto& b:s->m_seats[1].shots->m_bullets)n+=b.flag==1;
        assert(n==shot);
        if(!shot)noShot=s->CoopHash();
        else assert(noShot!=s->CoopHash());
        v.m_replay.CloseStage();
    }
    CStage::localPlayers=1;
    puts("deathbomb control, laser, single-owner damage and zero-spare clear verified");
 }
 static void checkExtraLock(CGlobalVariableAndStatistics& v) {
    v.m_playStage=6;
    v.m_playDifficulty=4;
    v.OnBeginGame();
    auto s=std::make_unique<CStage>();
    s->Initialize();
    s->m_bLogo=false;
    s->m_curFrame=4000;
    auto* b=new CBossStageEx;
    s->m_pBoss=b;
    b->m_pStage=s.get();
    b->Initialize();
    const auto toggleLock=[](){practice::Toggle(practice::LockTimeout);};
    for(bool gen:{false,true}) {
        b->m_gengetsu=gen;
        b->m_curPhase=2;
        b->m_nModeChange=gen?17:31;
        assert(!b->TimedRage());
        toggleLock();
        assert(s->GetPhaseTimeout(true).cycles==5);
        ++b->m_nModeChange;
        assert(!b->TimedRage());
        toggleLock();
        assert(b->TimedRage());
        b->m_curPhase=gen?8:6;
        b->m_curHP=1000;
        b->m_curPhaseEndHP=0;
        const auto volley=[&](){
            memset(s->m_pEnemyBullet->m_bullets,0,sizeof(s->m_pEnemyBullet->m_bullets));
            b->Step();
            int n=0;
            for(auto& shot:s->m_pEnemyBullet->m_bullets) n+=shot.flag==1;
            return n;
        };
        b->m_curPhaseFrame=gen?3000:2999;
        assert(!b->TimedRage());
        b->m_curPhaseFrame=2999;
        toggleLock();
        assert(s->GetPhaseTimeout(true).frames==(gen?2001:1001));
        b->m_curPhaseFrame=gen?3001:3000;
        assert(volley()==(gen?22:20));
        toggleLock();
        assert(volley()==(gen?32:52));
        for(bool locked:{false,true}) {
            b->m_curPhase=gen?8:6;
            b->m_curHP=1;
            b->m_curImage=128;
            b->m_curPhaseFrame=2999;
            if(locked){toggleLock();s->GetPhaseTimeout(true);}
            b->m_curPhaseFrame=(gen?5000:4000)+(locked?1:-1);
            auto& shot=s->m_pCharaBullet->m_bullets[0];
            shot.inHitSnapshot=true;shot.damage=10;shot.curX=b->m_curX;shot.curY=b->m_curY;
            b->Step();
            assert(b->m_curHP==-9 && b->m_bSuccessDefeat==locked);
            const int score=s->m_curScore;
            for(int i=0;i<32;i++) b->Step();
            assert(bool(s->m_pEnemyBullet->m_noEnemyBullet)==locked);
            assert((s->m_curScore>score)==locked);
            if(locked)toggleLock();
        }
        s->m_pEnemyBullet->m_noEnemyBullet=false;
        s->m_pCharaBullet->m_bullets[0]={};
        b->m_curPhaseFrame=0;
    }
    v.m_replay.CloseStage();
 }
 static void checkFixedMidboss(CGlobalVariableAndStatistics& v) {
    for(int stage:{3,6}) {
        v.m_playStage=stage;
        v.m_playDifficulty=stage==6?4:1;
        v.OnBeginGame();
        auto s=std::make_unique<CStage>();
        s->Initialize();
        s->m_bLogo=false;
        practice::Toggle(practice::LockTimeout);
        const int last=stage==3?7685:7993;
        for(int f=stage==3?2800:5400;f<=last;++f) {
            s->m_curFrame=f;
            s->CheckMidBoss();
            auto* m=s->m_pMidBoss;
            assert(m);
            if(stage==3 && f==5600) assert(m->m_curPhase==0);
            const auto timer=s->GetPhaseTimeout(true);
            const bool retreat=stage==3 && (f==4884 || f==7684);
            const bool nextPhase=stage==6 && (f==5719 || f==7957);
            if(retreat || nextPhase) assert(timer.frames==1);
            const int done=m->Step();
            if(retreat) assert(m->m_curPhase==255);
            if(nextPhase) assert(m->m_curPhase==(f==5719?1:6));
            assert(done==(f==last));
        }
        practice::Toggle(practice::LockTimeout);
        v.m_replay.CloseStage();
    }
 }
 static void checkPracticeWarp(CGlobalVariableAndStatistics& v) {
    // Compare a normal stage start to the first playable tick after a frame warp.
    auto sample=[&](int target, bool warp) {
        v.m_bPracticeMode=true;
        v.m_playStage=4;
        v.m_playDifficulty=1;
        auto& p=v.m_practiceConfig;
        p=practice::Config();
        p.stage=v.m_playStage;
        p.mode=1;
        p.warp=warp?3:0;
        p.frame=target;
        v.OnBeginGame();
        auto stage=std::make_unique<CStage>();
        stage->Initialize();
        stage->m_bLogo=false;
        if (!warp) for(int i=0;i<target;++i) stage->StepFrame(0);
        assert(stage->m_curFrame==target-1);
        unsigned char follow[]={0x0b,1};
        ENEMY enemy{};
        enemy.curX=enemy.curY=1600;
        enemy.pScript=follow;
        stage->m_pEnemy->StepEnemyScript(&enemy);
        stage->StepFrame(0);
        const auto& bg=*stage->m_pBackground;
        v.m_replay.CloseStage();
        return std::array<int,5>{bg.m_stage5StarY[0]>>4,bg.m_stage5StarY[1]>>4,
            bg.m_stage5StarY[2]>>4,bg.m_scrollFraction,int(enemy.curY)-1600};
    };
    for(int target:{0,1,2,5,60}) {
        const auto normal=sample(target,false);
        const auto jumped=sample(target,true);
        assert(normal==jumped);
        if(target==1) {
            assert(normal[0]==328 && normal[1]==48 && normal[2]==198);
            assert(normal[3]==9 && normal[4]>0);
        }
    }
    v.m_practiceConfig=practice::Config();
    v.m_bPracticeMode=false;
    puts("stage 5 frame warp: stars, scroll fraction and enemy movement verified");
 }
 static void test(){
    CGame g; CGame::s_pCurGame=&g; g.m_globalVar.m_playStage=0;
    CStage s;
    {
        CPopupNumber numbers(&s);
        numbers.Step();
        numbers.AddNumber(512,512,100,CPopupNumber::Color::White,true);
        assert(numbers.m_visibleCount==0);
        numbers.Step();
        assert(numbers.m_visibleCount==1 && numbers.m_visibleSlots[0]==0);
        numbers.AddNumber(512,512,100,CPopupNumber::Color::Yellow,false);
        assert(numbers.m_visibleCount==1);
        numbers.Step();
        assert(numbers.m_visibleCount==2 && numbers.m_visibleSlots[1]==200);
        for(int i=0;i<35;++i) numbers.Step();
        assert(numbers.m_visibleCount==1 && numbers.m_visibleSlots[0]==200);
        numbers.Step();
        assert(numbers.m_visibleCount==0);
        CCharaBullet shots(&s);
        auto& shot=shots.m_bullets[0];
        shot.flag=1; shot.imgIdx=28; shot.curX=shot.curY=512;
        shots.ConvertToHitRecord(0);
        for(int i=0;i<=16;++i){
            assert(shot.flag==2+i && shot.imgIdx==40+i/4);
            shots.StepBullets();
        }
        assert(shot.flag==0);
        puts("popup render list and shot hit animation verified");
    }
    s.m_bContinueScr=false;
    s.EnableContinueScreen();
    for(int pass=0;pass<2;pass++) {
        if(pass) {
            s.m_continueScrCurPart=4;
            s.m_continueInputReleased=true;
            s.m_nContinueLimit=s.m_nContinueUsed=0;
            s.StepContinue(32);
            s.m_bContinued=true;
        }
        for(int i=31;i>=0;--i){
            assert(s.m_continueScrCurPart==6*pass && s.m_continueScrTimer==i);
            s.StepContinue(0);
        }
        for(int i=1;i<=36;i++) {
            assert(s.m_continueScrCurPart==1+6*pass && s.m_continueScrTimer==i);
            assert(s.m_curScrFade==(pass?100:50));
            if(i!=36)s.StepContinue(0);
        }
    }
    puts("cover=32, reveal=36 x2 verified");
    unsigned char raw[36]={4,0,32,0,1,0,0,0,1,0,1,1};
    raw[16]=0x40; raw[24]=0xc0;
    CCD2CDGFile cdg(raw,36); unsigned char out[128]{},pal[48]{};
    std::vector<unsigned char> mask;
    assert(cdg.ExtractImage(out,0,pal,&mask));
    assert(mask.size()==32 && mask[0]==2 && mask[1]==0 && out[3]==0 && out[7]==255);
    puts("CD2 clear and OR masks verified");
    original::Frame(true,0);
    original::RenderTiming(true);
    assert(original::Stats().slowFrames==1);
    original::RenderTiming(true);
    assert(original::Stats().slowFrames==1);
    puts("slow frame counted once");
    g.Run();
    assert(g.m_pCurScheme);
    auto &v=g.m_globalVar;
    checkPracticeWarp(v);
    checkCoopBomb(v);
    checkCombat(v);
    checkExtraLock(v);
    checkFixedMidboss(v);
    v.m_playStage=3;
    v.m_playChara=v.m_playShotType=0;
    v.m_playDifficulty=1;
    v.OnBeginGame();
    CStage real;
    real.Initialize();
    ENEMY e{};
    unsigned char loop[769]{};
    for(int i=0;i<768;i+=3){loop[i]=0x81;loop[i+2]=255;}
    e.pScript=e.pScriptBase=loop;
    e.flag=1;
    real.m_pEnemy->StepEnemyScript(&e);
    assert(e.flag==2 && e.pScript==loop+768);
    puts("65536 finite loop instructions, same tick");
    {
        auto& enemies=*real.m_pEnemy;
        auto& actor=enemies.m_enemy[0];
        actor.flag=1; actor.age=4; actor.nImage=4; actor.imgChangeInterval=4;
        actor.imgIdx=4; actor.curX=actor.curY=actor.lastY=64*16;
        actor.hitThisFrame=true;
        enemies.PrepareRender();
        assert(enemies.m_visibleCount==1 && !actor.hitThisFrame);
        for(int redraw=0;redraw<127;++redraw) {
            enemies.Draw();
            assert(actor.animCurCel==1 && enemies.m_visible[0].image==5 && enemies.m_visible[0].flash);
        }
        actor.age=5;
        enemies.PrepareRender();
        assert(actor.animCurCel==1 && !enemies.m_visible[0].flash);
        actor.age=8; actor.curX=-16*16; actor.hitThisFrame=true;
        enemies.PrepareRender();
        assert(!enemies.m_visibleCount && actor.animCurCel==2 && actor.hitThisFrame);
        actor.lastY=-16*16; actor.curX=64*16;
        enemies.PrepareRender();
        assert(!enemies.m_visibleCount && actor.animCurCel==2 && actor.hitThisFrame);
        actor=ENEMY{};
        puts("enemy animation and hit flash stable across 127 redraws");
    }
    {
        CBossStage4 duel;
        duel.m_pStage=&real;
        duel.m_reimu=true;
        duel.m_rank=1;
        duel.m_shotX=duel.m_curX=192*16;
        duel.m_shotY=duel.m_curY=80*16;
        auto& bullets=*real.m_pEnemyBullet;
        bullets.SharedTemplate().bulletImg=61;
        duel.m_curPhase=6;
        duel.m_curMode=1;
        duel.m_curPhaseFrame=46;
        duel.ReimuAttack();
        assert(bullets.TemplatePatnum()==61 && bullets.TemplateAngle()==duel.m_angle);
        duel.m_curPhase=9;
        duel.m_speed=32;
        duel.m_curPhaseFrame=48;
        duel.ReimuAttack();
        assert(bullets.TemplateAngle()==208);
        int count=0;
        for(const auto& b:bullets.m_bullets) if(b.flag==1) {
            assert(b.dieStageAndMoveType==1);
            ++count;
        }
        assert(count==5*8);
        bullets.Initialize();
        puts("stage 4 pellet template and five fixed-speed amulet stacks verified");
    }
    auto& res=*real.m_pStageRes;
    {
        const bool saved=v.m_options.reduceFlashes;
        const auto sample=[&](int tone,bool reduced){
            v.m_options.reduceFlashes=reduced;
            web::graphics::BeginFrame();
            glClearColor(0,.4f,1,1);
            glClear(GL_COLOR_BUFFER_BIT);
            res.ApplyBombPaletteTone(tone);
            web::graphics::Flush();
            std::array<unsigned char,4> rgba{};
            glReadPixels(100,200,1,1,GL_RGBA,GL_UNSIGNED_BYTE,rgba.data());
            return rgba;
        };
        const auto base=sample(100,false);
        assert(sample(100,true)==base);
        for(int tone:{150,196,200}){
            const auto normal=sample(tone,false),reduced=sample(tone,true);
            for(int i=0;i<3;++i){
                if(tone==200)assert(normal[i]==255);
                assert(std::abs(2*reduced[i]-normal[i]-base[i])<=1);
            }
        }
        v.m_options.reduceFlashes=saved;
        puts("white flash blends with the original playfield at half opacity");
    }
    {
        auto& sparks=*real.m_pSparkEffect;
        auto& shots=*real.m_pCharaBullet;
        const auto saved=v.m_options.reduceFlashes;
        res.m_palette[36]=255;
        res.m_palette[37]=res.m_palette[38]=0;
        sparks.AddEffect(40*16,80*16,32,1,false);
        sparks.AddEffect(80*16,80*16,64,1,false);
        sparks.AddEffect(160*16,80*16,128,1,true);
        shots.m_originalHitCounter=0;
        auto* shot=shots.Allocate(120*16,80*16,28,8);
        shot->inHitSnapshot=true;
        assert(shots.GetDamage(120*16,80*16,128,128,true)==8);
        const auto check=[&](int x,bool translucent){
            unsigned char pixels[8*8*4];
            glReadPixels(real.m_playAreaUpperLeftX+x-4,480-real.m_playAreaUpperLeftY-84,8,8,GL_RGBA,GL_UNSIGNED_BYTE,pixels);
            int count=0;
            for(int i=0;i<8*8*4;i+=4)if(pixels[i]){
                ++count;
                assert(std::abs(int(pixels[i])-(translucent?128:255))<=1);
                assert(std::abs(int(pixels[i+2])-(translucent?128:0))<=1);
            }
            assert(count>0);
        };
        for(bool reduced:{false,true}){
            v.m_options.reduceFlashes=reduced;
            web::graphics::BeginFrame();
            glClearColor(0,0,1,1);glClear(GL_COLOR_BUFFER_BIT);
            sparks.Draw();
            web::graphics::Flush();
            check(40,reduced);
            check(80,reduced);
            check(120,reduced);
            check(160,reduced);
        }
        const auto render=[&](bool reduced,auto draw){
            v.m_options.reduceFlashes=reduced;
            web::graphics::BeginFrame();
            glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);
            draw();
            web::graphics::Flush();
            std::array<unsigned char,32*32*4> pixels{};
            glReadPixels(real.m_playAreaUpperLeftX+104,480-real.m_playAreaUpperLeftY-96,
                         32,32,GL_RGBA,GL_UNSIGNED_BYTE,pixels.data());
            return pixels;
        };
        const auto empty=render(false,[]{});
        const auto impact=[&]{shots.DrawBullets();};
        const auto hit=render(false,impact);
        assert(hit!=empty && hit==render(true,impact));
        auto& player=*real.m_pChara;
        const auto oldX=player.m_curX,oldY=player.m_curY;
        const int oldFrame=real.m_curFrame,oldInv=player.m_invulnerableTimeLeft;
        player.m_curX=120*16;player.m_curY=80*16;
        player.m_invulnerableTimeLeft=30;
        const auto drawPlayer=[&]{player.Draw();};
        real.m_curFrame=4;
        const auto white=render(false,drawPlayer);
        assert(white!=empty && white==render(true,drawPlayer));
        real.m_curFrame=5;
        const auto normal=render(false,drawPlayer);
        assert(normal!=empty && normal!=white && normal==render(true,drawPlayer));
        player.m_curX=oldX;player.m_curY=oldY;
        player.m_invulnerableTimeLeft=oldInv;real.m_curFrame=oldFrame;
        v.m_options.reduceFlashes=saved;
        puts("all sparks blend at 50%; impact and invulnerability frames unchanged");
    }
    {
        CBossStage1 orange;
        const int stage=v.m_playStage;
        const bool logo=real.m_bLogo;
        auto* originalBoss=real.m_pBoss;
        real.m_bLogo=false;v.m_playStage=0;
        real.m_pBoss=&orange;orange.m_pStage=&real;
        orange.m_curPhase=3;orange.m_curHP=1350;orange.m_lastDrawnHP=56;
        const auto bar=real.GetBossBarData();
        assert(bar.present && bar.index==1 && bar.count==3 && bar.end==450);
        for(bool detailed:{false,true}){
            web::graphics::BeginFrame();
            glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);
            real.DrawEnemyInfo(bar,detailed);
            web::graphics::Flush();
            const int width=detailed?160:128;
            unsigned char row[160*4];
            glReadPixels(detailed?432:448,479-(detailed?150:168)-29,width,1,GL_RGBA,GL_UNSIGNED_BYTE,row);
            for(int i=0;i<width;++i){
                const bool tick=i==450*width/3050 || i==1950*width/3050;
                assert((row[i*4] || row[i*4+1] || row[i*4+2])==tick);
            }
        }
        real.m_pBoss=originalBoss;real.m_bLogo=logo;v.m_playStage=stage;
        puts("stage 1 HUD and Tab show only the two phase boundaries");
    }
    auto sprite=res.m_patternArray.LoadedImage(128);
    assert(sprite && !sprite->GetDataPointer() && !sprite->m_planeBits.empty());
    web::graphics::BeginFrame();
    for(int i=0;i<16;i++){
      res.m_palette[i*3]=(i&2)?255:0;
      res.m_palette[i*3+1]=(i&4)?255:0;
      res.m_palette[i*3+2]=(i&1)?255:0;
    }
    const auto pixel=[&](int x,int y,int r,int b){
      web::graphics::Flush();
      unsigned char rgb[4]{};
      glReadPixels(x,479-y,1,1,GL_RGBA,GL_UNSIGNED_BYTE,rgb);
      printf("pixel %d %d = %d %d %d\n",x,y,rgb[0],rgb[1],rgb[2]);
      assert(rgb[0]==r && rgb[1]==0 && rgb[2]==b);
    };
    {
        // Reversed endpoints, clipping at x=0 and a half-pixel DDA step.
        const unsigned char red[]={255,0,0};
        const int ox=real.m_playAreaUpperLeftX,oy=real.m_playAreaUpperLeftY;
        glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);
        res.DrawGrcgLine(4,16,-4,12,red);
        pixel(ox,oy+14,255,0);
        pixel(ox+1,oy+14,0,0);
        pixel(ox+1,oy+15,255,0);
        pixel(ox+4,oy+16,255,0);
    }
    glClearColor(0,0,1,1);glClear(GL_COLOR_BUFFER_BIT);
    auto* img=C2DImage::Create2DImage(32,1);
    memcpy(img->GetDataPointer(),out,128);
    img->m_planeBits=mask;
    img->UploadToTexture();
    res.DrawDialogueFace(img,96,128);
    pixel(96,128,255,255);
    pixel(98,128,0,255);
    // Red plane preserves blue. Equal DAC colors prefer the original backdrop index.
    img->m_planeBits.assign(32,15);
    res.DrawStageObjectImagePlaneOR(img,80*16,90*16,2);
    pixel(real.m_playAreaUpperLeftX+80,real.m_playAreaUpperLeftY+90,255,255);
    glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);
    res.m_palette[6]=0;
    std::vector<unsigned char> backdrop(384*368,2);
    res.DrawStageObjectImagePlaneOR(img,80*16,90*16,9,backdrop.data());
    pixel(real.m_playAreaUpperLeftX+80,real.m_playAreaUpperLeftY+90,255,255);
    img->Destroy();
    CDialogue& dlg=*real.m_pDialogue;
    dlg.m_bRunning=true;
    dlg.m_dialogBGFadeTimer=36;
    auto* stamp=C2DImage::Create2DImage(32,16);
    memset(stamp->GetDataPointer(),255,32*16*4);
    stamp->UploadToTexture();
    dlg.m_layerOps.push_back({CDialogue::LayerOp::Blit,-1,144,260,stamp});
    unsigned char script[]="\\=255";
    dlg.m_pScript=script; dlg.m_scriptEnd=script+5;
    dlg.m_activeChara=0;
    dlg.StepScript(false);
    glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);
    dlg.DrawGraphics();
    pixel(150,304,0,0);
    unsigned char c[4]{};
    glReadPixels(166,479-304,1,1,GL_RGBA,GL_UNSIGNED_BYTE,c);
    assert(c[0]==255 && c[1]==255 && c[2]==255);
    dlg.m_layerOps.clear();
    stamp->Destroy();
    puts("partial 128x128 erase verified");
    real.ResetSound();
    real.RequestSound(3);
    real.m_sePendingPostPresent=true;
    assert(real.m_seFrame==0);
    real.PostPresent(); real.PostPresent();
    assert(real.m_seFrame==1);
    for(int i=0;i<128;i++) {
        assert(original::TramBlinkVisible()==(((i+2)&127)<96));
        original::RenderTiming(false);
    }
    puts("sound commit once and shared blink period verified");
    constexpr double scanMs=1000.0*848*440/21052600;
    for(int scan : {0,31,32,63,95,96,127,128,159,160,1450,11228,11315}) {
        original::SampleDisplayTime((scan+0.5)*scanMs);
        assert(original::TramBlinkVisible()==((scan%128)>=32));
    }
    puts("master GDC blink across refresh boundaries and skipped scans verified");
    dlg.m_activeChara=1;
    unsigned char script2[]="\\=4";
    dlg.m_pScript=script2; dlg.m_scriptEnd=script2+3;
    dlg.StepScript(false);
    assert(dlg.m_face[1]==12);
    puts("extended portrait slot verified");
    dlg.m_bRunning=false;
    CTitleScreen t; t.m_fade=100; t.m_introFrame=1000;
    t.m_idleFrame=640;
    th05_key(40,1); t.Step(); th05_key(40,0);
    assert(t.m_quitCode==TITLESCREEN_END_DEMO);
    CTitleScreen t2; t2.m_fade=100; t2.m_introFrame=1000;
    unsigned seed=v.m_titleRandSeed;
    th05_key(90,1); t2.Step(); th05_key(90,0);
    assert(t2.m_quitCode==TITLESCREEN_END_START_GAME && v.m_titleRandSeed==seed);
    CSelectCharaScreen select; select.m_fade=100;
    th05_key(39,1); th05_key(90,1); select.Step();
    th05_key(39,0); th05_key(90,0);
    assert(!select.m_chooseShot && select.m_chara==1);
    select.Step();assert(!select.m_chooseShot);
    select.Step();assert(select.m_chooseShot);
    puts("idle, start seed and simultaneous direction+confirm verified");
    CMusicRoom::BeginOP();
    unsigned state=1;
    bool recreate=false;
    for(auto& row:v.m_scoreSegmentValid) for(bool valid:row) recreate |= !valid;
    if(recreate) for(int i=0;i<20;++i) state=state*0x015A4E35u+1;
    assert(CMusicRoom::Random()==(((state*0x015A4E35u+1)>>16)&32767));
    v.m_playStage=5;v.m_nContinueUsed=0;
    original::EndStage(5,0,false,true);
    CScheme* next=nullptr;int id=0;
    assert(CSchemeSwitcher::SwitchScheme(&next,&id,11,1) && id!=12);delete next;
    original::EndStage(5,0,true,false);
    assert(CSchemeSwitcher::SwitchScheme(&next,&id,11,1) && id==12);delete next;
    puts("OP RNG and ending verdict branches verified");
    real.SetQuitPaletteBlackOut(STAGE_END_ALL_MISSED,16,0);
    for(int i=1;i<=272;++i) {
        assert(real.StepFrame(0)==0);
        assert(real.m_curScrFade==100-6*((i-1)/16));
    }
    assert(real.StepFrame(0)==STAGE_END_ALL_MISSED);
    puts("black out alignment + 17 x 16 verified");
    CMusicRoom room;
    assert(room.Initialize());
    th05_key(90,1);
    for(int i=0;i<=8;i++) {
        room.Step();
        th05_key(90,0);
        assert(room.m_commentFadeStep==i);
        room.Draw();
        web::graphics::Flush();
    }
    puts("music room four mask steps verified");
    CBossStage6 boss;
    boss.m_pStage=&real;
    boss.Initialize();
    boss.m_curPhase=2;
    boss.m_bgState=1;
    boss.m_bgClock=15;
    boss.StepBackgroundPreActor();
    assert(res.m_palette[0]==15 && res.m_palette[2]==15);
    boss.m_curPhase=17;
    boss.m_curPhaseFrame=31;
    boss.Step();
    assert(boss.m_curPhase==0xfe && real.m_bHomingEnemyExist);
    boss.Step();
    assert(!real.m_bHomingEnemyExist);
    puts("palette slot zero and final homing target verified");
    puts("real uploaded BFNT alpha retained, CD2 1 OR 2 = 3");
    {
        CBossStage2 kurumi;
        CBossStage3 elly;
        const auto checkDefeat=[&](CBoss& target,int phase) {
            target.m_pStage=&real;
            target.Initialize();
            for(bool hit:{false,true}) {
                target.m_curPhase=phase;
                target.m_curPhaseFrame=0;
                target.m_bHitThisFrame=hit;
                for(int i=1;i<32;++i) {
                    target.Step();
                    assert(target.m_curPhaseFrame==i && target.m_bHitThisFrame==hit);
                }
            }
        };
        checkDefeat(kurumi,6);
        checkDefeat(elly,4);
        puts("Kurumi and Elly retain the final hit or timeout through defeat");
    }
    {
        // scoreupd.asm enqueues high score first, then the 3M extend.
        auto& popup=*real.m_pFloatingText;
        real.m_extendsGained=0;
        real.m_hiscorePopupShown=false;
        real.m_drawScore=299999;
        real.m_curScore=real.m_drawHighScore=300000;
        real.m_nCurLife=3;
        real.StepScore();
        assert(real.m_hiscorePopupShown && real.m_drawScore==300000);
        assert(real.m_nCurLife==4 && real.m_extendsGained==1);
        assert(real.m_pEnemyBullet->GetClearBulletTimeLeft()>=20);
        for(int i=0;i<128;++i) {
            if(i==40) popup.SetTextType(FLOATING_TEXT_BONUS,100);
            if(i==50 || i==110) popup.SetTextType(FLOATING_TEXT_EXTEND);
            popup.Step();
            assert(popup.m_popup==FLOATING_TEXT_EXTEND && popup.m_popupFrame==i);
        }
        popup.Step();
        assert(popup.m_popup==FLOATING_TEXT_NONE);
        popup.SetTextType(FLOATING_TEXT_BONUS,100);
        popup.Step();
        popup.SetTextType(FLOATING_TEXT_BONUS,200);
        popup.Step();
        assert(popup.m_popupNumber==200 && popup.m_popupFrame==1);
        popup.SetTextType(FLOATING_TEXT_FULLPOWER);
        for(int i=2;i<64;++i) {
            popup.Step();
            assert(popup.m_popup==FLOATING_TEXT_BONUS);
        }
        popup.Step();
        assert(popup.m_popup==FLOATING_TEXT_FULLPOWER && !popup.m_popupFrame);
        puts("same-frame score extend, popup replacement and expiry verified");
    }
    {
        // Stage 2 retail #7030: scripted Kurumi is still an enemy, not the boss.
        v.m_playStage=1; v.m_playChara=v.m_playShotType=0; v.m_playDifficulty=3;
        v.OnBeginGame();
        auto scene=std::make_unique<CStage>();
        scene->Initialize();
        scene->m_bLogo=false; scene->m_bCanPause=true; scene->m_curFrame=7030;
        auto& enemies=*scene->m_pEnemy;
        auto& actor=enemies.m_enemy[0];
        actor.flag=1; actor.age=200; actor.nImage=4; actor.imgChangeInterval=8;
        actor.imgIdx=146; actor.curX=176*16; actor.curY=actor.lastY=61*16;
        enemies.PrepareRender();
        const auto redraw=[&](){
            for(int i=0;i<33;++i){
                scene->StepFrame(0);
                scene->Draw();
                assert(scene->m_curFrame==7030 && actor.age==200 && actor.animCurCel==1);
                assert(enemies.m_visibleCount==1 && enemies.m_visible[0].image==147);
            }
        };
        assert(scene->Pause());
        redraw();
        scene->StepFrame(0x20); scene->StepFrame(0);
        assert(!scene->m_bPaused);
        scene->m_pDialogue->Run();
        assert(scene->BrowserDialogue());
        redraw();
        assert(scene->BrowserDialogue());
        puts("stage 2 Kurumi stable across pause and dialogue redraws");
    }
    {
        v.m_replay.CloseStage();
        v.m_bPracticeMode=v.m_bReplayMode=false;
        v.m_playStage=0;
        v.OnBeginGame();
        auto scene=std::make_unique<CStage>();
        scene->Initialize();
        scene->m_bLogo=false;
        const auto key=[&](int input){scene->StepFrame(input);scene->StepFrame(0);};
        key(0x1000);
        key(1);
        assert(scene->m_pauseCursorPos==3);
        key(1);
        key(32);
        assert(scene->m_bPaused && !scene->m_bQuit);
        key(16);
        assert(!scene->m_bPaused && !scene->m_bInCharaBomb);
        scene->StepFrame(0);
        const auto frames=v.m_replay.m_keyState[0].size();
        key(0x1000);
        key(2);key(2);
        key(0x2000);
        assert(scene->StepFrame(0)==STAGE_END_SAVE_EXIT);
        assert(v.m_replay.HasRecordedStage() && v.m_replay.m_keyState[0].size()==frames);
        assert(v.CanSaveReplay() && v.m_replay.SaveFile("eligible.rpy"));
        CReplay recorded;
        assert(recorded.LoadFile("eligible.rpy"));
        scene->CommitContinueAccept();
        assert(!scene->CanSavePausedRun() && !v.m_replay.SaveFile("eligible.rpy"));
        assert(recorded.LoadFile("eligible.rpy"));
        std::remove("eligible.rpy");
        puts("pause wrap, empty replay, cancel and partial recording verified");
    }
    {
        v.OnBeginGame();
        assert(v.CanSaveReplay());
        practice::Toggle(practice::Invincible);
        assert(!v.CanSaveReplay());
        v.OnBeginGame();
        assert(!v.CanSaveReplay());
        practice::Toggle(practice::Invincible);
        assert(!v.CanSaveReplay());
        v.OnBeginGame();
        assert(v.CanSaveReplay());
        puts("continue and cheats disable replay saving until a clean restart");
    }
    {
        v.m_playStage=1;
        for(bool practiceRun:{false,true}){
            v.m_bPracticeMode=practiceRun;
            v.m_bReplayMode=false;
            v.OnBeginGame();
            v.m_curDream=5; // Previous stage's final value or a practice preset.
            const int expected=practiceRun?5:0;
            {
                auto stage=std::make_unique<CStage>();
                stage->Initialize();
                assert(stage->GetDream()==expected && stage->GetDreamScore()==(practiceRun?800:0));
                assert(v.m_replay.m_curDream[1]==expected);
                v.m_replay.PutNextdata(0);
                v.m_replay.CloseStage();
            }
            // Older recordings captured Dream before the stage reset.
            v.m_replay.m_curDream[1]=5;
            v.m_bReplayMode=true;
            v.OnBeginGame();
            auto replay=std::make_unique<CStage>();
            replay->Initialize();
            assert(!replay->m_bQuit && replay->GetDream()==expected);
            assert(replay->GetDreamScore()==(practiceRun?800:0));
            v.m_replay.CloseStage();
        }
        v.m_bReplayMode=false;
        v.m_playStage=0;
        puts("stage 2 story and legacy replay reset Dream; practice preserves its preset");
    }
    for(int mode=0;mode<4;++mode){
        v.m_bPracticeMode=true;
        v.OnBeginGame();
        auto scene=std::make_unique<CStage>();
        scene->Initialize();
        auto& player=*scene->m_pChara;
        const int lives=scene->m_nCurLife;
        assert(practice::HitCount()==0);
        if(mode==2)practice::Toggle(practice::AutoBomb);
        if(mode==3)practice::Toggle(practice::Invincible);
        player.m_invulnerableTimeLeft=2;
        player.m_bMiss=true;
        player.Step();
        assert(practice::HitCount()==0);
        player.m_bMiss=true;
        player.Step();
        assert(practice::HitCount()==1 && original::Stats().misses==0);
        if(mode==1)player.m_keys=16;
        player.m_bMiss=true;
        player.Step();
        player.m_keys=0;
        for(int i=0;i<40;++i)player.Step();
        assert(practice::HitCount()==1 && original::Stats().misses==(mode==0));
        assert(scene->m_nCurLife==lives-(mode==0));
        assert(original::Stats().bombs==(mode==1||mode==2));
        if(mode==2)practice::Toggle(practice::AutoBomb);
        if(mode==3)practice::Toggle(practice::Invincible);
        v.m_replay.CloseStage();
    }
    puts("practice hit count: death, deathbomb, auto bomb and invincibility verified");

 }
};
}
int RunRound2Tests(){th5w::PracticeTests::test();return 0;}
