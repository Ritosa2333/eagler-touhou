// Native cancellation: line 0043afb0/0043bef0, infinite 0043d230/0043e090,
// curve rectangle 00441840 and circle 00442230. Geometry uses center samples.
#pragma once
struct LaserFragment {ShotConfig source;int kind=0,owner=0;float age=0;std::vector<LaserPath> paths;std::vector<LaserPoint> nodes;};
static void laserCancelEffect(const Laser&l,float x,float y){
 int type=l.body.type,base=l.kind==2||type<18||type==33||type==37?181:type<31?229:type<33?253:-1;
 if(base<0)return;int n=create(9,base+l.body.color*3,320+x,16+y);if(n>=0){vms[n].layer=12;}
}
static void cancelLaser(Laser&l,bool respectProtection){if(!l.alive||(respectProtection&&l.inhibit))return;
 if(l.kind==2){for(int k=0;k<int(l.nodes.size());k+=3){int n=create(9,181+l.body.color*2,320+l.nodes[k].x,16+l.nodes[k].y);if(n>=0){vms[n].layer=12;}}}
 else for(float d=8;d+8<l.length;d+=16){float x=l.body.x+std::cos(l.body.angle)*d,y=l.body.y+std::sin(l.body.angle)*d;if(l.kind==0||(x+16>-192&&x-16<192&&y+16>0&&y-16<448))laserCancelEffect(l,x,y);}
 killLaser(l);
}
// ECL545 ->00439400: clear protection then virtual+28(1,0).
// Line0043c5e0 and infinite0043e810 spawn items; curve00442570 does not.
static void clearLasersWithItems(){for(auto&l:lasers){if(!l.alive)continue;l.inhibit=0;
 if(l.kind==2){cancelLaser(l,false);continue;}
 float dx=float(std::cos(double(l.body.angle))*8.0),dy=float(std::sin(double(l.body.angle))*8.0);
 float x=l.body.x+dx,y=l.body.y+dy;dx+=dx;dy+=dy;
 for(float d=8;d+8<l.length;d+=16){if(l.kind==0||(x+16>-192&&x-16<192&&y+16>0&&y-16<448)){laserCancelEffect(l,x,y);cancellationItem(x,y,1);}x+=dx;y+=dy;}
 killLaser(l);
}}
static void cancelAllLasers(bool respectProtection){for(auto&l:lasers)cancelLaser(l,respectProtection);}
static void applyLaserFragments(std::vector<LaserFragment>&fragments){
 int owner=currentEnemy;saveEnemy();for(auto&f:fragments){if(lasers.size()>=256)break;useEnemy(f.owner);size_t before=lasers.size();createLaser(f.source,f.kind,0);if(lasers.size()==before)continue;
  auto&l=lasers.back();if(f.kind==2){l.clock.set(f.age);l.age=l.clock.current;l.paths=std::move(f.paths);l.nodes=std::move(f.nodes);l.body.transform=99;}
 }useEnemy(owner);
}
template<class Contains>static int cancelLaserGeometry(Contains contains,bool rectangle,bool respectProtection,int only=-1,int itemMode=0,int excludedKind=-1){
 int total=0;std::vector<LaserFragment> fragments;
 for(auto&l:lasers){if(!l.alive||l.kind==excludedKind||(only>=0&& &l!=&lasers[only])||(respectProtection&&l.inhibit))continue;auto&b=l.body;
  if(l.kind==2){
   int n=int(l.nodes.size()),hits=0;std::vector<unsigned char> mask(n);for(int k=0;k<n;k++)if(contains(l.nodes[k].x,l.nodes[k].y)){mask[k]=1;++hits;if(k%3==0){cancellationItem(l.nodes[k].x,l.nodes[k].y,itemMode);laserCancelEffect(l,l.nodes[k].x,l.nodes[k].y);}}
   total+=hits;if(!hits)continue;if(hits==n){killLaser(l);continue;}
   int first=0;while(first<n&&mask[first])++first;
   // The native circle routine only truncates the history buffer; it does not
   // clone paths or rewind its age as the rectangular cutter does.
   if(!rectangle){if(first){l.nodes.erase(l.nodes.begin(),l.nodes.begin()+first);continue;}int head=0;while(head<n&&!mask[head])++head;int after=head;while(after<n&&mask[after])++after;if(after<n)l.nodes.erase(l.nodes.begin(),l.nodes.begin()+after);else l.nodes.resize(head);continue;}
   int end=first;while(end<n&&!mask[end])++end;
   for(int k=end;k<n;){while(k<n&&mask[k])++k;int start=k;while(k<n&&!mask[k])++k;if(k-start>3){LaserFragment f;f.source=l.source;f.source.laserTime[0]=k-start;f.kind=2;f.owner=b.owner;f.age=l.clock.value-start;f.paths=l.paths;f.nodes.assign(l.nodes.begin()+start,l.nodes.begin()+k);fragments.push_back(std::move(f));}}
   if(end-first<=3)killLaser(l);else{l.clock.set(l.clock.value-first);l.age=l.clock.current;l.nodes=std::vector<LaserPoint>(l.nodes.begin()+first,l.nodes.begin()+end);}continue;
  }
  if(l.length<16||(l.kind==1&&!rectangle&&l.length<=16))continue;
  int n=std::min(256,l.kind==1&&!rectangle?int(std::ceil(l.length/16))-1:int(std::floor(l.length/16))),hits=0;float co=std::cos(b.angle),si=std::sin(b.angle),originX=b.x,originY=b.y;
  std::vector<unsigned char> mask(n);for(int k=0;k<n;k++){float x=originX+co*(8+16*k),y=originY+si*(8+16*k);if(contains(x,y)){mask[k]=1;++hits;cancellationItem(x,y,itemMode);if(l.kind==0||(x+32>-192&&x-32<192&&y+32>0&&y-32<448))laserCancelEffect(l,x,y);}}
  total+=hits;if(!hits)continue;
  if(l.kind==0&&hits==n){killLaser(l);continue;}
  int first=0;if(l.kind==0){while(first<n&&mask[first])++first;if(first){b.x+=co*first*16;b.y+=si*first*16;l.length-=first*16;l.maximum=l.length;l.travel=first*16;if(l.length<=24){killLaser(l);continue;}}}
  int end=first;while(end<n&&!mask[end])++end;
  if(end<n){float length=float(end-first)*16;if(l.kind==0){l.maximum-=l.length-length;l.length=length;if(length<24)killLaser(l);}else l.length=length;}
  for(int k=end;k<n;){while(k<n&&mask[k])++k;int start=k;while(k<n&&!mask[k])++k;float length=float(k-start)*16;if(length<=0||(l.kind==0&&length<=24))continue;
   LaserFragment f;f.owner=b.owner;f.source=l.kind==0?l.source:ShotConfig{};auto&c=f.source;c.fixedOrigin=true;c.x=c.y=c.radius=0;c.originX=originX+co*start*16;c.originY=originY+si*start*16;c.laser[0]=c.laser[1]=length;
   if(l.kind==1){c.angle=b.angle;c.speed1=8;c.type=b.type;c.color=b.color;c.laser[2]=l.maximum-start*16;c.laser[3]=l.width;if(c.originX+32<=-192||c.originX-32>=192||c.originY+32<=0||c.originY-32>=448)continue;}
   fragments.push_back(std::move(f));
  }
 }
 applyLaserFragments(fragments);return total;
}
static int skillCancelLasersCircle(float x,float y,float radius,bool respectProtection,int itemMode){return cancelLaserGeometry([=](float px,float py){float dx=px-x,dy=py-y;return dx*dx+dy*dy<=radius*radius;},false,respectProtection,-1,itemMode);}
static int skillSecondaryCancelLasers(float x,float y,float radius){return cancelLaserGeometry([=](float px,float py){float dx=px-x,dy=py-y;return dx*dx+dy*dy<=radius*radius;},false,false,-1,0,1);}
static int skillCancelLasersRect(float x,float y,float halfWidth,float halfHeight,float angle,bool respectProtection,int itemMode){float co=std::cos(angle),si=std::sin(angle);return cancelLaserGeometry([=](float px,float py){float dx=px-x,dy=py-y;return std::abs(dx*co+dy*si)<=halfWidth&&std::abs(dy*co-dx*si)<=halfHeight;},true,respectProtection,-1,itemMode);}
// Hit cancellation only cuts the beam that touched the player (virtual +20).
static void cutHitLaser(int index){cancelLaserGeometry([](float x,float y){return std::abs(x-status.px)<=16&&std::abs(y-status.py)<=16;},true,true,index);}
