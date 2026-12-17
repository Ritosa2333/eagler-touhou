#include "../web/cpp/game/GraphicsMath.hpp"
#include "thprac_th08.cpp"
#include <cassert>
#include <cmath>
#include <cstring>
using namespace th08;
static bool same(const Vec3& a,const Vec3& b){return std::memcmp(&a,&b,sizeof(Vec3))==0;}
namespace practice=THPrac::TH08;
static void select(bool enabled,char cpu){
 practice::use_custom_rsqrt=enabled;
 practice::custom_rsqrt_type=cpu=='c'?2:cpu=='a'?1:0;
}
int main(){
 THPrac::Sdl::enabled=true;
 practice::RsqrtssCompatiable::Init();
 GraphicsMath::arithmetic(GraphicsArithmetic::Simd);
 for(Vec3 input: {Vec3{3,4,7},Vec3{.125f,-9,2},Vec3{1,0,0}}){
  Vec3 original;select(false,'i');GraphicsMath::normalize(original,input);
  const float square=(input.x*input.x+input.y*input.y)+input.z*input.z;
  for(char cpu:{'i','a','c'}){
   select(true,cpu);Vec3 output;GraphicsMath::normalize(output,input);
   const float seed=practice::RsqrtssCompatiable::Rsqrt_CPU(nullptr,nullptr,square,cpu);
   const float product=(square*seed)*seed;const float scale=(.5f*seed)*(3.f-product);
   const Vec3 expected{scale*input.x,scale*input.y,scale*input.z};assert(same(output,expected));
  }
  select(false,'i');Vec3 restored;GraphicsMath::normalize(restored,input);assert(same(restored,original));
 }
 GraphicsMath::arithmetic(GraphicsArithmetic::Scalar);
 Vec3 a,b;select(false,'i');GraphicsMath::normalize(a,{2,3,4});
 select(true,'a');GraphicsMath::normalize(b,{2,3,4});assert(same(a,b));
 GraphicsMath::arithmetic(GraphicsArithmetic::Simd);GraphicsMath::normalize(b,{});assert(same(b,Vec3{}));
 select(false,'i');
}
