#include "Platform.hpp"
#include "Graphics.hpp"
#include "../third_party/imgui/imgui.h"
#include "../third_party/imgui/imgui_internal.h"
#include "Localization.hpp"
#include <unordered_map>
namespace th5w::web {
#ifdef __EMSCRIPTEN__
extern "C" EMSCRIPTEN_KEEPALIVE void th04_wheel(float delta){
 if(ImGui::GetCurrentContext())ImGui::GetIO().MouseWheel+=delta;
}
#endif
int CellWidth(unsigned c);
void RasterPracticeGlyph(unsigned codepoint,unsigned char* rgba);
void ReserveLabels(ImFontAtlas& fonts,ImFontGlyphRangesBuilder& labels) {
 for(auto* t=locale::Table();t->source;++t){
  labels.AddText(t->source);
  labels.AddText(t->japanese);
  labels.AddText(t->english);
  labels.AddText(t->traditional);
 }
 labels.AddText(u8"\u7b80\u4f53\u4e2d\u6587\u7e41\u9ad4\u4e2d\u6587\u65e5\u672c\u8a9e");
 // Includes stage names, HUD labels, and hints registered by practice::Initialize.
 for(const auto& item:locale::Buffers())labels.AddText(item.first.c_str());
 fonts.Flags|=ImFontAtlasFlags_NoPowerOfTwoHeight;
 for(int c=32;c<=65535;++c){
  if(c>=127 && !labels.GetBit(c))continue;
  const int width=CellWidth(c);
  fonts.AddCustomRectFontGlyph(fonts.Fonts[0],ImWchar(c),width,16,width);
 }
}
namespace {
// Upload a cell when its first quad reaches a draw list.
std::unordered_map<int,unsigned> pending;
void IndexLabels(ImFontAtlas& fonts){
 pending.clear();
 for(const auto& r:fonts.CustomRects)
  if(r.Font && r.IsPacked()){
   pending.emplace(r.Y*fonts.TexWidth+r.X,r.GlyphID);
#ifdef __EMSCRIPTEN__
   // Counter the 480-to-400 UI projection only for glyphs, keeping 16 complete rows.
   auto& glyph=r.Font->Glyphs[r.Font->IndexLookup[r.GlyphID]];
   glyph.Y0=8-8*480.f/400;
   glyph.Y1=8+8*480.f/400;
#endif
  }
}
void UploadLabels(ImDrawData& data,GLuint texture){
 auto& fonts=*ImGui::GetIO().Fonts;
 static std::string language;
 if(language!=locale::PracticeLanguage()){
  language=locale::PracticeLanguage();
  IndexLabels(fonts);
 }
 if(pending.empty())return;
 glBindTexture(GL_TEXTURE_2D,texture);
 for(int i=0;i<data.CmdListsCount;++i){
  const auto& vertices=data.CmdLists[i]->VtxBuffer;
  // Only test top-left corners. Adjacent packed glyphs share UV edges.
  for(int j=0;j+2<vertices.Size;++j){
   const auto& vertex=vertices[j];
   if(vertices[j+1].uv.y!=vertex.uv.y || vertices[j+1].uv.x<=vertex.uv.x ||
      vertices[j+2].uv.y<=vertex.uv.y)continue;
   int x=int(vertex.uv.x*fonts.TexWidth+0.5f), y=int(vertex.uv.y*fonts.TexHeight+0.5f);
   auto found=pending.find(y*fonts.TexWidth+x);
   if(found==pending.end())continue;
   alignas(4) unsigned char rgba[16*16*4];
   RasterPracticeGlyph(found->second,rgba);
   glTexSubImage2D(GL_TEXTURE_2D,0,x,y,CellWidth(found->second),16,GL_RGBA,GL_UNSIGNED_BYTE,rgba);
   pending.erase(found);
  }
 }
}
}
void BeginPointerFrame();
static GLuint atlas=0;static double previous=0;
void InitializeUI(){auto& io=ImGui::GetIO();io.DisplaySize=ImVec2(640,480);io.BackendPlatformName="th04-browser";io.BackendRendererName="th04-gles2";
 const int map[]={VK_TAB,VK_LEFT,VK_RIGHT,VK_UP,VK_DOWN,VK_PRIOR,VK_NEXT,VK_HOME,VK_END,45,VK_DELETE,VK_BACK,VK_SPACE,VK_RETURN,VK_ESCAPE,13,'A','C','V','X','Y','Z'};
 for(int i=0;i<ImGuiKey_COUNT&&i<int(sizeof(map)/sizeof(map[0]));i++)io.KeyMap[i]=map[i];
 unsigned char* data;int w,h;io.Fonts->GetTexDataAsRGBA32(&data,&w,&h);glGenTextures(1,&atlas);glBindTexture(GL_TEXTURE_2D,atlas);glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA,w,h,0,GL_RGBA,GL_UNSIGNED_BYTE,data);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);io.Fonts->SetTexID((ImTextureID)(uintptr_t)atlas);previous=emscripten_get_now();
 IndexLabels(*io.Fonts);
}
void ShutdownUI(){if(atlas)glDeleteTextures(1,&atlas);atlas=0;}
void BeginUI(){SampleUIKeys();BeginPointerFrame();
 // SetKeyboardFocusHere can place the first practice slider in numeric
 // edit mode. Release that editor before the game samples Z/X this frame.
 auto& ctx=*GImGui;
 if(ctx.TempInputId && ctx.TempInputId==ctx.ActiveId &&
    (ctx.IO.KeysDown['Z'] || ctx.IO.KeysDown['X']))ImGui::ClearActiveID();
 double now=emscripten_get_now();ImGui::GetIO().DeltaTime=float((now-previous)/1000);if(ImGui::GetIO().DeltaTime<=0)ImGui::GetIO().DeltaTime=1.f/56;previous=now;}
