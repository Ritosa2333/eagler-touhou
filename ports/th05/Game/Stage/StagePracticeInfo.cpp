#include "Stage.h"
#include "../Game.h"
#include "../Practice/PracticeHost.h"
#include "Chara/Chara.h"
#include "Boss/BossStage3.h"
#include "Boss/BossStage4.h"

namespace th5w {
void CStage::DrawPracticeInfo(){
 const auto& game=CGame::GVar();
 practice::StageInfo info{};
 info.character=game.m_playChara;
 info.difficulty=game.m_playDifficulty;
 info.stage=game.m_playStage;
 info.frame=m_curFrame;
 info.highScore=m_drawHighScore*10;
 info.score=m_drawScore*10+m_nContinueUsed;
 info.lives=m_nCurLife;
 info.bombs=m_nCurBomb;
 info.power=m_pChara->GetPower();
 info.dream=m_curDream;
 info.points=m_curNPointItem;
 info.totalPoints=m_totalNPointItem;
 info.graze=m_curNGraze;
 info.misses=original::Stats().misses;
 info.bombsUsed=original::Stats().bombs;
 info.bar=GetBossBarData();
 info.timer=PhaseTiming();
 if(info.bar.present){
  if(const auto* twins=dynamic_cast<const CBossStage4*>(m_pBoss)){
   info.twins=true;
   info.maiHP=twins->m_curHP;
   info.yukiHP=twins->m_2curHP;
  }else if(const auto* alice=dynamic_cast<const CBossStage3*>(m_pBoss)){
   for(int i=0;i<2;++i){
    const auto& doll=alice->m_puppet[i];
    if(doll.flag==1)info.dolls[i]={true,doll.life};
   }
  }
 }
 practice::DrawInfo(info);
}
}
