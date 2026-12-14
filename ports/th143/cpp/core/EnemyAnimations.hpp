// ECL 315..336, 004270d0, and the directional state machine in 0041f3b0.
#pragma once
static bool enemyAnimationInstruction(int op,const double*a){auto&e=enemy();int slot=int(a[0]);
 if(op==315){int n=create(enemyBank(int(a[0])),int(a[1]),320+status.bx,16+status.by);if(n>=0)vms[n].rot=float(a[2]);return true;}
 if(op==323){e.deathAnimationBank=int(a[0]);e.deathAnimation=int(a[1]);return true;}
 if(slot<0||slot>=24)return true;
 if(op==320){e.animationOffset[slot][0]=a[1];e.animationOffset[slot][1]=a[2];return true;}
 if(op==322){e.animationParent[slot]=int(a[1]);return true;}
 int n=bossAnims[slot];if(n<0)return true;auto&v=vms[n];
 switch(op){
 case 328:{float target=int(a[3])&255;begin(v.opacity,int(a[1]),int(a[2]),&v.alpha,&target,1);return true;}
 case 329:v.sx=a[1];v.sy=a[2];v.scale.active=false;return true;
 case 330:{float old[2]{v.sx,v.sy},target[2]{float(a[3]),float(a[4])};begin(v.scale,int(a[1]),int(a[2]),old,target,2);return true;}
 case 332:{float target=int(a[3])&255;begin(v.opacity2,int(a[1]),int(a[2]),&v.alpha2,&target,1);return true;}
 case 336:v.layer=int(a[1]);return true;
 default:return false;}
}
static void enemyAnimationTick(float dx,float dy){auto&e=enemy();e.animationVx=dx;e.animationVy=dy;
 if((flags&0x100000)&&bossAnims[0]>=0){int direction=dx<-.03f?-1:dx>.03f?1:0,old=e.animationDirection;if(old!=direction){int offset=old==-1?3-int(direction!=0):old==0?int(direction!=-1)+1:direction==0?4:1;int previousBank=bossBank;bossBank=vms[bossAnims[0]].bank;animation(0,e.baseAnimation+offset);bossBank=previousBank;e.animationDirection=direction;}}
}
// 00421310 writes animation origins after ECL/callbacks and enemy interaction.
// Flag 0x4000000 follows the externally displaced center without per-slot offsets.
static void enemyAnimationPosition(){auto&e=enemy();
 for(int k=0;k<24;k++)if(bossAnims[k]>=0){auto&v=vms[bossAnims[k]];v.offsetX=320+status.bx;v.offsetY=16+status.by;if(!(flags&0x4000000)){v.offsetX+=e.animationOffset[k][0];v.offsetY+=e.animationOffset[k][1];int p=e.animationParent[k];if(p>=0&&p<24&&bossAnims[p]>=0){v.offsetX+=vms[bossAnims[p]].x;v.offsetY+=vms[bossAnims[p]].y;}if(v.autoRotate&&gameTimeScale>.0020000000949949026f){v.rot=std::atan2(e.animationVy,e.animationVx);e.rotation=v.rot;}}v.visible=(flags&32)==0;}
}
