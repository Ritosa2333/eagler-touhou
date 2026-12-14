// Player damage-area pool: 0044f410 / 0044d540 / 004515b0.
// Included after the collision geometry helpers in EnemyCombat.hpp.
#pragma once
struct DamageArea {GameClock lifeClock;int flags=0,life=0,previousLife=-1,damage=0,totalDamage=0,damageLimit=9999999,interval=1,lastHitEnemy=0;float x=0,y=0,radius=0,radiusGrowth=0;};
static std::array<DamageArea,256> damageAreas;
static int nextDamageArea=0;
static void resetDamageAreas(){for(auto&a:damageAreas)a=DamageArea{};nextDamageArea=0;}
static void skillCreateDamageCircle(float x,float y,float radius,float radiusGrowth,int life,int damage,int flags){
 for(int k=0;k<256;k++){if(nextDamageArea>=256)nextDamageArea=0;auto&a=damageAreas[nextDamageArea];if(!(a.flags&1)){a=DamageArea{};a.flags=3|flags;a.x=x;a.y=y;a.radius=radius;a.radiusGrowth=radiusGrowth;a.lifeClock.set(float(life));a.life=life;a.previousLife=life-1;a.damage=damage;return;}++nextDamageArea;}
}
static void updateDamageAreas(){for(auto&a:damageAreas)if(a.flags&1){a.x=std::floor(a.x*100.f)/100.f;a.y=std::floor(a.y*100.f)/100.f;a.radius+=a.radiusGrowth;a.lastHitEnemy=0;a.lifeClock.step(-nativeTimerDelta());a.previousLife=a.lifeClock.previous;a.life=a.lifeClock.current;if(a.life<1)a.flags&=~1;}}
static int damageAreasHit(Enemy&e){int damage=0;for(auto&a:damageAreas){if(!(a.flags&1)||!((a.life!=a.previousLife&&a.life%a.interval==0)||a.interval<2))continue;
 float dx=e.x+e.rx-a.x,dy=e.y+e.ry-a.y;bool hit=(e.flags&0x1000)?nativeRectangleCircle(dx,dy,e.hurt[0],e.hurt[1],e.rotation,a.radius):dx*dx+dy*dy<=(a.radius+e.hurt[0]*.5f)*(a.radius+e.hurt[0]*.5f);
 if(!hit||(e.id&&a.lastHitEnemy==e.id))continue;if(e.id)a.lastHitEnemy=e.id;damage+=a.damage;a.totalDamage+=a.damage;e.lastHitX=a.x;e.lastHitY=a.y;if(a.damageLimit<9999999&&a.totalDamage>=a.damageLimit){a.flags&=~1;a.damage=0;}
 }return damage;}
