// With no arguments use an artificial MSG. Supplying a retail archive,
// extracted web pack and prepare-native-language output checks real data too.
#include "WebLanguagePack.hpp"
#include "Archive.hpp"
#include "ExeTables.hpp"
#include "TitlePresentation.hpp"
#include <nlohmann/json.hpp>
#include <chrono>
#include <filesystem>
#include <iostream>

namespace {
using namespace th12host;
using Json=nlohmann::json;

void check(bool value,const std::string& reason){
    if(!value)throw std::runtime_error(reason);
}

void fixture(){
    const std::string name="st01_00a.msg";
    const std::vector<u8> original{1,0,0,0,12,0,0,0,42,0,0,0,1,0,15,4,0,0,0,0,2,0,0,0};
    const auto file="th12-overlay-"+std::to_string(std::chrono::steady_clock::now().time_since_epoch().count())+".dat";
    check(host::write_file(file,Archive::build_for_tests({{name,original}},true)),"write fixture");
    struct Cleanup {std::string file;~Cleanup(){std::error_code ec;std::filesystem::remove(file,ec);}} cleanup{file};
    Archive archive;
    check(archive.open(file),archive.error);
    Json pack=Json::parse(R"({
        "schema":"th12-localization-overlay/2","game":"th12","language":"lang_en","sourceKind":"thcrap",
        "sourceExeSha256":"99907258b44ea25be41fb4e607cbe7f64b79021148d9fb95a9a7ebf979095417",
        "spells":{"0":{"sourceHex":"4142","text":"New title"}},
        "dialogue":{},"dialoguePatches":{},"endingPatches":{},"musicComments":{},
        "textures":{"title-0.png":{"path":"/thcrap/th12/textures/title-0.png","semantics":"replace","width":32,"height":16}}
    })");
    const auto record=Json::parse(R"({"op":15,"time":1,"utf8Hex":"41","sourceHex":"41","text":"A","byteLength":1,"byteWidths":[1]})");
    pack["dialogue"][name]["0:41"]=record;
    auto& patch=pack["dialoguePatches"][name];
    patch["sourceSha256"]=sha256_hex(original.data(),original.size());
    auto& anchor=patch["entries"][0]["anchors"][0];
    anchor["offset"]=20;
    anchor["texts"][0]=record;
    auto read=[&](){
        WebLanguagePack output;
        const auto json=pack.dump();
        std::vector<MusicTrackInfo> tracks;
        output.read({json.begin(),json.end()},archive,tracks);
        return output;
    };
    const auto output=read();
    const std::vector<u8> expected{1,0,0,0,12,0,0,0,42,0,0,0,1,0,15,4,0x36,0x7e,0x95,0xbc,2,0,0,0};
    check(output.messages.at(name)==expected,"original flags, timing, text encryption and terminator");
    check(output.dialogue.at(name).at("A").byte_widths==std::vector<u32>{1},"widths");
    check(output.strings.at(U"AB")==U"New title","spell");
    const auto rejected=[&](const char* reason){
        try{read();}
        catch(const std::exception& error){
            if(reason)check(std::string(error.what()).find(reason)!=std::string::npos,std::string(error.what())+" instead of "+reason);
            return;
        }
        throw std::runtime_error("invalid language pack was accepted");
    };
    const auto reject=[&](){rejected(nullptr);};
    check(output.textures.at("title-0.png").width==32,"texture descriptor");
    auto& texture=pack["textures"]["title-0.png"];
    texture["width"]=0;reject();texture["width"]=32;
    texture["path"]="/thcrap/th12/textures/title-1.png";reject();
    texture["path"]="/thcrap/th12/textures/title-0.png";
    anchor["texts"][0]["time"]=2;reject();
    anchor["texts"][0]=record;
    anchor["texts"][0]["op"]=25;reject();
    anchor["texts"][0]=record;
    anchor["skip"]=true;reject();
    anchor["skip"]=false;
    anchor["offset"]=19;reject();
    anchor["offset"]=20;
    const auto digest=patch["sourceSha256"];patch["sourceSha256"]=std::string(64,'0');reject();patch["sourceSha256"]=digest;
    auto& line=pack["dialogue"][name]["0:41"];
    for(const auto* field:{"text","sourceHex"}){
        const auto saved=line[field];line[field]="42";rejected("inconsistent dialogue text");line[field]=saved;
    }
    auto& emitted=anchor["texts"][0];
    for(const auto* field:{"text","utf8Hex"}){
        const auto saved=emitted[field];emitted[field]="42";rejected("inconsistent text payload");emitted[field]=saved;
    }
    const auto source=emitted["sourceHex"];emitted["sourceHex"]="42";rejected("invalid dialogue key");emitted["sourceHex"]=source;
    const auto length=emitted["byteLength"];emitted["byteLength"]=2;rejected("invalid dialogue lookup");emitted["byteLength"]=length;
}

