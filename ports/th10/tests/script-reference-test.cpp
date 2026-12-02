#include "game/EclResources.hpp"

#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <initializer_list>
#include <map>
#include <string>
#include <utility>
#include <vector>

namespace {
using namespace th10;
using Bytes=std::vector<u8>;

template<class T> void append(Bytes& bytes,T value){
    const auto* source=reinterpret_cast<const u8*>(&value);
    bytes.insert(bytes.end(),source,source+sizeof value);
}
Bytes word(u32 value){Bytes bytes;append(bytes,value);return bytes;}
Bytes instruction(u16 opcode,Bytes arguments={},u8 count=0,u16 references=0){
    Bytes bytes;
    append(bytes,EclInstruction{0,opcode,u16(16+arguments.size()),references,255,count,0});
    bytes.insert(bytes.end(),arguments.begin(),arguments.end());
    return bytes;
}
Bytes call(const char* name){
    const u32 length=(u32(std::strlen(name))+4)&~3u;
    Bytes arguments=word(length);arguments.resize(4+length);
    std::memcpy(arguments.data()+4,name,std::strlen(name));
    return instruction(11,std::move(arguments),1);
}
Bytes resource(const char* name,std::initializer_list<Bytes> code){
    Bytes bytes(64);
    const u32 signature=0x54504353,offset=48;
    const u16 version=1,count=1;
    std::memcpy(bytes.data(),&signature,4);std::memcpy(bytes.data()+4,&version,2);
    std::memcpy(bytes.data()+16,&count,2);std::memcpy(bytes.data()+36,&offset,4);
    assert(std::strlen(name)<8);std::memcpy(bytes.data()+40,name,std::strlen(name));
    std::memcpy(bytes.data()+48,"ECLH",4);
    for(const auto& item:code)bytes.insert(bytes.end(),item.begin(),item.end());
    return bytes;
}
struct Services final:EclServices,EclResourceEnvironment {
    std::map<std::string,Bytes> files;
    std::vector<u32> visited;
    unsigned queries=0,allocations=0;
    i32 integer(i32 variable)override{assert(variable==-2);return ++queries<3;}
    Extended floating(i32)override{return Extended::from_int(0);}
    i32* integer_reference(i32)override{return nullptr;}
    float* float_reference(i32)override{return nullptr;}
    i32 command(EclContext& context)override{
        assert(context.instruction->opcode==9999);
        visited.push_back(context.instruction->argument(0));return 0;
    }
    void* allocate(u32 size)override{auto* p=std::malloc(size);assert(p);++allocations;return p;}
    void release(void* p)override{if(p){assert(allocations);--allocations;std::free(p);}}
    u8* read_file(const char* name,u32& size)override{
        const auto found=files.find(name);if(found==files.end()){size=0;return nullptr;}
        size=u32(found->second.size());auto* p=static_cast<u8*>(allocate(size));
        std::memcpy(p,found->second.data(),size);return p;
    }
    i32 process_header(EclProgram&,const u8*)override{return 0;}
};
void execute(EclProgram& program,const char* name,Services& services){
    EclOwner owner{};owner.program=&program;owner.initialize_context();owner.root.difficulty=255;owner.select_subroutine(name);
    assert(owner.root.update(1,services)==-1);
    assert(!owner.root.instruction&&owner.root.stack.top==0);
}
}

int main(){
    using namespace th10;
    Services services;
    services.files={
        {"main",resource("main",{instruction(40,word(0),1),call("child"),instruction(9999,word(3),1),instruction(10)})},
        {"child",resource("child",{instruction(40,word(0),1),call("leaf"),instruction(9999,word(2),1),instruction(10)})},
        {"leaf",resource("leaf",{instruction(40,word(0),1),instruction(9999,word(1),1),instruction(10)})},
        {"tail",resource("tail",{instruction(1)})}
    };
    EclProgram program{},relocated;
    relocated.initialize(nullptr);
    for(const char* name:{"main","child","leaf"}){
        assert(program.load(name,services)==0);assert(relocated.load(name,services)==0);
    }
    const auto* main=program.find("main");
    const u32 reference=program.reference(main);
    assert(reference&&program.resolve(reference,sizeof(EclInstruction))==reinterpret_cast<const u8*>(main));
    assert(main!=relocated.find("main"));
    assert(relocated.resolve(reference,sizeof(EclInstruction))==reinterpret_cast<const u8*>(relocated.find("main")));
    assert(!program.reference(&program));assert(!program.resolve(0)&&!program.resolve(UINT32_MAX));
    assert(!program.resolve(reference,UINT32_MAX));
    const auto end=program.reference(program.loaded_files[2]+program.loaded_sizes[2]-1);
    assert(program.resolve(end)&&!program.resolve(end,2));
    assert(program.load("tail",services)==0&&program.reference(main)==reference);
    execute(program,"main",services);assert((services.visited==std::vector<u32>{1,2,3}));

    // The jump is relative to its own instruction, back 40 bytes to the marker.
    auto jump=word(u32(-40));append(jump,u32(0));
    services.files["loop"]=resource("loop",{instruction(40,word(0),1),instruction(9999,word(4),1),
        instruction(42,word(u32(-2)),1,1),instruction(14,jump,2),instruction(10)});
    assert(program.load("loop",services)==0);execute(program,"loop",services);
    assert((services.visited==std::vector<u32>{1,2,3,4,4,4}));assert(services.queries==3);

    const auto before=services.allocations;
    services.files["invalid"]={0,1,2};
    assert(program.load("invalid",services)==-1&&services.allocations==before);
    assert(program.load("missing",services)==-1&&services.allocations==before);
    const bool above=reinterpret_cast<std::uintptr_t>(main)>UINT32_MAX;
    if(sizeof(void*)>4)assert(above);
    program.release_lookup(services,nullptr);program.release_files(services);
    relocated.release_lookup(services,nullptr);relocated.release_files(services);
    assert(services.allocations==0&&!program.resolve(reference));
    std::printf("pointer_width=%zu resource_above_4g=%d nested_returns=3 backward_iterations=3 allocations=%u\n",sizeof(void*),int(above),services.allocations);
}
