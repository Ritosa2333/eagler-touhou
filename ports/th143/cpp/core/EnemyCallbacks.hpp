// EXE callback table 004c46cc; entries 00429ab0..0042a350.
#pragma once
static void enemyCallback(int id){auto&e=enemy();switch(id){
 case 0:break;
 case 1:{float left=e.floats[0]+status.bx,right=e.floats[1]+status.bx,top=e.floats[2]+status.by,bottom=e.floats[3]+status.by;
  for(auto&b:bullets)if(b.alive){float x=b.x-b.vx*2,y=b.y-b.vy*2;if(x<left-8||x>right+8||y<top-8||y>bottom+8)continue;bool hit=false;
   if(b.x<left&&x>=left){b.x=2*left-b.x;b.angle=normalizeAngle(-pi-b.angle);hit=true;}
   if(b.x>right&&x<=right){b.x=2*right-b.x;b.angle=normalizeAngle(-pi-b.angle);hit=true;}
   if(b.y<top&&y>=top){b.y=2*top-b.y;b.angle=normalizeAngle(-b.angle);hit=true;}
   if(b.y>bottom&&y<=bottom){b.y=2*bottom-b.y;b.angle=normalizeAngle(-b.angle);hit=true;}
   if(hit)bulletVelocity(b,b.speed);
  }break;}
 case 2:for(auto&b:bullets)if(b.alive&&!b.callbackTag){float x=e.floats[1]-b.x,y=e.floats[2]-b.y;if(x*x+y*y<=e.floats[0]*e.floats[0]){b.transform=8;b.transformFlags=0;b.actions.clear();b.callbackTag=1;bulletVelocity(b,b.speed);}}break;
 // 00429ec0 / 00429f90 walk BulletMgr+80 head first, including linked
 // cancellation animations. Random targets must follow newest-first order;
 // reversing assignment preserves the RNG count but changes every trajectory.
 case 3:case 4:for(auto it=bullets.rbegin();it!=bullets.rend();++it){auto&b=*it;auto&t=b.transforms[1];t.async=1;t.p[0]=60;t.f[1]=-99999;t.kind=0x200000;t.f[0]=float(random32())*(1.f/4294967296.f)+.2f;if(id==4){auto&u=b.transforms[2];u.async=1;u.p[0]=60;u.f[0]=0;u.f[1]=(float(random32())*(2.f/4294967296.f)-1)*.010471975430846214f;u.kind=8;}}break;
 // 0042a0b0 uses the current time scale after ECL547, with float32 division then multiplication.
 case 5:e.floats[2]-=((1.f-e.floats[1])/20.f)*gameTimeScale;if(bossAnims[0]>=0)vms[bossAnims[0]].sx=vms[bossAnims[0]].sy=e.floats[2];break;
 case 6:{float x=status.px,y=status.py;status.px=std::trunc(status.bx*128)/128;status.py=std::trunc(status.by*128)/128;e.x=e.absoluteX=x;e.y=e.absoluteY=y;status.bx=e.x+e.rx;status.by=e.y+e.ry;create(13,14,320+x,16+y);create(13,15,320+status.px,16+status.py);break;}
 case 7:enemies[primaryEnemy].pendingDamage=e.integers[0];break;
 case 8:for(auto&b:bullets)if(b.alive){b.transform=8;b.transformFlags=0;b.actions.clear();}break;
 default:fail(30000+id);break;
}}
static void updateEnemyCallbacks(){saveEnemy();for(int n=0;n<int(enemies.size());n++)if(enemies[n].alive&&enemies[n].callback){useEnemy(n);EnemyTimeScope localTime(enemy(),true);enemyCallback(enemy().callback);++enemy().callbackFrame;saveEnemy();}useEnemy(primaryEnemy);}
