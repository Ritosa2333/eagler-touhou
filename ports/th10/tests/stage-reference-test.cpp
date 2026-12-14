#include "game/StageResources.hpp"
#include "game/GraphicsMath.hpp"
#include <algorithm>
#include <cassert>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <initializer_list>
#include <iterator>
#include <map>
#include <memory>
#include <vector>

using namespace th10;
namespace {
u32 word(const std::vector<u8>& bytes,std::size_t at){u32 value;assert(at+4<=bytes.size());std::memcpy(&value,bytes.data()+at,4);return value;}
void word(std::vector<u8>& bytes,std::size_t at,u32 value){assert(at+4<=bytes.size());std::memcpy(bytes.data()+at,&value,4);}
u32 bits(float value){u32 result;std::memcpy(&result,&value,4);return result;}
std::vector<u8> fixture(){
    // Independent STD image: two offset-directory entries and four primitives,
    // including a traversed non-drawing primitive. All offsets are file bytes.
    std::vector<u8> bytes(152);word(bytes,0,2|(4u<<16));std::memcpy(bytes.data()+16,"fixture.anm",12);
    for(u32 index=0;index<2;++index){
        word(bytes,144+index*4,u32(bytes.size()));const auto at=bytes.size();bytes.resize(at+28);
        word(bytes,at,index|(index<<16));word(bytes,at+4,bits(float(index)*20));word(bytes,at+16,bits(64));
        for(u32 p=0;p<2;++p){const auto start=bytes.size();bytes.resize(start+28);word(bytes,start,(28u<<16)|(p?7:0));word(bytes,start+4,3*index+p);}
        const auto end=bytes.size();bytes.resize(end+4);word(bytes,end,0xffff);
    }
    word(bytes,4,u32(bytes.size()));for(u32 index=0;index<2;++index){const auto at=bytes.size();bytes.resize(at+16);word(bytes,at,index);}
    const auto sentinel=bytes.size();bytes.resize(sentinel+16);word(bytes,sentinel,0xffff);
    const auto script=u32(bytes.size());word(bytes,8,script);
    const auto append=[&](i32 time,std::int16_t op,std::initializer_list<u32> args={}){
        const auto at=bytes.size();bytes.resize(at+8+args.size()*4);word(bytes,at,u32(time));word(bytes,at+4,u16(op)|(u32(8+args.size()*4)<<16));
        std::size_t next=at+8;for(auto value:args){word(bytes,next,value);next+=4;}
    };
    append(0,2,{bits(1),bits(2),bits(3)});append(0,4,{0,bits(300),bits(600)});
    append(0,8,{0xff102030,bits(100),bits(1000)});append(0,13,{0x12345678});
    append(2,3,{30,0,bits(100),bits(200),bits(300)});append(3,5,{40,0,bits(50),bits(400),bits(800)});
    append(4,9,{20,0,0xffabcdef,bits(20),bits(2000)});append(5,14,{0,3});append(6,12,{1});
    append(100,1,{0,0});return bytes;
}
StageObject* object(Stage& stage,i32 index){
#ifdef STAGE_BASELINE32
    return stage.objects[index];
#else
    return stage.object(index);
#endif
}
struct Hash {
    u32 value=2166136261u;
    void add(u32 n){for(unsigned i=0;i<4;++i){value^=u8(n>>(i*8));value*=16777619u;}}
    void timer(const Timer& t){add(u32(t.previous));add(u32(t.current));add(bits(t.fractional));}
    void vm(const AnmVm& v){add(u32(v.script_index));add(v.flags);add(v.instruction!=nullptr);timer(v.script_timer);}
};
struct Services final:StageResourceEnvironment,StageEnvironment,UpdateChainEnvironment {
    struct Block {std::unique_ptr<u8[]> bytes;u32 size;};
    std::map<void*,Block> blocks;std::vector<u8> input;
    float speed=1;Camera camera{};u32 color=0;u8 game=0,depth=0;i32 number=7;
    Stage *current=nullptr,*previous=nullptr;UpdateChain jobs{};AnmFile* slots[35]{};
    char name[260]{};AnmInstruction idle{};u32 errors=0,loads=0,starts=0;bool fail_animation=false;
    explicit Services(std::vector<u8> bytes):input(std::move(bytes)){
        StageResourceEnvironment::background=&current;overlay=&previous;stage_number=&number;game_flags=&game;
        StageResourceEnvironment::world=&camera;StageResourceEnvironment::rate=&speed;filename=name;animation_slots=slots;
        chain=&jobs;callbacks=this;update_callback=1;background_callback=2;foreground_callback=3;
        StageEnvironment::rate=&speed;StageEnvironment::world=&camera;background_color=&color;
        lock_depth=&depth;jobs.initialize();camera.field_of_view=1;camera.viewport={32,16,384,448,0,1};
    }
    ~Services(){check();assert(blocks.empty()&&!depth&&!current&&!previous);}
    void check()const{for(const auto& entry:blocks){const auto& b=entry.second;
        assert(std::all_of(b.bytes.get(),b.bytes.get()+16,[](u8 v){return v==0xcd;}));
        assert(std::all_of(b.bytes.get()+16+b.size,b.bytes.get()+32+b.size,[](u8 v){return v==0xcd;}));}}
    void* allocate_bytes(u32 n)override{Block b{std::make_unique<u8[]>(std::size_t(n)+32),n};std::memset(b.bytes.get(),0xcd,n+32);auto* out=b.bytes.get()+16;std::memset(out,0,n);blocks.emplace(out,std::move(b));return out;}
    Stage* allocate_stage()override{return static_cast<Stage*>(allocate_bytes(sizeof(Stage)));}
    void release_memory(void* p)override{if(p){check();assert(blocks.erase(p)==1);}}
    u8* read_file(const char*,u32* size)override{*size=u32(input.size());auto* out=static_cast<u8*>(allocate_bytes(*size));std::memcpy(out,input.data(),*size);++loads;return out;}
    AnmFile* load_animations(i32 slot,const char*)override{if(fail_animation)return nullptr;assert(!slots[slot]);return slots[slot]=static_cast<AnmFile*>(allocate_bytes(sizeof(AnmFile)));}
    void release_animations(AnmFile&)override{}
    void report(StageResourceError)override{++errors;}
    void enter_lock()override{}
    void leave_lock()override{}
    i32 invoke(CallbackToken,void*)override{return 1;}
    UpdateChainEntry* allocate_entry()override{return static_cast<UpdateChainEntry*>(allocate_bytes(sizeof(UpdateChainEntry)));}
    void release_entry(UpdateChainEntry* p)override{release_memory(p);}
    // Animation adapter isolates STD scheduling and object ownership. The real
    // ANM executor and rendered gameplay have separate reference regressions.
    void initialize_animation(AnmFile&,AnmVm& vm,i32 script)override{vm={};vm.script_index=script;vm.flags=1;vm.instruction=&idle;vm.script_timer.rate=&speed;vm.script_timer.initialize(0);++starts;}
    i32 update_animation(AnmVm& vm)override{if(vm.instruction&&vm.script_timer.tick()>=5+vm.script_index%13){vm.instruction=nullptr;vm.flags&=~1u;}return 0;}
    void normalize(Vec3& out,const Vec3& in)override{GraphicsMath::normalize(out,in);}
};
void run(std::vector<u8> bytes,std::ostream* trace,u32 frames){
    Services env(std::move(bytes));auto* stage=StageResources::create("fixture.std",0,env);assert(stage&&env.current==stage&&env.loads==1&&!env.errors);
    assert(!std::memcmp(stage->source,env.input.data(),env.input.size()));
    const auto base=reinterpret_cast<std::uintptr_t>(stage->file);
    if(sizeof(void*)>4)assert(base>UINT32_MAX&&reinterpret_cast<std::uintptr_t>(stage->object_animations)>UINT32_MAX);
    for(i32 i=0;i<stage->file->object_count;++i){
        const auto offset=word(env.input,144+u32(i)*4);assert(offset+28<=env.input.size());
        assert(reinterpret_cast<std::uintptr_t>(object(*stage,i))==base+offset);
    }
#ifndef STAGE_BASELINE32
    assert(!std::memcmp(stage->object_offsets,env.input.data()+144,u32(stage->file->object_count)*4));
#endif
    stage->restart(env);u32 count=0;
    for(i32 i=0;i<stage->file->object_count;++i)for(auto* p=object(*stage,i)->primitives();p->type>=0;p=p->next())assert(p->animation==i32(count++));
    assert(count==u32(stage->file->primitive_count));
    for(u32 frame=0;frame<frames;++frame){
        assert(stage->update(env)==1);env.check();Hash camera,objects,animations;
        const auto* raw=reinterpret_cast<const u8*>(&stage->camera);for(u32 i=0;i<sizeof(Camera);i+=4){u32 v;std::memcpy(&v,raw+i,4);camera.add(v);}
        for(i32 i=0;i<stage->file->object_count;++i){const auto& value=*object(*stage,i);objects.add(u16(value.id));objects.add(value.layer);objects.add(value.flags);}
        for(i32 i=0;i<stage->file->primitive_count;++i)animations.vm(stage->object_animations[i]);
        for(const auto& vm:stage->script_animations)animations.vm(vm);
        const auto offset=reinterpret_cast<const u8*>(stage->instruction)-reinterpret_cast<const u8*>(stage->script_begin);
        if(trace)*trace<<frame<<','<<offset<<','<<stage->script_timer.current<<','<<stage->frame_count<<','<<camera.value<<','<<objects.value<<','<<animations.value<<','<<env.color<<'\n';
    }
    assert(!std::memcmp(stage->source,env.input.data(),env.input.size()));
    const auto objects=stage->file->object_count,primitives=stage->file->primitive_count;
    StageResources{*stage,env}.release();env.release_memory(stage);assert(env.blocks.empty()&&!env.current&&!env.previous&&!env.depth);
    env.fail_animation=true;assert(!StageResources::create("fixture.std",0,env));assert(env.blocks.empty()&&env.errors==2&&!env.current);
    std::printf("pointer_width=%u objects=%u primitives=%u frames=%u starts=%u high_addresses=%u allocations=0 failures_released=1\n",unsigned(sizeof(void*)),unsigned(objects),unsigned(primitives),frames,env.starts,unsigned(base>UINT32_MAX));
}
}
int main(int argc,char** argv){
    arithmetic_mode(Precision::Single,Rounding::NearestEven);auto bytes=fixture();
    const bool real=argc>1&&std::strcmp(argv[1],"-");
    if(real){std::ifstream file(argv[1],std::ios::binary);assert(file);bytes.assign(std::istreambuf_iterator<char>(file),{});}
    std::ofstream trace;if(argc>2){trace.open(argv[2],std::ios::binary);assert(trace);trace<<"frame,script_offset,script_frame,frame_count,camera_hash,objects_hash,animations_hash,background_color\n";}
    run(std::move(bytes),trace?&trace:nullptr,real?1200:360);
    if(trace){trace.close();assert(trace);}
}
