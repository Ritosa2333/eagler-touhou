#include <eagler/text/RuntimeFontRaster.hpp>
#include <array>
#include <cassert>
#include <cstdio>
#include <vector>
struct Image {unsigned width=256,height=96,pitch=512;std::vector<std::uint8_t> pixels=std::vector<std::uint8_t>(512*96);};
int main(){
    std::array<std::uint8_t,131072> mapping{};
    auto set=[&](unsigned index,unsigned code){mapping[index*2]=code&255;mapping[index*2+1]=code>>8;};
    for(unsigned i=0;i<65536;++i)set(i,0x30fb);
    for(unsigned i=0;i<128;++i)set(i,i);
    for(unsigned i=0;i<700;++i)set(0x8140+i,0x3000+i);
    set(0x82a0,0x3042);set(0x8145,0x30fb);
    eagler::text::RuntimeFontRaster raster{{32,400},{15,700}};
    assert(!raster.initialize(mapping.data(),mapping.size()-1));
    assert(raster.initialize(mapping.data(),mapping.size()));
    eagler::text::RuntimeFontRaster::GlyphView view;
    assert(!raster.glyphView('A',2,view));
    assert(raster.glyphView('A',0,view));
    assert(view.width>0&&view.height>0&&view.stride>=view.width&&view.alpha);
    const std::vector<std::uint8_t> original(view.alpha,view.alpha+view.stride*view.height);
    const auto cached=raster.cachedGlyphs();
    assert(raster.glyphView('A',0,view));
    assert(raster.cachedGlyphs()==cached);
    assert(std::equal(original.begin(),original.end(),view.alpha));
    eagler::text::RuntimeFontRaster unicode{{32,400}};
    assert(unicode.initializeUnicode("/msgothic.ttc"));
    assert(!unicode.glyphView('A',0,view));
    assert(!unicode.unicodeGlyphView(0xd800,0,view));
    assert(!unicode.unicodeGlyphView(0x110000,0,view));
    assert(unicode.unicodeGlyphView('A',0,view));
    assert(original==std::vector<std::uint8_t>(view.alpha,view.alpha+view.stride*view.height));
    assert(raster.glyphView(0xffa6,0,view));
    const auto halfwidth=raster.cachedGlyphs();
    assert(raster.glyphView(0xa6,0,view)&&raster.cachedGlyphs()==halfwidth);
    Image image;assert(!raster.draw(image,0,0,2,0xffffff,"A"));
    assert(raster.draw(image,0,0,0,0xffffff,"Title"));
    assert(raster.draw(image,0,36,1,0xffffff,std::string("\x82\xa0")));
    Image kana,dot;
    assert(raster.draw(kana,0,0,0,0xffffff,std::string("\x82\xa0")));
    assert(raster.draw(dot,0,0,0,0xffffff,std::string("\x81\x45")));
    assert(kana.pixels!=dot.pixels);
    bool visible=false;for(auto pixel:image.pixels)visible|=pixel!=0;assert(visible);
    const auto before=image.pixels;const auto glyphs=raster.cachedGlyphs();
    std::fill(image.pixels.begin(),image.pixels.end(),0);
    assert(raster.draw(image,0,0,0,0xffffff,"Title"));assert(raster.draw(image,0,36,1,0xffffff,std::string("\x82\xa0")));
    assert(image.pixels==before&&raster.cachedGlyphs()==glyphs);
    for(unsigned i=0;i<700;++i){const unsigned code=0x8140+i;if(!raster.draw(image,-4,-4,0,0x1234ff,std::string{char(code>>8),char(code)})){std::fprintf(stderr,"Glyph probe failed at U+%04x: %s\n",0x3000+i,SDL_GetError());return 1;}}
    assert(raster.cachedGlyphs()<=512&&raster.cachedBytes()<=2*1024*1024);
    std::printf("Runtime fonts: CP932, Japanese glyphs, multiple sizes, repeatability, clipping and bounded cache PASS (%zu glyphs, %zu bytes)\n",raster.cachedGlyphs(),raster.cachedBytes());
}
