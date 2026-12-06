// 004172e0: cancellation awards, using the ECL RNG and ItemMgr serial.
#pragma once
static int spawnItem(int,float,float,float,float);
static bool spellActive();
static int cancelledItemCount=0;
static void cancellationItem(float x,float y,int mode){
 if(!mode||x+32<=-192||x-32>=192||y+32<=0||y-32>=448)return;
 ++cancelledItemCount;
 if(mode==1){float angle=(float(random32())*4.656612873077393e-10f-1.f)*.1745329201221466f-1.5707963705062866f;++enemyDropCount;spawnItem(14,x,y,1.8f,angle);return;}
 if(mode==3){random32();++enemyDropCount;}
 else if(mode==2){if(cancelledItemCount%5==0){if(spellActive())return;++enemyDropCount;}if(spellActive())return;}
 else return;
 random32();++enemyDropCount;
}
