#pragma once
#include "BulletChanges.hpp"
#include <vector>
#include <cmath>
#include <algorithm>
namespace th19 {
// Native LaserCurveInf: 525d50 builds timed path segments; 5274f0 samples
// their trajectories. ECL609 flag8 uses absolute start time (integer1),
// duration (integer0), speed increment and angular increment, not bullet turns.
struct CurvePoint {float x=0,y=0,angle=0,speed=0;};
struct CurveLaserPath {
 struct Segment {float start=0,end=999999;CurvePoint origin;float acceleration=0,turn=0;bool iterative=false;};
 std::vector<Segment> segments;std::vector<CurvePoint> nodes;
 int time=0,fragment_bounds_grace=0;bool body_additive=true;
 bool dynamic=false,dynamic_birth_advanced=false;int homing_duration=0,bounds_duration=0;
 float homing_speed=0,homing_offset=0,homing_response=0,head_vx=0,head_vy=0;
 // Verified525d50/5256e0/527ef0 sequence used by pl17 BossCard1_at.
 // Keep historical nodes: they must not be recomputed toward today's player position.
 static CurvePoint sample(const Segment&s,float t){
  t=std::max(0.f,t-s.start);auto p=s.origin;
  if(!s.iterative&&s.acceleration==0&&s.turn==0){
   // Native mode 0 scales the unit direction by time, then by speed (0x527969).
   p.x+=(t*std::cos(p.angle))*p.speed;
   p.y+=(t*std::sin(p.angle))*p.speed;
   return p;
  }
  // 0x5275b4 multiplies the extended-precision sine/cosine by speed
  // before storing each velocity component as a float.
  const auto velocity=[](const CurvePoint& point){
   return std::array<float,2>{float(std::cos(double(point.angle))*point.speed),
                              float(std::sin(double(point.angle))*point.speed)};
  };
  const int whole=int(t);
  for(int i=0;i<whole;++i){const auto v=velocity(p);p.x+=v[0];p.y+=v[1];
   p.angle=std::remainder(p.angle+s.turn,6.283185307179586f);p.speed+=s.acceleration;}
  const auto v=velocity(p);p.x+=v[0]*(t-whole);p.y+=v[1]*(t-whole);return p;
 }
 CurvePoint at(float t)const{
  if(t<0)return segments.front().origin;
  for(auto i=segments.rbegin();i!=segments.rend();++i)if(t>=i->start)return sample(*i,t);
  return segments.front().origin;
 }
 // 0x528130 samples the head directly, then walks backward from each newer node.
 void sample_nodes(int clock,std::vector<CurvePoint>& out)const{
  if(out.empty())return;
  out.front()=at(float(clock));
  for(size_t i=1;i<out.size();++i){
   const int t=clock-int(i);
   if(t<0){out[i]=segments.front().origin;continue;}
   const auto segment=std::find_if(segments.rbegin(),segments.rend(),
       [t](const Segment& s){return t>=s.start&&t<s.end;});
   if(segment==segments.rend()){out[i]=at(float(t));continue;}
   auto p=out[i-1];
   if(segment->iterative){
    p.speed-=segment->acceleration;
    p.angle=std::remainder(p.angle-segment->turn,6.283185307179586f);
    p.x-=float(std::cos(double(p.angle))*p.speed);
    p.y-=float(std::sin(double(p.angle))*p.speed);
   }else{
    p.angle=segment->origin.angle;p.speed=segment->origin.speed;
    p.x-=std::cos(p.angle)*p.speed;p.y-=std::sin(p.angle)*p.speed;
   }
   out[i]=p;
  }
 }
 bool initialize(float x,float y,float angle,float speed,int count,const std::array<BulletChange,24>&changes){
  if(count<2||count>4096)return false;
  dynamic=false;dynamic_birth_advanced=false;homing_duration=bounds_duration=0;body_additive=true;
  for(const auto&c:changes){if(!c.flags)break;if(c.flags==0x40000002u)dynamic=true;}
  if(dynamic){
   bool found=false,bounds=false;
   for(const auto&c:changes){if(!c.flags)break;
    if(c.flags==0x40000002u&&!found&&!bounds&&c.integers[0]>0&&supportedBulletChange(c)){
     found=true;homing_duration=c.integers[0];homing_speed=c.floats[0];homing_offset=c.floats[1];homing_response=c.floats[2];
    }else if(c.flags==0x100&&found&&!bounds&&c.concurrent==0&&c.integers[1]==0&&c.integers[0]>0){
     bounds=true;bounds_duration=c.integers[0];
    }else return false; // Do not silently flatten unverified mixed curve actions.
   }
   time=0;segments={{0,999999,{x,y,angle,speed},0,0}};
   nodes.assign(count,segments.front().origin);head_vx=float(std::cos(double(angle))*speed);head_vy=float(std::sin(double(angle))*speed);return true;
  }
  segments={{0,999999,{x,y,angle,speed},0,0}};
  for(const auto&c:changes){if(!c.flags)break;
   if(c.flags==0x80)continue; // 526411 sets the controller cancel lock, not a bounds hold.
   if(c.flags==0x100000){body_additive=c.integers[0]!=0;continue;}
   if(c.flags!=8||c.integers[1]<0||c.integers[0]<0)return false;
   const float start=float(c.integers[1]),end=start+c.integers[0];
   auto origin=at(start);segments.back().end=start;
   // ECL609 flag8 creates native path mode2 even when both changes
   // are zero. That mode integrates each tick; mode0 extrapolates once.
   segments.push_back({start,end,origin,c.floats[0],c.floats[1],true});
   auto next=sample(segments.back(),end);segments.push_back({end,999999,next,0,0});
  }
  time=0;nodes.assign(count,segments.front().origin);return true;
 }
 // 5279d0: sampled rectangles start after 16 units; type2 uses .55
 // collision scale, other curves1.1. 549570 tests circle vs rectangle.
 bool hits(float px,float py,float radius,float width,int type,float global_angle)const{
  float distance=0;for(size_t i=0;i+1<nodes.size();++i){const auto&p=nodes[i];distance+=p.speed;
   if(distance<16||p.speed<=0)continue;
   const float c=std::cos(p.angle),s=std::sin(p.angle);
   float x=p.x+c*p.speed*.5f+std::cos(global_angle)*p.speed*.5f;
   float y=p.y+s*p.speed*.5f+std::sin(global_angle)*p.speed*.5f;
   float dx=px-x,dy=py-y,a=std::abs(dx*c+dy*s),b=std::abs(-dx*s+dy*c);
   float hx=p.speed*1.1f*.5f,hy=width*.25f*(type==2?.55f:1.1f);
   if((a<=hx+radius&&b<=hy)||(a<=hx&&b<=hy+radius))return true;
   if(a>hx&&b>hy&&(a-hx)*(a-hx)+(b-hy)*(b-hy)<radius*radius)return true;
  }return false;
 }
 bool tick(float width,float player_x=0,float player_y=400,bool published_bounds=false,bool preserve_nodes=false){
  if(dynamic){
   CurvePoint head=nodes.front();
   const int action_time=time+int(dynamic_birth_advanced);
   if(action_time<homing_duration){
    const float dx=player_x-head.x,dy=player_y-head.y;
    float aimed=(dx==0&&dy==0?1.57079632679f:float(std::atan2(double(dy),double(dx))))+homing_offset;
    while(aimed>3.14159265358979323846f)aimed-=6.28318530717958647692f;
    while(aimed< -3.14159265358979323846f)aimed+=6.28318530717958647692f;
    head_vx+=(float(std::cos(double(aimed))*homing_speed)-head_vx)*homing_response;
    head_vy+=(float(std::sin(double(aimed))*homing_speed)-head_vy)*homing_response;
   }
   // 528279..5282d2 republishes controller velocity/angle even after homing
   // ends. A cut may replace node0 with an older history node.
   head.angle=float(std::atan2(double(head_vy),double(head_vx)));head.speed=std::sqrt(head_vx*head_vx+head_vy*head_vy);
   // 527ef0 copies nodes backward before integrating only node0.
   for(size_t i=nodes.size()-1;i>0;--i)nodes[i]=nodes[i-1];
   head.x+=head_vx;head.y+=head_vy;nodes[0]=head;
   bool visible=false;for(const auto&p:nodes)visible|=p.x+width>-148&&p.x-width<148&&p.y+width>0&&p.y-width<448;
   // Following nonconcurrent0x100 starts when homing finishes; countdown precedes culling.
   const bool preserved=bounds_duration>0 && action_time>=homing_duration && action_time-homing_duration+1<bounds_duration;
   ++time;return visible||time<=30||preserved;
  }
  if(!preserve_nodes)sample_nodes(time,nodes);
  auto nextNodes=nodes;
  // pl17 bounds and contact reuse the same published path (527bb0).
  if(!published_bounds)sample_nodes(time+1,nextNodes);
  const bool visible=std::any_of(nextNodes.begin(),nextNodes.end(),[width](const auto& p){
   return p.x+width>-148&&p.x-width<148&&p.y+width>0&&p.y-width<448;
  });
  const bool fragmentProtected=fragment_bounds_grace>0;
  if(fragmentProtected)--fragment_bounds_grace;
  ++time;return preserve_nodes||visible||time<=30||fragmentProtected;
 }
};
}
