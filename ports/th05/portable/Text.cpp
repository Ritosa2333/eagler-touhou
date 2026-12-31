#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
#include "Platform.hpp"
#include "Bitmap.hpp"
#else
#include <windows.h>
#endif
#include "GameText.hpp"
#include <unordered_map>
#include <sstream>
#include "../Game/Game.h"
#include "../gameLib/Graphic/PC98Font.h"
#include "../gameLib/Graphic/2DImage.h"
#include "../gameLib/CommonFunction/CommonFunctionGraphic.h"
#include <map>
#include <list>
#include <string>
#ifdef __EMSCRIPTEN__
EM_JS(void,raster_cells,(const void* ptr,int size,int codepage,int out,int width,int chinese,int ui,int fontSize),{
 const stats=Module.eaglerFontStats || (Module.eaglerFontStats={strings:0,practiceGlyphs:0});
 let text="";
 if(codepage===12000){
   for(let i=0;i<size;++i)text+=String.fromCodePoint(HEAPU32[(ptr>>2)+i]);
 }else{
   const encoding=codepage===932?'shift_jis':codepage===936?'gbk':'utf-8';
   text=new TextDecoder(encoding).decode(HEAPU8.subarray(ptr,ptr+size));
 }
 if(ui)++stats.practiceGlyphs;else ++stats.strings;
 Module.eaglerFontCells.raster(HEAPU32.subarray(out>>2,(out>>2)+width*16),text,width,chinese,ui,fontSize);
});
#else
void raster_cells(const void*,int,int,intptr_t,int,bool,bool,int);
#endif
static void th05_raster_text(const void* ptr,int size,int codepage,intptr_t out,int width,int fontSize=16){
 const bool chinese=codepage==936 || ((codepage==12000 || codepage==65001) && th5w::locale::LanguageIndex(th5w::locale::GameLanguage())>=2);
 raster_cells(ptr,size,codepage,out,width,chinese,false,fontSize);
}
namespace th5w { namespace web {
#ifdef __EMSCRIPTEN__
EM_JS(int, menu_label, (const wchar_t* text, unsigned char* pixels), {
 let label="";
 for(let i=text>>2;HEAPU32[i];++i)label+=String.fromCodePoint(HEAPU32[i]);
 return Module.eaglerFontCells.menuLabel(label, pixels ? HEAPU32.subarray(pixels>>2) : null);
});
#endif
C2DImage* MenuText(const wchar_t* text){
#ifdef __EMSCRIPTEN__
 const int width=menu_label(text,nullptr);
 if(width){
  auto* image=C2DImage::Create2DImage(width,16);
  menu_label(text,image->GetDataPointer());
  image->UploadToTexture();
  return image;
 }
#endif
 return WideText(text,false);
}
int CellWidth(unsigned c){return c<128 || (c>=0xff61 && c<=0xff9f) ? 8 : 16;}
void RasterPracticeGlyph(unsigned codepoint,unsigned char* rgba){
 const auto& lang=locale::PracticeLanguage();
 const wchar_t c=static_cast<wchar_t>(codepoint);
 raster_cells(&c,1,12000,reinterpret_cast<intptr_t>(rgba),CellWidth(c),lang=="zh-CN" || lang=="lang_zh-hans" || locale::Traditional(lang),true,16);
}
}}
namespace th5w {
CPC98Font::CPC98Font(){}CPC98Font::~CPC98Font(){}
namespace {struct TextEntry{C2DImage* image;std::list<std::string>::iterator age;};std::map<std::string,TextEntry> textCache;std::list<std::string> textAge;
void Quad(GLuint texture,int width,int height,float x,float y,float sx,float sy,float tw,float th,float r,float g,float b,float alpha,float scale=1){
 glMatrixMode(GL_PROJECTION);glPushMatrix();glLoadIdentity();gluOrtho2D(0,640,0,480);glMatrixMode(GL_MODELVIEW);glPushMatrix();glLoadIdentity();glEnable(GL_TEXTURE_2D);glBindTexture(GL_TEXTURE_2D,texture);glTexEnvf(GL_TEXTURE_ENV,GL_TEXTURE_ENV_MODE,GL_MODULATE);glDisable(GL_DEPTH_TEST);glEnable(GL_BLEND);glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);glColor4f(r,g,b,alpha);glBegin(GL_QUADS);glTexCoord2f(sx,sy);glVertex2f(x,y);glTexCoord2f(sx+tw,sy);glVertex2f(x+width*scale,y);glTexCoord2f(sx+tw,sy+th);glVertex2f(x+width*scale,y+height*scale);glTexCoord2f(sx,sy+th);glVertex2f(x,y+height*scale);glEnd();glPopMatrix();glMatrixMode(GL_PROJECTION);glPopMatrix();
}
}
void CPC98Font::FinalizeCache(){for(auto& pair:textCache)pair.second.image->Destroy();textCache.clear();textAge.clear();}
namespace locale {
const char* Line(const std::string& key,int* glyphs){
 struct Row {const char *key,*en,*zh,*tw,*ja;int glyphs=0;};
 static constexpr Row rows[]={
#include "GameText.inc"
 };
 static const auto index=[](){
  std::unordered_map<std::string,const Row*> entries;
  for(auto& row:rows)entries.emplace(row.key,&row);
  return entries;
 }();
 const auto i=index.find(key);
 if(i==index.end())return nullptr;
 const auto& row=*i->second;
 if(glyphs)*glyphs=row.glyphs;
 switch(LanguageIndex(GameLanguage())){
 case 1:return row.en;
 case 2:return row.zh;
 case 3:return row.tw;
 default:return row.ja;
 }
}

// Keep waits, skipped text and input sampling tied to the original script.
std::string Reveal(const std::string& text,int visible,int total){
 if(visible>=total)return text;
 auto start=[](unsigned char c){return c!='\n' && (c&0xc0)!=0x80;};
 int length=0;
 for(auto c:text)if(start(c))++length;
 int limit=(length*visible+total-1)/total;
 for(size_t i=0;i<text.size();++i)
  if(start(text[i]) && !limit--)return text.substr(0,i);
 return text;
}

int Pixels(const std::string& s,int fontSize){
 int pixels=0;
 for(size_t pos=0;pos<s.size();){
  unsigned c=static_cast<unsigned char>(s[pos++]);
  if(c>=128){
   int n=c<224?1:c<240?2:3;
   c&=0x7f>>(n+1);
   while(n-- && pos<s.size())c=c*64+(s[pos++]&63);
  }
  pixels+=web::CellWidth(c);
 }
 return pixels*fontSize/16;
}

static C2DImage* Cached(const std::string& bytes,int width,int cp,int weight,int fontSize=16){
 const std::string key=std::to_string(fontSize)+":"+std::to_string(cp)+":"+std::to_string(weight)+":"+GameLanguage()+":"+bytes;
 auto it=textCache.find(key);
 if(it!=textCache.end()){
  textAge.splice(textAge.begin(),textAge,it->second.age);
  return it->second.image;
 }
 if(textCache.size()>=512){
  auto old=textCache.find(textAge.back());
  old->second.image->Destroy();
  textCache.erase(old);
  textAge.pop_back();
 }
 auto* image=C2DImage::Create2DImage(width,16);
 auto* p=image->GetDataPointer();
 th05_raster_text(bytes.data(),int(bytes.size()),cp,reinterpret_cast<intptr_t>(p),width,fontSize);
 // Apply the original horizontal stroke weights to the runtime mask.
 if(weight)for(int y=0;y<16;y++){
  auto* row=p+y*width*4+3;
  for(int pass=0;pass<(weight==3?2:1);++pass){
   for(int x=0;x+1<width;++x){
    auto* pixel=row+x*4;
    if(weight==1 || !x || !pixel[-4])pixel[0]|=pixel[4];
   }
  }
 }
 image->UploadToTexture();
 textAge.push_front(key);
 textCache.emplace(key,TextEntry{image,textAge.begin()});
 return image;
}

void Print(const std::string& text,int x,int y,float r,float g,float b,int weight,float alpha,int fontSize){
 std::istringstream lines(text);
 std::string line;
 while(std::getline(lines,line)){
  if(!line.empty()){
   auto* image=Cached(line,Pixels(line,fontSize),65001,weight,fontSize);
   GLint w,h;
   glBindTexture(GL_TEXTURE_2D,image->GetTexID());
   glGetTexLevelParameteriv(GL_TEXTURE_2D,0,GL_TEXTURE_WIDTH,&w);
   glGetTexLevelParameteriv(GL_TEXTURE_2D,0,GL_TEXTURE_HEIGHT,&h);
   Quad(image->GetTexID(),image->m_width,16,x,480-y-16,0,0,float(image->m_width)/w,16.f/h,r,g,b,alpha);
  }
  y+=16;
 }
}
}
bool CPC98Font::DrawString(char* text,int count,int x,int y,float r,float g,float b,float alpha,bool upper,float scale){
 if(!text)return false;std::string bytes;for(int n=0;n<count&&*text;n++){unsigned char c=*text++;bytes.push_back(c);if((CGame::GVar().m_textCodePage==936?(c>=0x81&&c<=0xfe):(c>=0x81&&c<=0x9f||c>=0xe0&&c<=0xfc))&&*text)bytes.push_back(*text++);}
 if(bytes.empty())return true;
 if(!locale::Japanese() && upper && scale==1 && bytes.size()>2 && static_cast<unsigned char>(bytes[0])>=128){
  if(auto* line=locale::Line(locale::Key(bytes.c_str()))){
   locale::Print(line,x,y,r,g,b,0,alpha);
   return true;
  }
 }
 auto* image=locale::Cached(bytes,int(bytes.size())*8,CGame::GVar().m_textCodePage,0);
 GLint w,h;glBindTexture(GL_TEXTURE_2D,image->GetTexID());glGetTexLevelParameteriv(GL_TEXTURE_2D,0,GL_TEXTURE_WIDTH,&w);glGetTexLevelParameteriv(GL_TEXTURE_2D,0,GL_TEXTURE_HEIGHT,&h);Quad(image->GetTexID(),image->m_width,16,x,upper?480-y-16*scale:y,0,0,float(image->m_width)/w,16.f/h,r,g,b,alpha,scale);return true;
}
#if defined(__EMSCRIPTEN__) || defined(TH05_PORTABLE)
bool CCommonFunctionGraphic::LoadBinaryImageFile(C2DImage** result,unsigned char transparent[3],const char* path){auto bitmap=web::ReadBitmap(path);if(!bitmap.width)return false;if(transparent)for(size_t i=0;i<bitmap.rgba.size();i+=4)if(!memcmp(bitmap.rgba.data()+i,transparent,3))bitmap.rgba[i+3]=0;auto* image=C2DImage::Create2DImage(bitmap.width,bitmap.height);memcpy(image->GetDataPointer(),bitmap.rgba.data(),bitmap.rgba.size());image->UploadToTexture();*result=image;return true;}
#endif
namespace web {
C2DImage* WideText(const wchar_t* text,bool translate){if(!text||!*text)return nullptr;auto translated=translate?locale::GameText(text):std::wstring(text);int size=translated.size(),width=0;for(auto c:translated)width+=CellWidth(c);auto* image=C2DImage::Create2DImage(width,16);th05_raster_text(translated.c_str(),size,12000,reinterpret_cast<intptr_t>(image->GetDataPointer()),image->m_width);image->UploadToTexture();return image;}
}
}
