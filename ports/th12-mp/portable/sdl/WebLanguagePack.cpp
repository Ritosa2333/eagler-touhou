#ifdef TH12_NATIVE_THCRAP
#include "WebLanguagePack.hpp"
#include "Archive.hpp"
#ifdef TH12_PREPARED_CONTENT
#include "Content.hpp"
#endif
#include "Ending.hpp"
#include "ExeTables.hpp"
#include "TextRaster.hpp"
#include "TitleScenes.hpp"
#include <nlohmann/json.hpp>
#include <algorithm>
#include <charconv>
#include <unordered_set>

namespace th12host {
namespace {
using Json=nlohmann::json;

void require(bool ok,const char* reason){
    if(!ok)throw std::runtime_error(reason);
}

const Json& table(const Json& parent,const char* key,size_t limit){
    const auto& value=parent.at(key);
    require(value.is_object()&&value.size()<=limit,key);
    return value;
}

const Json& list(const Json& parent,const char* key,size_t limit){
    const auto& value=parent.at(key);
    require(value.is_array()&&value.size()<=limit,key);
    return value;
}

u32 number(const Json& obj,const char* key,u32 limit){
    const auto& value=obj.at(key);
    require(value.is_number_unsigned()&&value.get<u64>()<=limit,key);
    return value.get<u32>();
}

const std::string& text(const Json& field){
    const auto& value=field.get_ref<const std::string&>();
    require(value.size()<=32768&&value.find('\0')==std::string::npos,"invalid text");
    return value;
}

// Match the plain-text conversion in src/sdl-content.mjs, including removal
// of layout commands before calculating the fallback glyph widths.
std::string plain(const Json& field){
    auto result=text(field);
    for(size_t pos=0;(pos=result.find("{{",pos))!=std::string::npos;){
        const size_t separator=result.find_first_of("|{}",pos+2);
        if(separator==std::string::npos||result[separator]!='|'){pos+=2;continue;}
        const size_t end=result.find_first_of("{}",separator+1);
        if(end==std::string::npos||result.compare(end,2,"}}")){pos+=2;continue;}
        result.erase(end,2);
        result.erase(pos,separator+1-pos);
    }
    std::string out;
    for(size_t i=0;i<result.size();++i){
        if(result[i]=='<'){
            const auto end=result.find('>',i+1);
            if(end!=std::string::npos){i=end;continue;}
        }else if(result[i]=='\\'&&i+1<result.size()&&std::strchr("bBiIuU",result[i+1])){
            ++i;continue;
        }
        out+=result[i];
    }
    return out;
}

std::string unhex(const Json& field,size_t maximum=4096){
    const auto& value=text(field);
    require(value.size()%2==0&&value.size()<=maximum*2,"invalid encoded size");
    std::string out(value.size()/2,0);
    for(size_t i=0;i<out.size();++i){
        const char* start=value.data()+i*2;
        unsigned byte=0;
        const auto result=std::from_chars(start,start+2,byte,16);
        require(result.ec==std::errc{}&&result.ptr==start+2,"invalid encoded text");
        out[i]=char(byte);
    }
    return out;
}

std::vector<u8> verified_source(Archive& archive,const std::string& name,const Json& patch){
    std::vector<u8> source;
    require(archive.read(name,source)&&source.size()>=12&&source.size()<=1024*1024,"original MSG mismatch");
    const auto& expected=text(patch.at("sourceSha256"));
#ifdef TH12_PREPARED_CONTENT
    if(const auto* original=prepared::mounted.original_ending(name,source)){
        require(*original==expected,"original MSG mismatch");
        return source;
    }
#endif
    require(sha256_hex(source.data(),source.size())==expected,"original MSG mismatch");
    return source;
}

bool stage_message(const std::string& name){
    return name.size()==12&&name.starts_with("st0")&&name[3]>='1'&&name[3]<='7'&&
        name.substr(4,2)=="_0"&&name[6]>='0'&&name[6]<='2'&&(name[7]=='a'||name[7]=='b')&&name.ends_with(".msg");
}

void read_dialogue(const Json& records,std::unordered_map<std::string,DialogueTranslation>& out){
    require(records.is_object()&&records.size()<=4096,"invalid dialogue table");
    for(const auto& record:records){
        const auto bytes=unhex(record.at("sourceHex"));
        require(bytes==text(record.at("text")),"inconsistent dialogue text");
        DialogueTranslation line;
        line.text=decode_utf8(plain(record.at("text")));
        if(record.contains("byteWidths")&&record.at("byteWidths").size()==line.text.size()){
            u32 total=0;
            for(const auto& width:list(record,"byteWidths",8192)){
                require(width==1||width==2,"invalid dialogue width");
                total+=width.get<u32>();
                line.byte_widths.push_back(width.get<u32>());
            }
            require(total==number(record,"byteLength",4096),"invalid dialogue length");
        }else{
            for(const auto c:line.text)line.byte_widths.push_back(c<128?1:2);
        }
        out[bytes]=std::move(line);
    }
}

void emit_text(std::vector<u8>& out,const Json& record,const Json& lookup,size_t entry,u32 op,u32 time){
    const auto raw=unhex(record.at("utf8Hex"),251);
    const auto& visible=text(record.at("text"));
    if(op==17&&raw.starts_with('|')){
        const auto offset=record.at("offset"),spacing=record.at("spacing");
        require(offset.is_number_integer()&&spacing.is_number_integer()&&
            raw=="|"+offset.dump()+","+spacing.dump()+","+visible,"invalid ruby text");
    }else require(raw==visible,"inconsistent text payload");
    const auto& source=record.at("sourceHex");
    require(unhex(source)==visible,"invalid dialogue key");
    auto key=std::to_string(entry)+":"+text(source);
    if(record.contains("ruby"))key+=":"+record.at("offset").dump()+":"+record.at("spacing").dump();
    const auto& expected=lookup.at(key);
    require(expected.at("text")==visible&&expected.at("byteLength")==record.at("byteLength")&&
        expected.value("byteWidths",Json())==record.value("byteWidths",Json()),"invalid dialogue lookup");
    const size_t length=(raw.size()+4)&~size_t(3);
    out.insert(out.end(),{u8(time),u8(time>>8),u8(op),u8(length)});
    u8 mask=0x77,step=7;
    for(size_t n=0;n<length;++n){
        out.push_back(u8((n<raw.size()?u8(raw[n]):0)^mask));
        mask=u8(mask+step);step=u8(step+16);
    }
}

// Only replace text groups bounded by original non-text commands. Message
// control flow, parameters, entry flags and trailing bytes come from th12.dat.
std::vector<u8> patch_dialogue(const std::vector<u8>& source,const Json& patch,const Json& lookup){
    auto word=[&](size_t at){u32 value;std::memcpy(&value,source.data()+at,4);return value;};
    const auto& entries=list(patch,"entries",256);
    const u32 count=word(0);
    require(count&&count==entries.size()&&4+8*count<=source.size(),"invalid MSG header");
    std::vector<u8> result(source.begin(),source.begin()+4+8*count);
    for(u32 index=0;index<count;++index){
        const u32 start=word(4+index*8),end=index+1<count?word(12+index*8):u32(source.size());
        require(start>=4+8*count&&start<end&&end<=source.size(),"invalid MSG entry");
        const auto base=u32(result.size());
        std::memcpy(result.data()+4+8*index,&base,4);
        const auto& anchors=list(entries.at(index),"anchors",4096);
        size_t anchor=0,cursor=start,instructions=0,translated=0;
        bool ended=false;
        std::vector<size_t> group;
        auto time_at=[&](size_t at){return source[at]+(u32(source[at+1])<<8);};
        auto copy=[&](size_t at){result.insert(result.end(),source.begin()+at,source.begin()+at+4+source[at+3]);};
        while(cursor+4<=end){
            const u8 op=source[cursor+2];
            const size_t next=cursor+4+source[cursor+3];
            require(next<=end&&++instructions<4096,"invalid MSG command");
            if(op>=15&&op<=17)group.push_back(cursor);
            else{
                const auto& target=anchors.at(anchor++);
                require(number(target,"offset",end)==cursor,"invalid MSG anchor");
                const auto& replacements=list(target,"texts",64);
                translated+=replacements.size()+1;
                require(translated<4096&&group.empty()==replacements.empty(),"invalid MSG text group");
                std::unordered_set<u32> times;
                for(const auto& record:replacements){
                    const auto time=number(record,"time",65535),kind=number(record,"op",17);
                    require(kind>=15&&std::any_of(group.begin(),group.end(),[&](size_t at){return time_at(at)==time;}),
                            "invalid MSG text timing");
                    times.insert(time);
                    if(record.contains("originalOffset")){
                        const auto at=number(record,"originalOffset",end);
                        require(std::find(group.begin(),group.end(),at)!=group.end()&&time_at(at)==time&&source[at+2]==kind,
                                "invalid MSG text reference");
                        copy(at);
                    }else emit_text(result,record,lookup,index,kind,time);
                }
                for(const auto at:group)require(times.contains(time_at(at)),"missing MSG text timing");
                group.clear();
                if(target.value("skip",false))require(op==25,"invalid MSG deletion");
                else copy(cursor);
                require(result.size()<=1024*1024,"patched MSG too large");
            }
            cursor=next;
            if(!op){ended=true;break;}
        }
        require(ended&&anchor==anchors.size(),"invalid MSG terminator");
        result.insert(result.end(),source.begin()+cursor,source.begin()+end);
    }
    return result;
}

void apply_music(const Json& overlay,std::vector<MusicTrackInfo>& tracks){
    const auto& comments=table(overlay,"musicComments",17);
    for(auto& track:tracks){
        if(!comments.contains(track.id))continue;
        const auto& replacement=comments.at(track.id);
        if(replacement.contains("title"))track.title=decode_utf8(plain(replacement.at("title")));
        if(replacement.contains("label"))track.label=decode_utf8(plain(replacement.at("label")));
        const auto& lines=list(replacement,"lines",8);
        for(size_t n=0;n<lines.size()&&n<track.lines.size();++n){
            if(lines[n].is_null())continue;
            auto line=decode_utf8(plain(lines[n]));
            for(size_t at=0;(at=line.find(U'@',at))!=std::u32string::npos;){
                require(line.size()+track.title.size()<=32768,"music comment too long");
                line.replace(at,1,U"♪"+track.title);
                at+=1+track.title.size();
            }
            track.lines[n]=std::move(line);
        }
    }
}
}

void WebLanguagePack::read(const std::vector<u8>& bytes,Archive& archive,std::vector<MusicTrackInfo>& tracks){
    const auto overlay=Json::parse(bytes.begin(),bytes.end(),[](int depth,Json::parse_event_t,Json&){
        require(depth<=24,"language pack too deeply nested");
        return true;
    });
    require(overlay.at("schema")=="th12-localization-overlay/2"&&overlay.at("game")=="th12"&&
        overlay.at("sourceKind")=="thcrap"&&
        overlay.at("sourceExeSha256")=="99907258b44ea25be41fb4e607cbe7f64b79021148d9fb95a9a7ebf979095417",
        "unsupported th12 overlay");
    require(text(overlay.at("language")).starts_with("lang_"),"invalid language id");
    for(const auto& [name,item]:table(overlay,"textures",256).items()){
        require(name.ends_with(".png")&&name.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789-_.")==std::string::npos&&
                item.at("path")=="/thcrap/th12/textures/"+name&&item.at("semantics")=="replace","invalid texture reference");
        const auto w=number(item,"width",8192),h=number(item,"height",8192);
        require(w&&h,"invalid texture size");
        textures.emplace(name,Texture{w,h});
    }
    const auto& records=table(overlay,"dialogue",42);
    const auto& patches=table(overlay,"dialoguePatches",42);
    require(patches.size()==records.size(),"missing dialogue patches");
    for(const auto& [name,patch]:patches.items()){
        require(stage_message(name),"invalid stage file");
        const auto& lookup=records.at(name);
        read_dialogue(lookup,dialogue[name]);
        messages[name]=patch_dialogue(verified_source(archive,name,patch),patch,lookup);
    }
    // The native lookup is keyed by source text. As in translationData(),
    // discard conflicting global translations rather than picking one route.
    std::unordered_set<std::u32string> ambiguous;
    auto add=[&](const std::u32string& from,const Json& value){
        if(from.empty()||ambiguous.contains(from))return;
        const auto to=decode_utf8(plain(value));
        const auto [it,inserted]=strings.emplace(from,to);
        if(!inserted&&it->second!=to){strings.erase(it);ambiguous.insert(from);}
    };
    for(const auto& record:table(overlay,"spells",113))
        add(decode_cp932(unhex(record.at("sourceHex")),false),record.at("text"));
    for(const auto& [name,patch]:table(overlay,"endingPatches",12).items()){
        require(name.size()==7&&name[0]=='e'&&name[1]>='0'&&name[1]<='1'&&name[2]>='0'&&
            name[2]<=(name[1]=='0'?'9':'1')&&name.ends_with(".msg"),"invalid ending file");
        const auto source=verified_source(archive,name,patch);
        std::vector<EndingCommand> commands;
        std::string error;
        require(decode_ending_message(source,commands,error),"invalid ending");
        const auto& anchors=list(list(patch,"entries",1).at(0),"anchors",4096);
        size_t at=12,anchor=0,first=0;
        for(size_t n=0;n<commands.size();++n){
            const auto& command=commands[n];
            const auto offset=at;
            at+=4+source[at+3];
            if(command.op==3)continue;
            const auto& target=anchors.at(anchor++);
            require(number(target,"offset",u32(source.size()))==offset,"invalid ending anchor");
            std::unordered_set<size_t> replaced;
            for(const auto& record:list(target,"texts",64)){
                if(record.contains("originalOffset"))continue;
                const u32 time=number(record,"time",65535);
                size_t match=first;
                while(match<n&&commands[match].time!=time)++match;
                require(match<n,"invalid ending timing");
                if(replaced.insert(match).second)add(commands[match].text,record.at("text"));
            }
            first=n+1;
        }
        require(anchor==anchors.size(),"invalid ending terminator");
    }
    if(overlay.contains("musicWarning")){
        const auto& lines=list(overlay.at("musicWarning"),"lines",8);
        require(lines.size()==8,"invalid music warning");
        for(const auto& line:lines)warning.push_back(plain(line));
    }
    apply_music(overlay,tracks);
}
}
#endif