void EndUI(){auto* data=ImGui::GetDrawData();if(!data)return;
 glPushAttrib(GL_ALL_ATTRIB_BITS);glEnable(GL_BLEND);glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);glDisable(GL_DEPTH_TEST);glDisable(GL_POLYGON_STIPPLE);glEnable(GL_TEXTURE_2D);glEnable(GL_SCISSOR_TEST);glPolygonMode(GL_FRONT_AND_BACK,GL_FILL);glTexEnvf(GL_TEXTURE_ENV,GL_TEXTURE_ENV_MODE,GL_MODULATE);glColorMask(1,1,1,1);
 UploadLabels(*data,atlas);
 glMatrixMode(GL_PROJECTION);glPushMatrix();glLoadIdentity();
#ifdef __EMSCRIPTEN__
 // Practice windows use the full 480-line layout, including both margins.
 glOrtho(0,640,528,-48,-1,1);
 const auto clipY=[](float y){return 40+int(y*400/480);};
 const auto clipHeight=[&](float top,float bottom){return clipY(480-top)-clipY(480-bottom);};
#else
 glOrtho(0,640,480,0,-1,1);
 const auto clipY=[](float y){return int(y);};
 const auto clipHeight=[](float top,float bottom){return int(bottom-top);};
#endif
 glMatrixMode(GL_MODELVIEW);glPushMatrix();glLoadIdentity();
 for(int list=0;list<data->CmdListsCount;list++){const auto* commands=data->CmdLists[list];for(const auto& cmd:commands->CmdBuffer){if(cmd.UserCallback){if(cmd.UserCallback!=ImDrawCallback_ResetRenderState)cmd.UserCallback(commands,&cmd);continue;}glScissor(int(cmd.ClipRect.x),clipY(480-cmd.ClipRect.w),int(cmd.ClipRect.z-cmd.ClipRect.x),clipHeight(cmd.ClipRect.y,cmd.ClipRect.w));glBindTexture(GL_TEXTURE_2D,(GLuint)(uintptr_t)cmd.TextureId);glBegin(GL_TRIANGLES);for(unsigned n=0;n<cmd.ElemCount;n++){const auto& vertex=commands->VtxBuffer[commands->IdxBuffer[cmd.IdxOffset+n]+cmd.VtxOffset];const auto c=vertex.col;glColor4f((c&255)/255.f,((c>>8)&255)/255.f,((c>>16)&255)/255.f,(c>>24)/255.f);glTexCoord2f(vertex.uv.x,vertex.uv.y);glVertex2f(vertex.pos.x,vertex.pos.y);}glEnd();}}
 glPopMatrix();glMatrixMode(GL_PROJECTION);glPopMatrix();glPopAttrib();
}
}
