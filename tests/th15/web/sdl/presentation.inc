#include "cpp/sdl/PresentationFrame.cpp"
#include <limits>
namespace th15::sdl {
namespace {
float submitted_x=0, submitted_alpha=1;

bool observe_presentation(float alpha){
 auto& frame=app->graphics.presentation;
 const bool paused=app->pause&&app->pause->state.screen!=PauseScreen::Inactive;
 const auto identity=app->scene()?uintptr_t(&app->scene()->battle.player->visuals.root):0;
 submitted_alpha=alpha;
 submitted_x=std::numeric_limits<float>::quiet_NaN();
 return frame.present_packets(app->graphics.backend,alpha,paused,true,
  [identity](auto& renderer,const PresentationFrame::Command& command,const void* data){
   for(const auto& sample:command.samples){
    const auto offset=sample.first*command.stride;
    if(std::get<0>(sample.key)==identity&&offset+sizeof(float)<=command.bytes.size())
     std::memcpy(&submitted_x,static_cast<const u8*>(data)+offset,sizeof(float));
   }
   draw_packet(renderer,command,data);
  });
}
}
std::array<float,6> reference(const PresentationFrame& frame, uintptr_t identity){
 std::array<float,6> result{};result[5]=submitted_alpha;
 for(const auto& c:frame.current)for(const auto& s:c.samples)if(std::get<0>(s.key)==identity&&s.first*c.stride+4<=c.bytes.size()){
  std::memcpy(&result[1],c.bytes.data()+s.first*c.stride,4);result[2]=submitted_x;result[3]=float(std::get<1>(s.key));
  for(const auto& old:frame.previous)for(const auto& before:old.samples)if(before.key==s.key&&before.first*old.stride+4<=old.bytes.size()){std::memcpy(&result[0],old.bytes.data()+before.first*old.stride,4);result[4]=1;return result;}
}return result;
}
std::array<float,6> background_diagnostics(const PresentationFrame& frame){
 std::array<float,6> result{};
 for(const auto& c:frame.current)if(c.camera&&!c.clear){
  ++result[0];if(c.samples.size()>1)++result[1];
  for(const auto& s:c.samples){
   const auto found=std::lower_bound(frame.endpoints.begin(),frame.endpoints.end(),s.key,[](const auto& a,const PresentationFrame::Key& key){return a.first<key;});
   if(found==frame.endpoints.end()||found->first!=s.key)continue;
   const auto& old=frame.previous[found->second.first];if(!old.camera)continue;++result[2];
   for(u32 k=1;k<3;k++)for(u32 j=0;j<16;j++){
    const float delta=std::abs(c.state.matrix[k][j]-old.state.matrix[k][j]);
    result[3]=std::max(result[3],delta);if(delta>=128)++result[4];
   }
   const auto& before=old.samples[found->second.second];
   if((s.fields|before.fields)&32)for(u32 j=8;j<=9;j++){
    const auto address=j==8?c.state.pipeline.addressU:c.state.pipeline.addressV;
    if(address==touhou::graphics::Address::Repeat&&std::abs(c.state.matrix[3][j]-old.state.matrix[3][j])>.5f){
     ++result[5];
     const auto half=presentation_texture_matrix(old.state.matrix[3],c.state.matrix[3],.5f,c.state.pipeline.addressU,c.state.pipeline.addressV,true);
     if(std::abs(half[j]-old.state.matrix[3][j])>.25001f)result[5]=-100000;
    }
   }
  }
 }return result;
}
}
