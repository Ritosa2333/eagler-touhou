// Sound: 00458850 uses focus +54 x for80, 00458aa0 stops80, 00458aac plays79.
// SkillItem02Inf: 004582e0 / 00458520 / 00459120. Capture copies the
// original framebuffer into bestshot.anm's @R texture, never a substitute image.
#pragma once
// Enable only after all simulation clocks and the renderer capture pass agree.
static bool cameraEnabled=false;
struct SkillCaptureEvent {int serial=0,index=0;float x=0,y=0,width=0,height=0,angle=0;};
static SkillCaptureEvent skillCapture;
static int skillCaptureSerial=0,skillCameraRawTick=0,skillPhotoCount=0;
static int skillPhotos[10]{-1,-1,-1,-1,-1,-1,-1,-1,-1,-1};
static float skillCameraBaseScale=1,skillCameraExpandedScale=1.5f;
static const int* skillCameraState(){static int result[6];result[0]=cameraEnabled;result[1]=state.primaryId==1?skillMode:0;result[2]=skillCameraRawTick;result[3]=skillPhotoCount;result[4]=skillCapture.serial;result[5]=skillTimer;return result;}
// 004824d0 '@R' branch uses the current display dimensions (1280 x 960).
// 00443d60 registers 00446290 at draw priority 0x52: copy after ANM flush.
static void skillCameraOverlay(){if(!cameraEnabled||!skillCapture.serial)return;const auto&e=skillCapture;
 commands.push_back({-426,float(e.serial),16000,float(320+(e.index%2)*120),float((e.index/2)*160),e.x,e.y,e.width,e.height,e.angle,120,160,1280,960,0,100});
}
static void compactSkillPhotos(const VMIndexMap&map){for(int&n:skillPhotos)n=remapIndex(n,map);}
static void skillCameraInit(){skillCapture={};skillCameraRawTick=skillPhotoCount=0;for(int&n:skillPhotos)n=-1;
 if(!cameraEnabled||state.primaryId!=1)return;skillRoots[0]=skillSpawn(8,0,0);signalNow(skillRoots[0],5);
 skillCameraBaseScale=runPrimaryParameter/100.f;skillCameraExpandedScale=skillCameraBaseScale+.5f;
 if(skillRoots[0]>=0)vms[skillRoots[0]].scale2X=vms[skillRoots[0]].scale2Y=skillCameraBaseScale;
}
// 00417650: circle against the rotated rectangle and also the stage rectangle.
// Tangent corners are excluded; tangent edges are included, matching the EXE.
// Rectangle cancellation uses +be0 * +13bc (full collision width times scale),
// unlike circular cancellation 00417540 which uses the unscaled half width.
static bool skillCameraRectHit(float x,float y,float radius,float cx,float cy,float hw,float hh,float angle){
 float dx=x-cx,dy=y-cy,co=std::cos(angle),si=std::sin(angle),rx=dx*co+dy*si,ry=dy*co-dx*si;
 if((std::abs(rx)<=hw+radius&&std::abs(ry)<=hh)||(std::abs(rx)<=hw&&std::abs(ry)<=hh+radius))return true;
 float a=rx-hw,b=rx+hw,c=ry-hh,d=ry+hh,r2=radius*radius;
 return a*a+c*c<r2||b*b+c*c<r2||a*a+d*d<r2||b*b+d*d<r2;
}
static void skillCameraCancel(float angle){float hw=30*skillCameraExpandedScale,hh=40*skillCameraExpandedScale;
 for(auto*p:physicalBullets()){auto&b=*p;if(b.alive&&!b.cancelInhibit&&skillCameraRectHit(b.x,b.y,b.w*b.bulletScale,skillX,skillY,hw,hh,angle)&&skillCameraRectHit(b.x,b.y,b.w*b.bulletScale,0,224,192,224,0))cancelBullet(b);}
 skillCancelEnemiesRect(skillX,skillY,hw,hh,angle);skillCancelLasersRect(skillX,skillY,hw,hh,angle,false);
}
static void skillCameraTakePhoto(){int index=skillPhotoCount;if(index>=10)return;
 skillCapture.serial=++skillCaptureSerial;skillCapture.index=index;
 // UV corners were fixed on shutter entry, before the following raw tick.
 // 0041b990 forwards flags=4 to 00483f00: photographs live on the UI chain.
 int n=create(16,55+3*index,0,0,2);skillPhotos[index]=n;
 if(n>=0){float from[3]{(320+skillX)*2,(16+skillY)*2,0};
  float random=float(::random32())*(2.f/4294967296.f)-1.f,to[3]{(64+random*12)*2,(416-index*50)*2.f,0};
  auto&v=vms[n];v.offsetX=v.offsetY=0;v.x=from[0];v.y=from[1];v.z=0;begin(v.pos,60,4,from,to,3);
 }
 ++skillPhotoCount;skillConsume();if(!ui.uses)signal(skillRoots[0],5);
}
static void skillCameraTick(bool edge,bool held){if(!cameraEnabled)return;
 float angle=-pi/2;int boss=bossSlots[0];if(boss>=0&&enemies[boss].alive){float dx=enemies[boss].x+enemies[boss].rx-status.px,dy=enemies[boss].y+enemies[boss].ry-status.py;if(dx!=0||dy!=0)angle=std::atan2(dy,dx);}
 if(skillMode==0){skillX=status.px+std::cos(angle)*64;skillY=status.py+std::sin(angle)*64;skillPosition(skillRoots[0],skillX,skillY);if(skillRoots[0]>=0)vms[skillRoots[0]].rot=angle;
  if(ui.uses>0&&skillTimer==30){signal(skillRoots[0],2);skillHudSignal(11,60);}
  if(edge&&ui.uses>0&&skillTimer>=30&&skillCanActivate()){skillBegin(false);soundRequestAt(0x50,skillX);skillPlayerFlags|=0x12;shotClock=-1;skillRoots[1]=skillSpawn(9,0,0);
   if(skillRoots[1]>=0){auto&v=vms[skillRoots[1]];float from[2]{v.sx,v.sy},to[2]{.2f,.2f};begin(v.scale,20,0,from,to,2);}
   if(skillRoots[0]>=0)vms[skillRoots[0]].scale2X=vms[skillRoots[0]].scale2Y=skillCameraExpandedScale;
  }
 }
 if(skillMode==1){gameTimeScale=.25f;int mx=0,my=0;
  // 00458520 resolves contradictory keys by its native branch priority.
  if((input&17)==17){mx=-1;my=-1;}else if((input&18)==18){mx=-1;my=1;}else if((input&33)==33){mx=1;my=-1;}else if((input&34)==34){mx=1;my=1;}else if(input&2)my=1;else if(input&1)my=-1;else if(input&16)mx=-1;else if(input&32)mx=1;
  float speed=mx&&my?.7071457505226135f:1.f;
  // Aim movement is deliberately per real tick, unlike the 20-frame timer.
  skillX+=mx*speed;skillY+=my*speed;skillPosition(skillRoots[0],skillX,skillY);skillPosition(skillRoots[1],skillX,skillY);
  if(!held||!playerControlActive()||skillTimer>=20){soundStop(0x50);soundRequestAt(0x4f,skillX);gameTimeScale=.001f;skillMode=2;skillSetTimer();skillCameraRawTick=0;signalNow(skillRoots[0],3);signal(skillRoots[1],1);
   skillCapture.x=320+skillX;skillCapture.y=16+skillY;skillCapture.width=60*skillCameraExpandedScale;skillCapture.height=80*skillCameraExpandedScale;skillCapture.angle=angle;
  }
 }else if(skillMode==2){++skillCameraRawTick;gameTimeScale=.001f;
  if(skillCameraRawTick==1)skillCameraTakePhoto();
  if(skillCameraRawTick==2){skillCameraCancel(angle);skillPlayerFlags&=~0x12u;if(skillRoots[0]>=0)vms[skillRoots[0]].scale2X=vms[skillRoots[0]].scale2Y=skillCameraBaseScale;}
  if(skillCameraRawTick==30){gameTimeScale=1;skillMode=0;skillSetTimer();}
 }
}
