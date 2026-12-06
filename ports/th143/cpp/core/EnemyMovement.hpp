// ECL 420..427 and PosVel (00403fb0 / 004040d0).
#pragma once
// 0041fa10 quantizes the combined center, then constrains it to ECL 504's
// center/size rectangle. The absolute PosVel receives the clamp correction.
static void enemyConstrainPosition(){auto&e=enemy();status.bx=std::floor(status.bx*100.f)/100.f;status.by=std::floor(status.by*100.f)/100.f;if(flags&0x20000){status.bx=std::clamp(status.bx,e.bounds[0]-e.bounds[2]*.5f,e.bounds[0]+e.bounds[2]*.5f);status.by=std::clamp(status.by,e.bounds[1]-e.bounds[3]*.5f,e.bounds[1]+e.bounds[3]*.5f);e.absoluteX=status.bx-e.rx;e.absoluteY=status.by-e.ry;}}
static void orbitPosition(EnemyOrbit&o,float&x,float&y){float a=o.p[0]-o.p[4],px=std::cos(a)*o.p[2]*o.p[5],py=std::sin(a)*o.p[2],c=std::cos(o.p[4]),s=std::sin(o.p[4]);x=o.x+px*c-py*s;y=o.y+px*s+py*c;}
// PosVel mode changes retain interpolation clocks; position instructions replace
// the shared linear/Hermite position track (00421e40 cases 0x14..0x17,0x22).
static void enemyLinearMode(bool relative=false){auto&e=enemy();auto&o=e.orbit[relative];if(o.active){if(relative){e.relAngle=o.p[0];e.relSpeed=o.p[1];}else{moveAngle=o.p[0];moveSpeed=o.p[1];}}o.active=false;}
static void enemyMovementInstruction(int op,const double*a){auto&e=enemy();bool relative=op==422||op==423||op==426;auto&o=e.orbit[relative];float x=relative?e.rx:e.absoluteX,y=relative?e.ry:e.absoluteY;
 if(op==427){e.rx=e.ry=0;e.x=e.absoluteX=status.bx;e.y=e.absoluteY=status.by;moveSpeed=0;e.relSpeed=0;moveTrack.active=enemyPosition.active=false;for(auto&z:e.orbit)z=EnemyOrbit{};for(auto&z:e.curves)z.active=false;e.angleTween.active=e.speedTween.active=false;return;}
 if(op==425||op==426){auto&c=e.curves[relative];c.active=true;c.age=0;c.elapsed=0;c.duration=std::max(1,int(a[0]));c.a[0]=x;c.a[1]=y;c.ta[0]=a[1];c.ta[1]=a[2];c.b[0]=a[3]>-999999?a[3]:x;c.b[1]=a[4]>-999999?a[4]:y;c.tb[0]=a[5];c.tb[1]=a[6];enemyLinearMode(relative);if(!relative)enemyPosition.active=false;return;}
 if(op==420||op==422){o.active=true;o.x=x;o.y=y;for(int k=0;k<6;k++)if(a[k]>-999999)o.p[k]=a[k];o.angular.active=o.radial.active=o.axis.active=false;}
 else if(op==421||op==423){if(a[0]<=0){o.angular.active=o.radial.active=o.axis.active=false;return;}o.active=true;o.x=x;o.y=y;float target[5];for(int k=0;k<5;k++)target[k]=a[2+k]>-999999?a[2+k]:o.p[k+1];begin(o.angular,int(a[0]),int(a[1]),o.p+1,target,1);begin(o.radial,int(a[0]),int(a[1]),o.p+2,target+1,2);begin(o.axis,int(a[0]),int(a[1]),o.p+4,target+3,2);}
 orbitPosition(o,x,y);if(relative){status.bx+=x-e.rx;status.by+=y-e.ry;e.rx=x;e.ry=y;}else{e.absoluteX=x;e.absoluteY=y;status.bx=x+e.rx;status.by=y+e.ry;moveAngle=o.p[0];moveSpeed=o.p[1];}enemyConstrainPosition();
}
static bool curveStep(NativeCurve&c,float&x,float&y){if(!c.active)return false;c.elapsed+=nativeTimerDelta();c.age=int(c.elapsed);float t=std::min(1.f,c.elapsed/c.duration),p[2];hermiteValue(t,c.a,c.b,c.ta,c.tb,p,2);// Hermite shares the same native target-to-velocity PosVel path.
const float dx=p[0]-x,dy=p[1]-y;x+=dx;y+=dy;if(c.age>=c.duration)c.active=false;return true;}
static void enemyAdvancedMotion(float oldX=status.bx,float oldY=status.by){auto&e=enemy();for(int relative=0;relative<2;relative++){float x=relative?e.rx:e.absoluteX,y=relative?e.ry:e.absoluteY;auto&o=e.orbit[relative];if(o.active){advance(o.angular,o.p+1,1);advance(o.radial,o.p+2,2);advance(o.axis,o.p+4,2);o.p[0]=normalizeAngle(o.p[0]+o.p[1]*gameTimeScale);o.p[2]+=o.p[3]*gameTimeScale;orbitPosition(o,x,y);if(relative){e.relAngle=o.p[0];e.relSpeed=o.p[1];}else{moveAngle=o.p[0];moveSpeed=o.p[1];}}else curveStep(e.curves[relative],x,y);// 004040d0 calls MSVCRT floor (004b5460), after every PosVel mode,
// independently on absolute and relative position, not the combined center.
x=std::floor(x*100.f)/100.f;y=std::floor(y*100.f)/100.f;
if(relative){status.bx+=x-e.rx;status.by+=y-e.ry;e.rx=x;e.ry=y;}else{e.absoluteX=x;e.absoluteY=y;status.bx=x+e.rx;status.by=y+e.ry;}}e.animationVx=status.bx-oldX;e.animationVy=status.by-oldY;
// 0041fa10 stores a float delta, then 004040d0 adds that delta to the
// previous combined center before flooring. Directly assigning the sum skips
// a rounding boundary (native local01 frame78: -2.69, absolute -2.68).
status.bx=oldX+e.animationVx;status.by=oldY+e.animationVy;
enemyConstrainPosition();}
