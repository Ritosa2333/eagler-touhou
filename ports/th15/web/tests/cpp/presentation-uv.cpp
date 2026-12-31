#include "../../cpp/sdl/PresentationUv.hpp"
#include "../../cpp/sdl/PresentationCamera.hpp"
#include "../../cpp/sdl/PresentationQuad.hpp"
#include <cassert>
#include <cmath>
using touhou::graphics::Address;
bool near(float a,float b){return std::abs(a-b)<.00001f;}
void check_rotating_quad(){
 using namespace th15;
 struct Vertex {Vec2 point;u32 color;};
 using Quad=std::array<Vertex,6>;
 const auto quad=[](float x,float y,float width,float height,float degrees){
  const float angle=degrees*3.14159265f/180.f;
  const Vec2 u{width*.5f*std::cos(angle),width*.5f*std::sin(angle)};
  const Vec2 v{-height*.5f*std::sin(angle),height*.5f*std::cos(angle)};
  const auto corner=[&](float i,float j){return Vertex{{x+i*u.x+j*v.x,y+i*u.y+j*v.y},0xff102030};};
  return Quad{corner(-1,-1),corner(1,-1),corner(-1,1),corner(1,-1),corner(-1,1),corner(1,1)};
 };
 const auto check=[&](const Quad& before,Quad now,float turn,float weight,const Quad& expected){
  assert(sdl::present_rotating_quad(reinterpret_cast<const u8*>(before.data()),
      reinterpret_cast<u8*>(now.data()),sizeof(Vertex),{3,1},{-2,4},turn*3.14159265f/180.f,weight));
  for(unsigned i=0;i<now.size();++i){
   assert(std::abs(now[i].point.x-expected[i].point.x)<.0001f);
   assert(std::abs(now[i].point.y-expected[i].point.y)<.0001f);
   assert(now[i].color==expected[i].color);
  }
 };
 const Quad before=quad(3,1,128,128,0),now=quad(2,6,128,128,90);
 check(before,now,90,1.5f,quad(4,7,128,128,135));
 check(before,now,90,.5f,quad(0,5,128,128,45));
 check(quad(3,1,32,16,170),quad(2,6,40,12,-170),-340,2,quad(6,8,48,8,-150));
 auto mirrored=quad(3,1,-128,128,0);
 assert(!sdl::present_rotating_quad(reinterpret_cast<const u8*>(before.data()),
     reinterpret_cast<u8*>(mirrored.data()),sizeof(Vertex),{},{},0,1.75f));
}
int main(){
 check_rotating_quad();
 std::array<std::array<float,16>,4> previous{},current{};
 current[1][0]=.001f;current[1][12]=.4f;
 assert(th15::sdl::presentation_camera_continuous(previous,current));
 current[1][12]=361.7028f;
 assert(!th15::sdl::presentation_camera_continuous(previous,current));
 current[1][12]=128.f;
 assert(!th15::sdl::presentation_camera_continuous(previous,current));
 current[1][12]=0;current[2][14]=-128.f;
 assert(!th15::sdl::presentation_camera_continuous(previous,current));
 using th15::sdl::presentation_uv;
 std::array<float,16> old_texture{},texture{};
 old_texture[0]=texture[0]=old_texture[5]=texture[5]=1;
 old_texture[8]=.99f;texture[8]=.01f;
 old_texture[9]=.01f;texture[9]=.99f;
 old_texture[12]=.9f;texture[12]=.1f;
 auto half=th15::sdl::presentation_texture_matrix(old_texture,texture,.5f,Address::Repeat,Address::Repeat,true);
 assert(near(half[8],1.f)&&near(half[9],0.f));
 assert(near(half[12],.5f)); // Not the texture's UV offset column.
 half=th15::sdl::presentation_texture_matrix(old_texture,texture,.5f,Address::Clamp,Address::Clamp,true);
 assert(near(half[8],.5f)&&near(half[9],.5f));
 half=th15::sdl::presentation_texture_matrix(old_texture,texture,.5f,Address::Repeat,Address::Repeat,true,false,false);
 assert(half[8]==texture[8]&&half[9]==texture[9]);
 assert(th15::sdl::presentation_texture_matrix(old_texture,texture,1,Address::Repeat,Address::Repeat,true)==texture);
 assert(near(presentation_uv(.9f,.1f,.5f,Address::Clamp,true),.5f));
 assert(near(presentation_uv(.1f,.9f,.5f,Address::Clamp,true),.5f));
 assert(near(presentation_uv(.9f,.1f,.5f,Address::Repeat,true),1.f));
 assert(near(presentation_uv(.9f,.1f,.5f,Address::Mirror,true),.5f));
 assert(near(presentation_uv(1.9f,.1f,.5f,Address::Mirror,true),2.f));
 assert(near(presentation_uv(0.f,.5f,.5f,Address::Repeat,true),.25f));
 for(const auto address:{Address::Clamp,Address::Repeat,Address::Mirror}){
  assert(presentation_uv(.9f,.1f,1,address,true)==.1f);
  assert(near(presentation_uv(.9f,.1f,.5f,address,false),.5f));
 }
}
