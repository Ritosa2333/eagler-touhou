#include "PresentationFrame.hpp"
#include "PresentationUv.hpp"
#include "PresentationCamera.hpp"
#include <algorithm>
#include <cmath>
#include <cstring>
namespace th15::sdl {
namespace {
bool same(Vec3 a,Vec3 b){return a.x==b.x&&a.y==b.y&&a.z==b.z;}
bool same(Vec2 a,Vec2 b){return a.x==b.x&&a.y==b.y;}
float mix(float a,float b,float alpha){return a+(b-a)*alpha;}
u32 color(u32 a,u32 b,float alpha,u32 mask){u32 out=b;for(u32 shift=0;shift<32;shift+=8)if(mask&(1u<<(shift/8))){const auto channel=u32(std::clamp(mix(float(a>>shift&255),float(b>>shift&255),alpha),0.f,255.f));out=(out&~(255u<<shift))|(channel<<shift);}return out;}
}
void PresentationFrame::begin(){
 if(!enabled){reset();return;}previous.swap(current);written=0;pending.clear();occurrences.clear();endpoints.clear();
 for(u32 i=0;i<previous.size();++i)for(u32 j=0;j<previous[i].samples.size();++j)endpoints.push_back({previous[i].samples[j].key,{i,j}});
 std::sort(endpoints.begin(),endpoints.end(),[](const auto& a,const auto& b){return a.first<b.first;});recording=true;ready=false;
}
PresentationFrame::Command& PresentationFrame::next(){
 if(written==current.size())current.emplace_back();auto& c=current[written++];c.clear=c.direct=c.camera=false;c.bytes.clear();c.samples.clear();c.rect.clear();return c;
}
void PresentationFrame::range(const AnmVm& vm,u32 first,u32 count,u32 instance){
 if(!recording)return;
 const auto& v=vm.visual;const auto& curves=vm.interpolators;instance^=vm.presentation_part<<16;
 Sample s;s.first=first;s.count=count;s.script=vm.source_script;s.sprite=v.sprite;s.age=vm.age.current;s.flags=v.flags;s.resource=uintptr_t(vm.sprite_resource?vm.sprite_resource:vm.resource);
 s.immediate=immediate_owner==uintptr_t(&vm);
 u32 owner_depth=0;for(auto* owner=vm.creation_parent;immediate_owner&&owner&&owner_depth++<64;owner=owner->creation_parent){s.immediate|=immediate_owner==uintptr_t(owner);if(owner==&vm)break;}
 u64 generation=vm.presentation_generation;s.offset=offset;
 bool motion=vm.presentation_motion||(v.flags&0x8000);s.world=motion;
 u32 depth=0;for(auto* parent=vm.rotation_parent;parent&&depth++<64;parent=parent->rotation_parent){generation=(generation^parent->presentation_generation^uintptr_t(parent))*1099511628211ull;motion|=parent->presentation_motion||parent->interpolators.position.duration>0;s.world|=parent->presentation_motion;if(parent->interpolators.rotation.duration>0||!same(parent->visual.angular_velocity,{}))s.fields|=2;if(parent->interpolators.scale.duration>0||parent->interpolators.secondary_scale.duration>0||!same(parent->visual.scale_velocity,{}))s.fields|=4;if(parent->interpolators.color.duration>0)s.fields|=8;if(parent->interpolators.alpha.duration>0)s.fields|=16;if(parent==&vm)break;}
 if(vm.creation_parent&&vm.creation_parent!=vm.rotation_parent)generation=(generation^vm.creation_parent->presentation_generation^uintptr_t(vm.creation_parent))*1099511628211ull;
 const auto owner=std::make_tuple(uintptr_t(&vm),generation,instance);s.key={uintptr_t(&vm),generation,instance,occurrences[owner]++};
 if(motion||curves.position.duration>0)s.fields|=1;
 if(motion||curves.rotation.duration>0||curves.angle.duration>0||!same(v.angular_velocity,{}))s.fields|=2;
 if(motion||curves.scale.duration>0||curves.secondary_scale.duration>0||!same(v.scale_velocity,{}))s.fields|=4;
 if(curves.color.duration>0||curves.secondary_color.duration>0)s.fields|=8;
 if(curves.alpha.duration>0||curves.secondary_alpha.duration>0)s.fields|=16;
 if(curves.uv_x.duration>0||curves.uv_y.duration>0||!same(v.uv_velocity,{}))s.fields|=32;
 if(vm.source_script<0&&!s.fields)return;
 if(curves.uv_scale.duration>0)s.fields|=64;
 s.position={vm.variables.position.x+v.translation.x+v.child_anchor.x,vm.variables.position.y+v.translation.y+v.child_anchor.y,vm.variables.position.z+v.translation.z+v.child_anchor.z};s.rotation=vm.variables.rotation;s.scale={v.scale.x*v.secondary_scale.x,v.scale.y*v.secondary_scale.y};s.size=v.sprite_size;
 pending.push_back(s);
}
void PresentationFrame::draw(const touhou::sdl::State& state,touhou::graphics::Topology topology,u32 count,const void* bytes,u32 stride,bool direct){
 if(!recording)return;auto& c=next();c.state=state;c.topology=topology;c.count=count;c.stride=stride;c.direct=direct;c.camera=camera;
 const u32 length=touhou::graphics::vertex_count(topology,count)*stride;const auto* data=static_cast<const u8*>(bytes);c.bytes.assign(data,data+length);c.samples.swap(pending);pending.clear();
}
void PresentationFrame::clear(const touhou::sdl::State& state,u32 flags,u32 value,const i32* rect){
 if(!recording)return;auto& c=next();c.state=state;c.clear=true;c.flags=flags;c.color=value;if(rect)c.rect.assign(rect,rect+4);
}
namespace {
void draw_packet(touhou::sdl::Renderer& renderer,const PresentationFrame::Command& command,const void* data){
 if(command.direct)renderer.draw_batch(command.count,data,command.stride);
 else renderer.draw(command.topology,command.count,data,command.stride);
}
}
bool PresentationFrame::present(touhou::sdl::Renderer& renderer,float alpha,bool frozen,bool background_interpolation){
 return present_packets(renderer,alpha,frozen,background_interpolation,draw_packet);
}
template<class Draw>
bool PresentationFrame::present_packets(touhou::sdl::Renderer& renderer,float alpha,bool frozen,bool background_interpolation,Draw draw){
 if(!ready||!std::isfinite(alpha)||alpha<0||alpha>2)return false;
 using namespace touhou::graphics;
 const auto saved=renderer.state;renderer.flush();
 for(const auto& c:current){renderer.state=c.state;
  if(c.clear){renderer.clear(c.flags,c.color,1,0,c.rect.empty()?nullptr:c.rect.data(),c.rect.empty()?0:1);continue;}
  // Local Extra isolation: submit the complete authored STD background packet
  // without mixing camera, geometry, UV or color. Gameplay still interpolates.
  if(c.camera&&!background_interpolation){draw(renderer,c,c.bytes.data());continue;}
  const void* data=c.bytes.data();bool copied=false;
  for(const auto& s:c.samples){auto found=std::lower_bound(endpoints.begin(),endpoints.end(),s.key,[](const auto& a,const Key& key){return a.first<key;});if(found==endpoints.end()||found->first!=s.key)continue;const auto& old=previous[found->second.first];const auto& before=old.samples[found->second.second];const float weight=s.immediate||(frozen&&(s.world||c.camera))?1:alpha;
   if(weight==1||s.script!=before.script||s.resource!=before.resource||s.age<before.age||(s.flags&0x3fe00003u)!=(before.flags&0x3fe00003u)||s.count!=before.count||c.stride!=old.stride||c.state.target!=old.state.target||c.state.texture!=old.state.texture||c.state.layout!=old.state.layout)continue;
   if(!same(s.size,before.size))continue;
   // Extra STD loops reset camera and world coordinates together. Retain the
   // complete current draw at that boundary; do not interpolate either half.
   if(c.camera&&old.camera&&!presentation_camera_continuous(old.state.matrix,c.state.matrix))continue;
   const u32 fields=s.fields|before.fields;if(!fields&&!c.camera)continue;
   const float dx=s.position.x-before.position.x,dy=s.position.y-before.position.y,dz=s.position.z-before.position.z;
   if(dx*dx+dy*dy+dz*dz>16384)continue;
   const u32 mode=s.flags>>25&31;const bool geometry=((fields&7)||(c.camera&&c.state.layout.screen&&(mode==4||mode==6)))&&s.scale.x*before.scale.x>=0&&s.scale.y*before.scale.y>=0&&((fields&1)||same(s.position,before.position))&&((fields&2)||same(s.rotation,before.rotation))&&((fields&4)||same(s.scale,before.scale));
   if(!copied){scratch=c.bytes;data=scratch.data();copied=true;}
   if((s.first+s.count)*c.stride>scratch.size()||(before.first+before.count)*old.stride>old.bytes.size())continue;
   for(u32 i=0;i<s.count;i++){u8* out=scratch.data()+(s.first+i)*c.stride;const u8* in=old.bytes.data()+(before.first+i)*old.stride;
    if(geometry)for(u32 j=0;j<3;j++){float a,b;std::memcpy(&a,in+j*4,4);std::memcpy(&b,out+j*4,4);const float previousOffset=j==0?before.offset.x:j==1?before.offset.y:0,currentOffset=j==0?s.offset.x:j==1?s.offset.y:0;b=mix(a-previousOffset,b-currentOffset,weight)+currentOffset;std::memcpy(out+j*4,&b,4);}
    if(c.state.layout.diffuse!=VertexAttributes::absent){const u32 at=c.state.layout.diffuse;u32 a,b;std::memcpy(&a,in+at,4);std::memcpy(&b,out+at,4);b=color(a,b,weight,((fields&8)?7:0)|((fields&16)?8:0));std::memcpy(out+at,&b,4);}
    if((fields&96)&&s.sprite==before.sprite&&c.state.layout.uv!=VertexAttributes::absent)for(u32 j=0;j<2;j++){const u32 at=c.state.layout.uv+j*4;float a,b;std::memcpy(&a,in+at,4);std::memcpy(&b,out+at,4);const auto address=j?c.state.pipeline.addressV:c.state.pipeline.addressU;const auto previousAddress=j?old.state.pipeline.addressV:old.state.pipeline.addressU;if(address==previousAddress)b=presentation_uv(a,b,weight,address,fields&32);std::memcpy(out+at,&b,4);}
   }
   if(!c.state.layout.screen&&c.samples.size()==1){renderer.state.pipeline.textureFactor=color(old.state.pipeline.textureFactor,c.state.pipeline.textureFactor,weight,((fields&8)?7:0)|((fields&16)?8:0));if((fields&96)&&s.sprite==before.sprite)renderer.state.matrix[3]=presentation_texture_matrix(old.state.matrix[3],c.state.matrix[3],weight,c.state.pipeline.addressU,c.state.pipeline.addressV,fields&32,c.state.pipeline.addressU==old.state.pipeline.addressU,c.state.pipeline.addressV==old.state.pipeline.addressV);}
   if(!c.state.layout.screen&&c.samples.size()==1&&geometry){for(u32 j=0;j<16;j++)renderer.state.matrix[0][j]=mix(old.state.matrix[0][j],c.state.matrix[0][j],weight);}
   if(c.camera&&old.camera&&c.samples.size()==1&&(!frozen||!s.world)){for(u32 k=1;k<3;k++)for(u32 j=0;j<16;j++)renderer.state.matrix[k][j]=mix(old.state.matrix[k][j],c.state.matrix[k][j],weight);}
  }
  draw(renderer,c,data);
 }
 renderer.flush();renderer.state=saved;renderer.present(1);return true;
}
}
