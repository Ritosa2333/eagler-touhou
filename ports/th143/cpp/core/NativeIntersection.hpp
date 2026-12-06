// 004058a0, called by LaserLine::reflect (0043a060). On rejection
// the caller retains its shooter origin; both inputs are finite segments.
#pragma once
static bool nativeIntersection(float&outX,float&outY,float ax,float ay,float bx,float by,float cx,float cy,float dx,float dy){
 float first=(cy-ay)*(ax-bx)+(ay-by)*(ax-cx),second=(ax-dx)*(ay-by)+(dy-ay)*(ax-bx);
 if(first*second>0)return false;
 if(first==0&&second==0){float left=ax,top=ay,right=bx,bottom=by;
  if(ax>bx){left=bx;top=by;right=ax;bottom=ay;}
  float cLeft=cx,cTop=cy,cRight=dx,cBottom=dy;if(dx<cx){cLeft=dx;cTop=dy;cRight=cx;cBottom=cy;}
  if(cRight<left||cBottom<top||right<cLeft||bottom<cTop)return false;
 }else if(((cx-ax)*(cy-dy)+(ay-cy)*(cx-dx))*((cx-bx)*(cy-dy)+(by-cy)*(cx-dx))>0)return false;
 float w1=bx-ax,w2=dx-cx;bool slope1=std::abs(w1)>=.009999999776482582f,slope2=std::abs(w2)>=.009999999776482582f;
 float m1=slope1?(by-ay)/w1:0,c1=slope1?ay-((by-ay)*ax)/w1:ax;
 float m2=slope2?(dy-cy)/w2:0,c2=slope2?cy-((dy-cy)*cx)/w2:cx;
 if(slope1){if(slope2){outX=(c2-c1)/(m1-m2);outY=((c2-c1)*m1)/(m1-m2)+c1;}else{outX=cx;outY=m1*cx+c1;}return true;}
 if(slope2){outX=ax;outY=m2*ax+c2;return true;}
 if(std::abs(ax-cx)<.0010000000474974513f){outX=ax;outY=ay;return true;}return false;
}
