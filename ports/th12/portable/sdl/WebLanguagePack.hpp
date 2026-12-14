#pragma once
#include "BinaryReader.hpp"
#include <unordered_map>

namespace th12host {
class Archive;
struct ExeTables;
struct MusicTrackInfo;

// Same inputs as src/localization/loader.mjs. Only local, verified data is
// consumed here. A failed import never publishes a partial translation table.
struct WebLanguagePack {
    struct Texture {u32 width,height;};
    std::unordered_map<std::string,Texture> textures;
    std::unordered_map<std::u32string,std::u32string> strings;
    std::unordered_map<std::string,std::unordered_map<std::string,DialogueTranslation>> dialogue;
    std::unordered_map<std::string,std::vector<u8>> messages;
    std::vector<std::string> warning;
    void read(const std::vector<u8>&,Archive&,std::vector<MusicTrackInfo>&);
};
void load_web_language(Archive&,ExeTables&,std::vector<MusicTrackInfo>&);
const WebLanguagePack::Texture* localized_texture(const std::string& name);
const std::vector<u8>* localized_resource(const std::string& name);
}
