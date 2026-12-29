// A PC-98 trace supplies the random ring without enabling demo input or changing
// combat rules. Only the call to the game's own Random reads from the demo ring.
namespace th5w::original {
extern "C" int realRandom();
extern "C" int traceRandom(){
 if(!auditRandom)return realRandom();
 auto& demo=Demo();
 const bool wasActive=demo.active;
 demo.active=true;
 const int value=realRandom();
 demo.active=wasActive;
 return value;
}

// Record successful insertions, including shots that disappear later in the tick.
template<class Lane,class Free,class Emit>
void observe(Lane& lane,Free free,Emit emit,int kind,float speed){
 if(!auditRandom){emit();return;}
 const auto slot=std::find_if(std::begin(lane),std::end(lane),free);
 emit();
 if(slot!=std::end(lane)&&!free(*slot))AuditSpecialShot(kind,int(speed));
}
constexpr auto freeShot=[](const auto& shot){return !shot.flag;};
extern "C" {
 void realFixed(CLaser*,int,float,float,float*,float,float,int,int);
 void traceFixed(CLaser* laser,int index,float x,float y,float* color,float width,float angle,int age,int shootAge){
  const bool empty=laser->GetMode(index)==LASER_MODE_NONE;
  realFixed(laser,index,x,y,color,width,angle,age,shootAge);
  if(empty&&laser->GetMode(index)!=LASER_MODE_NONE)AuditSpecialShot(0,0);
 }
 void realMoving(CLaser*,float,float,float*,float,int,float);
 void traceMoving(CLaser* laser,float x,float y,float* color,float angle,int age,float speed){
  observe(laser->m_laser,[](const auto& row){return row.mode==LASER_MODE_NONE;},
   [&]{realMoving(laser,x,y,color,angle,age,speed);},0,laser->m_pStage->AdjustSpeedBasedOnPlayerPerformance(speed));
 }
 void realKnife(CKnifeBullet*,float,float,float,float,int);
 void traceKnife(CKnifeBullet* pool,float x,float y,float angle,float speed,int cooldown){
  observe(pool->m_bullet,freeShot,[&]{realKnife(pool,x,y,angle,speed,cooldown);},
   1,pool->m_pStage->AdjustSpeedBasedOnPlayerPerformance(speed));
 }
 void realLarge(CLargeBullet*,float,float,int,float,float,int,bool,ENEMY_SHOOT_INFO*);
 void traceLarge(CLargeBullet* pool,float x,float y,int image,float angle,float speed,int life,bool split,ENEMY_SHOOT_INFO* info){
  observe(pool->m_bullet,freeShot,[&]{realLarge(pool,x,y,image,angle,speed,life,split,info);},
   2,pool->m_pStage->AdjustSpeedBasedOnPlayerPerformance(speed));
 }
 void realShinki(CShinkiBullet*,float,float,int,float,float);
 void traceShinki(CShinkiBullet* pool,float x,float y,int image,float angle,float speed){
  observe(pool->m_bullet,freeShot,[&]{realShinki(pool,x,y,image,angle,speed);},
   3,pool->m_pStage->AdjustSpeedBasedOnPlayerPerformance(speed));
 }
 void realCurve(CCurvingBullet*,float,float,float,float,unsigned char);
 void traceCurve(CCurvingBullet* pool,float x,float y,float angle,float speed,unsigned char color){
  observe(pool->m_bullet,freeShot,[&]{realCurve(pool,x,y,angle,speed,color);},4,speed);
 }
}
}
