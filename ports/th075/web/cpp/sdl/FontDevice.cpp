#include "FontDevice.hpp"
#include "FileResources.hpp"
#include <emscripten.h>
#include <cstdio>
namespace th075::sdl {
bool FontDevice::initialize(){
 std::vector<u8> bytes;
 if(!FileResources::read_file("/fonts/cp932.bin",bytes)||!fonts.initialize(bytes.data(),bytes.size())){
  error="Shared Gothic font or CP932 mapping unavailable";return false;
 }
 bank.renderer(&fonts,[](void* owner,u16 height,u16 code,GlyphOutline& out){
  constexpr u16 heights[]{12,16,20,24,32};
  for(u32 index=0;index<5;++index)if(heights[index]==height){
   eagler::text::RuntimeFontRaster::GlyphView view;
   if(!static_cast<eagler::text::RuntimeFontRaster*>(owner)->glyphView(code,index,view))return false;
   out={u16(view.width),u16(view.height),u16(view.stride),i16(view.left),i16(view.top),view.alpha,255};return true;
  }
  return false;
 });
 useChinese=EM_ASM_INT({return !!Module.th075Language;});
 if(useChinese){
  localizedEncoding.resize(65536);
  char fontPath[256]{};
  const bool valid=EM_ASM_INT({
   try{
    const options=JSON.parse(FS.readFile('/thcrap/th075/localization/options.json',{encoding:'utf8'}));
    if(options.schema!=='th075-localization/2')return 0;
    stringToUTF8(options.fontFile,$1,$2);
    for(const [code,unicode]of options.encoding)HEAPU32[($0>>>2)+code]=unicode;
    return 1;
   }catch{return 0;}
  },localizedEncoding.data(),fontPath,sizeof(fontPath));
  if(!valid||!localizedFonts.initializeUnicode(fontPath,"/msgothic.ttc")){
   error="Language font or encoding unavailable; update the language pack";return false;
  }
  chineseBank.renderer(this,[](void* owner,u16 height,u16 code,GlyphOutline& out){
   auto& self=*static_cast<FontDevice*>(owner);
   constexpr u16 heights[]{12,16,20,24,32};
   for(u32 index=0;index<5;++index)if(heights[index]==height){
    eagler::text::RuntimeFontRaster::GlyphView view;
    const auto unicode=self.localizedEncoding[code];
    if(!unicode||!self.localizedFonts.unicodeGlyphView(unicode,index,view))return false;
    out={u16(view.width),u16(view.height),u16(view.stride),i16(view.left),i16(view.top),view.alpha,255};return true;
   }
   return false;
  });
 }
 return true;
}
u32 FontDevice::create(const std::string& text,const TextRasterOptions& options){const u32 handle=graphics.create_surface(options.width,options.height);if(!handle)return 0;if(!write(handle,text,options)){graphics.destroy(handle);return 0;}return handle;}
bool FontDevice::write(u32 handle,const std::string& text,const TextRasterOptions& options){std::vector<u8> pixels;TextRaster raster(bank,useChinese?&chineseBank:nullptr);if(options.bytesPerPixel!=4||!raster.render(text,options,pixels)){error=raster.error;return false;}if(!graphics.update_pixels(handle,pixels.data(),u32(pixels.size()))){error="Unable to update text surface";return false;}return true;}
}
