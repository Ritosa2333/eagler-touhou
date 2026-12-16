#include "ResourceImages.hpp"
#ifdef TH12_NATIVE_THCRAP
#include "WebLanguagePack.hpp"
#endif
#if !defined(TH12_ENABLE_THPRAC) || !TH12_ENABLE_THPRAC
#define STB_IMAGE_IMPLEMENTATION
#endif
#define STBI_ONLY_PNG
#define STBI_NO_STDIO
#define STBI_MAX_DIMENSIONS 8192
#include "third_party/stb_image.h"
namespace th12host {
bool apply_texture_overrides(AnmFile& file,std::string& error){
    for(size_t i=0;i<file.entries.size();++i){
        const auto& paths=host::paths();
        const auto filename=file.name+"-"+std::to_string(i)+".png";
        const auto name="overrides/"+filename;
        auto path=paths.language_file(name);
        u32 expected_width=0,expected_height=0;
#ifdef TH12_NATIVE_THCRAP
        if(const auto* texture=localized_texture(filename)){
            path=paths.language_file("textures/"+filename);
            expected_width=texture->width;
            expected_height=texture->height;
        }
#endif
        if(!host::exists(path)){
            if(expected_width)continue;
            path=paths.data_file(name.c_str());
            if(!host::exists(path))continue;
        }
        std::vector<u8> bytes;
        int width=0,height=0,channels=0;
        const bool valid=host::read_file(path,bytes,64*1024*1024)&&
            stbi_info_from_memory(bytes.data(),int(bytes.size()),&width,&height,&channels)&&
            width>0&&height>0&&width<=8192&&height<=8192&&
            (!expected_width||(u32(width)==expected_width&&u32(height)==expected_height));
        auto* pixels=valid?stbi_load_from_memory(bytes.data(),int(bytes.size()),&width,&height,&channels,4):nullptr;
        if(!pixels){
            if(expected_width){host::log("Ignoring invalid language texture: %s",filename.c_str());continue;}
            error="Invalid PNG texture override";return false;
        }
        auto& entry=file.entries[i];entry.has_image=true;entry.texture_width=unsigned(width);entry.texture_height=unsigned(height);
        entry.rgba.assign(pixels,pixels+size_t(width)*height*4);stbi_image_free(pixels);
    }
    return true;
}
}