std::vector<u8> file(const std::string& name){
    std::vector<u8> data;
    check(host::read_file(name,data,16*1024*1024),name);
    return data;
}

void compare(const std::string& retail,const std::string& web,const std::string& prepared){
    Archive archive;
    check(archive.open(retail),archive.error);
    std::vector<u8> comments;
    check(archive.read("musiccmt.txt",comments),"retail music comments");
    auto tracks=parse_music_comments(comments);
    WebLanguagePack pack;
    pack.read(file(web+"/overlay.json"),archive,tracks);
    for(const auto& [name,bytes]:pack.messages)
        check(file(prepared+"/messages/"+name)==bytes,name);
    const auto text=file(prepared+"/native-translations.bin");
    BinaryReader r(text);
    r.magic("TH12LOC2",8);
    const auto strings=r.word();
    check(strings==pack.strings.size(),"string count");
    for(u32 i=0;i<strings;++i){
        check(r.text().empty(),"unexpected string scope");
        const auto key=decode_utf8(r.text());
        check(pack.strings.at(key)==decode_utf8(r.text()),"spell or ending "+std::to_string(i));
    }
    const auto lines=r.word();
    size_t total=0;
    for(const auto& [_,records]:pack.dialogue)total+=records.size();
    check(lines==total,"dialogue count");
    for(u32 i=0;i<lines;++i){
        const auto scope=r.text(),source=r.text();
        const auto& line=pack.dialogue.at(scope).at(source);
        check(line.text==decode_utf8(r.text())&&line.byte_widths.size()==r.word(),scope+" text");
        for(const auto width:line.byte_widths)check(width==r.word(),scope+" widths");
    }
    check(r.word()==0&&r.ended(),"unexpected message views");
    const auto music=file(prepared+"/native-music.bin");
    BinaryReader m(music);m.magic("TH12MUS1",8);
    check(m.word()==tracks.size(),"music count");
    for(const auto& track:tracks){
        check(m.text()==track.id&&decode_utf8(m.text())==track.label&&decode_utf8(m.text())==track.title,track.id);
        check(m.word()==track.lines.size(),"music line count");
        for(const auto& line:track.lines)check(decode_utf8(m.text())==line,track.id+" comment");
    }
    ExeTables tables;
    check(m.ended()&&tables.load_prepared(file(prepared+"/native-tables.bin")),"music tables");
    check(tables.music_warning==pack.warning,"music warning");
    std::cout<<pack.messages.size()<<" MSG files | "<<strings<<" global strings | "<<lines
             <<" dialogue records | "<<tracks.size()<<" music tracks | "<<pack.warning.size()<<" warnings\n";
}
}

int main(int argc,char** argv){
    try{
        fixture();
        if(argc==4)compare(argv[1],argv[2],argv[3]);
        else if(argc!=1)return 2;
        return 0;
    }catch(const std::exception& e){
        std::cerr<<e.what()<<'\n';
        return 1;
    }
}
