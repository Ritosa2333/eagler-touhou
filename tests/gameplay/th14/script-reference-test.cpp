#include "game/EclOwner.hpp"

#include <array>
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <string>

namespace th11 {
volatile i32 trace_point=0;
u32 g_ecl_last_opcode=0;
}

namespace {
using namespace th11;
using Bytes=std::vector<u8>;

template<class T> void append(Bytes& data,T value){
    const auto* bytes=reinterpret_cast<const u8*>(&value);
    data.insert(data.end(),bytes,bytes+sizeof value);
}

Bytes instruction(u16 opcode,Bytes arguments={},u8 count=0){
    Bytes result;
    append(result,EclInstruction{0,opcode,u16(16+arguments.size()),0,255,count,0});
    result.insert(result.end(),arguments.begin(),arguments.end());
    return result;
}

Bytes word(u32 value){Bytes result;append(result,value);return result;}
Bytes call(const char* name){
    const u32 size=(u32(std::strlen(name))+4)&~3u;
    Bytes arguments=word(size);
    arguments.resize(4+size);
    std::memcpy(arguments.data()+4,name,std::strlen(name));
    return instruction(11,std::move(arguments),1);
}

Bytes resource(const char* name,std::initializer_list<Bytes> code){
    Bytes result(64);
    const u32 signature=0x54504353,offset=48;
    const u16 version=1,count=1;
    std::memcpy(result.data(),&signature,4);
    std::memcpy(result.data()+4,&version,2);
    std::memcpy(result.data()+16,&count,2);
    std::memcpy(result.data()+36,&offset,4);
    assert(std::strlen(name)<8);
    std::memcpy(result.data()+40,name,std::strlen(name));
    std::memcpy(result.data()+48,"ECLH",4);
    for(const auto& item:code)result.insert(result.end(),item.begin(),item.end());
    return result;
}

struct Services final:EclServices {
    std::vector<u32> visited;
    i32 integer(i32)override{return 0;}
    double floating(i32)override{return 0;}
    i32* integer_reference(i32)override{return nullptr;}
    float* float_reference(i32)override{return nullptr;}
    i32 command(EclContext& context)override{
        assert(context.instruction->opcode==9999);
        visited.push_back(context.instruction->argument());
        return 0;
    }
    void* allocate(u32 size)override{return std::malloc(size);}
    void release(void* value)override{std::free(value);}
};
}

int main(){
    using namespace th11;
    const std::array<Bytes,3> inputs={
        resource("main",{instruction(40,word(0),1),call("child"),instruction(9999,word(3),1),instruction(10)}),
        resource("child",{instruction(40,word(0),1),call("leaf"),instruction(9999,word(2),1),instruction(10)}),
        resource("leaf",{instruction(40,word(0),1),instruction(9999,word(1),1),instruction(10)})
    };
    EclProgram program,relocated;
    for(const auto& bytes:inputs){
        assert(program.attach(bytes.data(),u32(bytes.size()))>=0);
        assert(relocated.attach(bytes.data(),u32(bytes.size()))>=0);
    }
    const auto* main=program.find("main");
    const u32 reference=program.reference(main);
    assert(reference&&program.resolve(reference,sizeof(EclInstruction))==reinterpret_cast<const u8*>(main));
    assert(relocated.find("main")!=main);
    assert(relocated.resolve(reference,sizeof(EclInstruction))==reinterpret_cast<const u8*>(relocated.find("main")));
    assert(!program.reference(&program));
    assert(!program.resolve(0)&&!program.resolve(UINT32_MAX));
    assert(!program.resolve(reference,UINT32_MAX));
    const auto& last=program.files.back()->bytes;
    const auto end=program.reference(last.data()+last.size()-1);
    assert(program.resolve(end)&&!program.resolve(end,2));
    const auto extra=resource("tail",{instruction(1)});
    assert(program.attach(extra.data(),u32(extra.size()))>=0);
    assert(program.reference(main)==reference);

    EclOwner owner;
    owner.program=&program;
    owner.initialize_context();
    owner.select_subroutine("main");
    Services services;
    assert(owner.root.update(1,services)==-1);
    assert((services.visited==std::vector<u32>{1,2,3}));
    assert(owner.root.instruction==nullptr&&owner.root.stack.top==0);
    assert(ecl_stack_clamp_count==0);
    std::printf("pointer_width=%zu resource_above_4g=%d nested_returns=3\n",sizeof(void*),
        int(reinterpret_cast<std::uintptr_t>(main)>UINT32_MAX));
}
