#include "EclResource.hpp"
#include "PortTitle.hpp"
#include <algorithm>
namespace th11 {
namespace {
template<class T>T read(const u8* p){T v;std::memcpy(&v,p,sizeof v);return v;}
bool span(u32 off,u32 n,u32 size){return off<=size&&n<=size-off;}
bool name(const u8* b,u32& p,u32 limit,std::string& out){const u32 start=p;while(p<limit&&b[p])++p;if(p==limit)return false;out.assign(reinterpret_cast<const char*>(b+start),p-start);++p;return true;}
}
bool EclResource::open(const u8* source,u32 size){
    if(!source||size<36||read<u32>(source)!=0x54504353||read<u16>(source+4)!=1)return false;
    const u32 header=read<u16>(source+6),count=read<u16>(source+16),table=36+header;if(!span(table,count*4,size))return false;
    EclResource next;
    if(header){u32 p=36;const u32 limit=table;
        if(!span(p,8,limit))return false;
        if(read<u32>(source+p)==0x4d494e41){const u32 n=read<u32>(source+p+4);p+=8;if(n>limit-p)return false;
            for(u32 i=0;i<n;++i){std::string item;if(!name(source,p,limit,item))return false;next.animations.push_back(std::move(item));}
            p=(p+3)&~3u;if(!span(p,8,limit))return false;
            if(read<u32>(source+p)==0x494c4345){const u32 n=read<u32>(source+p+4);p+=8;if(n>limit-p)return false;for(u32 i=0;i<n;++i){std::string item;if(!name(source,p,limit,item))return false;next.includes.push_back(std::move(item));}}
        }
    }
    u32 names=table+count*4;std::vector<u32> offsets;offsets.reserve(count);for(u32 i=0;i<count;++i){const u32 off=read<u32>(source+table+i*4);if(!span(off,16,size)||off<names||std::memcmp(source+off,"ECLH",4))return false;offsets.push_back(off);}
    const u32 names_end=offsets.empty()?size:*std::min_element(offsets.begin(),offsets.end());
    for(u32 i=0;i<count;++i){EclSubroutine sub;if(!name(source,names,names_end,sub.name))return false;sub.offset=offsets[i];u32 end=size;for(u32 other:offsets)if(other>sub.offset)end=std::min(end,other);sub.size=end-sub.offset;
        for(u32 p=sub.offset+16;p<end;){if(!span(p,16,end))return false;const u32 length=read<u16>(source+p+6);if(length<16||length%4||!span(p,length,end))return false;p+=length;}
        next.subroutines.push_back(std::move(sub));
    }
    next.bytes.assign(source,source+size);*this=std::move(next);return true;
}
i32 EclProgram::attach(const u8* data,u32 size,EclResourceProvider* provider){
    if(files.size()>=32){error="ECL include limit exceeded";return -1;}
    auto file=std::make_unique<EclResource>();if(!file->open(data,size)){error="Invalid ECL resource";return -1;}
    return attach_resource(std::move(file),provider);
}
i32 EclProgram::attach_resource(std::unique_ptr<EclResource> file,EclResourceProvider* provider){
    if(files.size()>=32){error="ECL include limit exceeded";return -1;}
    if(!file){error="Invalid parsed ECL resource";return -1;}
    u64 total=file->bytes.size();for(const auto& loaded:files)total+=loaded->bytes.size();
    if(total>UINT32_MAX){error="ECL program exceeds the 32-bit resource reference range";return -1;}
    const i32 result=files.size();const auto* current=file.get();const bool first=files.empty();files.push_back(std::move(file));
    for(u32 i=0;i<current->subroutines.size();++i){Definition def{current,i};if(first)definitions.push_back(def);else{const auto& key=current->subroutines[i].name;auto at=definitions.begin();while(at!=definitions.end()&&std::strcmp(key.c_str(),at->file->subroutines[at->index].name.c_str())>0)++at;definitions.insert(at,def);}}
    if(provider){for(u32 i=0;i<current->animations.size();++i){if(!provider->animation(i+(kPortTitle==14?10:8),current->animations[i])){error="Missing animation: "+current->animations[i];return result;}}for(const auto& name:current->includes)load(name,*provider);}
    return result;
}
bool EclProgram::load(const std::string& name,EclResourceProvider& provider){
#if PORT_TITLE == 14
    std::unique_ptr<EclResource> parsed_file;const int parsed=provider.parsed_ecl(name,parsed_file);
    if(parsed<0){error="Invalid parsed ECL: "+name;return false;}
    if(parsed>0)return attach_resource(std::move(parsed_file),&provider)>=0;
#endif
    std::vector<u8> data;if(!provider.read(name,data)){error="Missing ECL: "+name;return false;}return attach(data.data(),data.size(),&provider)>=0;
}
// References are byte offsets across files in load order, with zero reserved for null.
// Appending an include preserves existing references and the script's four-byte slots.
u32 EclProgram::reference(const void* address)const noexcept{
    const auto value=reinterpret_cast<std::uintptr_t>(address);u32 base=1;
    for(const auto& file:files){
        const auto start=reinterpret_cast<std::uintptr_t>(file->bytes.data());
        if(value>=start&&value-start<file->bytes.size())return base+u32(value-start);
        base+=u32(file->bytes.size());
    }
    return 0;
}
const u8* EclProgram::resolve(u32 reference,u32 size)const noexcept{
    if(!reference)return nullptr;
    u32 offset=reference-1;
    for(const auto& file:files){
        if(offset<file->bytes.size())return size<=file->bytes.size()-offset?file->bytes.data()+offset:nullptr;
        offset-=u32(file->bytes.size());
    }
    return nullptr;
}
const EclInstruction* EclProgram::find(const char* name)const noexcept{if(!name)return nullptr;i32 low=0,high=i32(definitions.size())-1;while(low<=high){const i32 mid=low+(high-low)/2;const auto& def=definitions[mid];const auto& sub=def.file->subroutines[def.index];const int order=std::strcmp(name,sub.name.c_str());if(!order)return reinterpret_cast<const EclInstruction*>(def.file->bytes.data()+sub.offset+16);if(order<0)high=mid-1;else low=mid+1;}return nullptr;}
}
