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
 const bool localized=EM_ASM_INT({return !!Module.th075Language;});useChinese=localized||FileResources::chinese();
 if(useChinese){
  if(!FileResources::read_file(localized?"/thcrap/th075/fonts/localized-glyphs.bin":"/fonts/chinese-glyphs.bin",bytes)||!chineseBank.load(bytes.data(),bytes.size())){
   error="Chinese font bank unavailable: "+chineseBank.error;return false;
  }
  std::remove("/fonts/chinese-glyphs.bin");
 }
 return true;
}
u32 FontDevice::create(const std::string& text,const TextRasterOptions& options){const u32 handle=graphics.create_surface(options.width,options.height);if(!handle)return 0;if(!write(handle,text,options)){graphics.destroy(handle);return 0;}return handle;}
bool FontDevice::write(u32 handle,const std::string& text,const TextRasterOptions& options){std::vector<u8> pixels;TextRaster raster(bank,useChinese?&chineseBank:nullptr);if(options.bytesPerPixel!=4||!raster.render(text,options,pixels)){error=raster.error;return false;}if(!graphics.update_pixels(handle,pixels.data(),u32(pixels.size()))){error="Unable to update text surface";return false;}return true;}
}
