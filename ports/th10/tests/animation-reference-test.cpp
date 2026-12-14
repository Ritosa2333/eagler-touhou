#include "game/AnmResources.hpp"
#include "game/AnmSystems.hpp"
#include "game/AnmFrame.hpp"
#include "game/AnmDistortion.hpp"
#include <algorithm>
#include <array>
#include <cassert>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <initializer_list>
#include <iterator>
#include <map>
#include <memory>
#include <string>
#include <vector>

using namespace th10;

namespace {
void word(std::vector<u8>& bytes,std::size_t at,u32 value){
    for(unsigned i=0;i<4;++i)bytes[at+i]=u8(value>>(8*i));
}
u32 bits(float value){u32 result;std::memcpy(&result,&value,4);return result;}
void instruction(std::vector<u8>& bytes,std::int16_t op,std::int16_t time,
                 std::initializer_list<u32> args={}){
    const auto at=bytes.size();bytes.resize(at+8+args.size()*4);
    word(bytes,at,u16(op)|(u32(8+args.size()*4)<<16));word(bytes,at+4,u16(time));
    auto cursor=at+8;for(auto value:args){word(bytes,cursor,value);cursor+=4;}
}
std::vector<u8> chunk(u32 first_sprite,u32 first_script){
    // Independent two-chunk resource fixture: one sprite and three scripts per
    // chunk. Directory entries contain file offsets, not host pointers.
    std::vector<u8> result(64+4+3*8);
    word(result,0,1);word(result,4,3);word(result,12,64);word(result,16,64);
    word(result,20,21);word(result,40,4);
    word(result,28,u32(result.size()));for(auto c:std::string("@fixture"))result.push_back(u8(c));result.push_back(0);
    while(result.size()%4)result.push_back(0);
    word(result,64,u32(result.size()));const auto sprite=result.size();result.resize(sprite+20);
    word(result,sprite,first_sprite);word(result,sprite+12,bits(16));word(result,sprite+16,bits(24));
    for(u32 script=0;script<3;++script){
        word(result,68+8*script,first_script+script);word(result,72+8*script,u32(result.size()));
        instruction(result,3,0,{first_sprite});
        if(script==0){
            instruction(result,48,0,{bits(10),bits(20),bits(30)});
            instruction(result,50,0,{bits(2),bits(3)});
            instruction(result,55,0,{64,10});
            instruction(result,0,90);instruction(result,64,40,{1});
            instruction(result,-1,41);
        }else{
            if(script==1)instruction(result,88,0,{first_script+2});
            else instruction(result,53,0,{0,0,bits(.01f)});
            instruction(result,-1,120);
        }
    }
    return result;
}
std::vector<u8> fixture(){
    auto first=chunk(0,0),second=chunk(1,3);word(first,56,u32(first.size()));
    first.insert(first.end(),second.begin(),second.end());return first;
}
struct Hash {
    u32 value=2166136261u;
    void add(u32 word){for(unsigned i=0;i<4;++i){value^=u8(word>>(8*i));value*=16777619u;}}
    void vector(const Vec3& v){add(bits(v.x));add(bits(v.y));add(bits(v.z));}
    void timer(const Timer& t){add(u32(t.previous));add(u32(t.current));add(bits(t.fractional));}
    void vm(const AnmVm& v){
        add(v.id);add(v.owner_tag);add(v.flags);add(v.color);add(v.secondary_color);
        add(u32(v.script_index));add(u32(v.sprite_index));timer(v.script_timer);
        vector(v.position);vector(v.script_position);vector(v.child_position);vector(v.rotation);
        add(bits(v.scale.x));add(bits(v.scale.y));add(bits(v.uv_offset.x));add(bits(v.uv_offset.y));
        for(auto n:v.integer_variables)add(u32(n));for(auto n:v.float_variables)add(bits(n));
        add(v.instruction&&v.script_begin?u32(reinterpret_cast<const u8*>(v.instruction)-reinterpret_cast<const u8*>(v.script_begin)):~0u);
        add(v.geometry!=nullptr);
    }
};
struct Services final:AnmResourceEnvironment,AnmTextureEnvironment,AnmEnvironment,
                      AnmAllocationEnvironment,AnmFrameEnvironment,AnmSystemEnvironment,
                      UpdateChainEnvironment,AnmDistortionEnvironment {
    struct Block {std::unique_ptr<u8[]> bytes;u32 size;};
    struct Texture {u32 width,height;};
    std::map<void*,Block> blocks;
    std::unique_ptr<AnmManager> manager=std::make_unique<AnmManager>();
    std::vector<u8> input;
    UpdateChain jobs{};
    AnmVertex24 initial[4]{},model[4]{};AnmVertex vertices[4]{};
    Vec3 zero{};float speed=1;Rng script{12345,0,0},visual{23456,0,0};
    u32 loading_flags=0,preserved=0;u8 depth=0;
    explicit Services(std::vector<u8> bytes):input(std::move(bytes)){
        AnmResourceEnvironment::registry=&manager->registry;loader_flags=&loading_flags;
        AnmEnvironment::rate=&speed;script_rng=&script;visual_rng=&visual;
        reference_positions[0]=reference_positions[1]=camera_delta=default_tangent=&zero;
        AnmFrameEnvironment::allocation=this;
        AnmSystemEnvironment::initial_quad=initial;render_quad=vertices;model_quad=model;
        AnmSystemEnvironment::chain=&jobs;AnmSystemEnvironment::callbacks=this;
        std::fill(std::begin(frame_callbacks),std::end(frame_callbacks),1);
        UpdateChainEnvironment::lock_depth=&depth;
        AnmDistortionEnvironment::random=&script;
        AnmDistortionEnvironment::update_callback=1;AnmDistortionEnvironment::draw_callback=2;
        jobs.initialize();manager->initialize(*this);
    }
    ~Services(){
        manager->release(*this);
        for(unsigned slot=0;slot<sizeof(manager->files)/sizeof(manager->files[0]);++slot)manager->unload(i32(slot),*this);
        jobs.clear_list(jobs.update,*this);jobs.clear_list(jobs.draw,*this);
        check();assert(blocks.empty());
    }
    void check()const{
        for(const auto& pair:blocks){const auto& b=pair.second;
            assert(std::all_of(b.bytes.get(),b.bytes.get()+16,[](u8 x){return x==0xcd;}));
            assert(std::all_of(b.bytes.get()+16+b.size,b.bytes.get()+32+b.size,[](u8 x){return x==0xcd;}));
        }
    }
    void* allocate_bytes(u32 size)override{
        Block b{std::make_unique<u8[]>(std::size_t(size)+32),size};
        std::memset(b.bytes.get(),0xcd,std::size_t(size)+32);void* p=b.bytes.get()+16;
        std::memset(p,0,size);blocks.emplace(p,std::move(b));return p;
    }
    void release_bytes(void* p)override{if(p){check();assert(blocks.erase(p)==1);}}
    AnmFile* allocate_file()override{return static_cast<AnmFile*>(allocate_bytes(sizeof(AnmFile)));}
    void release_file(AnmFile* p)override{release_bytes(p);}
    u8* read_file(const char*,bool external,u32* size)override{
        assert(!external);if(size)*size=u32(input.size());
        auto* p=static_cast<u8*>(allocate_bytes(u32(input.size())));std::memcpy(p,input.data(),input.size());return p;
    }
    void release_texture(void* p)override{release_bytes(p);}
    void report(AnmResourceError error)override{assert(error==AnmResourceError::InvalidSlot);}
    i32 materialize(AnmFile& file,i32 texture,i32 sprite,i32 script,const AnmChunk* chunk)override{return file.materialize(texture,sprite,script,chunk,*this);}
    void wait_for_loading(AnmManager& owner,AnmFile&)override{assert(owner.process_loading(*this)==0);}
    i32 create_empty(AnmTexture& texture,i32 width,i32 height,i32)override{
        auto* p=static_cast<Texture*>(allocate_bytes(sizeof(Texture)));*p={u32(width),u32(height)};texture.handle=p;return 0;
    }
    i32 create_encoded(AnmTexture& texture,i32 w,i32 h,i32 f,u32)override{return create_empty(texture,w,h,f);}
    i32 create_embedded(AnmTexture& texture,const u8*,i32 w,i32 h,i32 f)override{return create_empty(texture,w,h,f);}
    void set_priority(void*,u32)override{}void preload(void*)override{}
    AnmTextureDimensions dimensions(void* p)override{const auto& t=*static_cast<Texture*>(p);return {t.width,t.height};}
    void texture_error(AnmResourceError,const char*)override{assert(false);}
    void bind_sprite(AnmVm& vm,i32 index)override{assert(vm.animation_file->bind_sprite(vm,index)==0);}
    void change_draw_mode(AnmVm& vm)override{AnmDistortion::initialize(vm,*this);}
    void* allocate_geometry(u32 size)override{return allocate_bytes(size);}
    AnmVm* spawn_child(AnmVm& parent,i32 index,u32 mode)override{
        const auto placement=mode==88?AnimationPlacement::WorldBack:mode==90?AnimationPlacement::UiBack:mode==91?AnimationPlacement::WorldFront:AnimationPlacement::UiFront;
        const auto id=manager->create(*parent.animation_file,index,parent.owner_tag,placement,*this,*this);return manager->registry.find(id);
    }
    AnmVm* allocate_animation()override{return static_cast<AnmVm*>(allocate_bytes(sizeof(AnmVm)));}
    void release_memory(void* p)override{release_bytes(p);}
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    void preserve_animation_slot(AnmVm& vm)override{assert(!manager->occupied[&vm-manager->pool]);++preserved;}
#endif
    void callback(u32 token,AnmVm& vm)override{assert(token==1);static_cast<AnmDistortion*>(vm.geometry)->update(vm);}
    i32 update(AnmVm& vm)override{return vm.update(*this);}
    void draw(AnmVm&)override{}
    void clear_pixel_shader()override{}
    void create_model_buffer(void*&)override{assert(false);}void* lock_model_buffer(void*)override{assert(false);return nullptr;}
    void unlock_model_buffer(void*)override{assert(false);}void bind_model_buffer(void*)override{assert(false);}
    void enter_lock()override{}void leave_lock()override{}i32 invoke(CallbackToken,void*)override{return 1;}
    UpdateChainEntry* allocate_entry()override{return static_cast<UpdateChainEntry*>(allocate_bytes(sizeof(UpdateChainEntry)));}
    void release_entry(UpdateChainEntry* p)override{release_bytes(p);}
    void* allocate(u32 size)override{return allocate_bytes(size);}void release(void* p)override{release_bytes(p);}
};
void initialization(){
    AnmVm vm{};vm.position={11,22,33};vm.owner_tag=15;vm.flags=~0u;vm.initialize();
    assert(vm.flags==7&&vm.position.x==11&&vm.position.y==22&&vm.position.z==33&&vm.owner_tag==15);
    assert(vm.color==0xffffffff&&vm.scale.x==1&&vm.scale.y==1&&vm.geometry==nullptr);
}
}
int main(int argc,char** argv){
    arithmetic_mode(Precision::Single,Rounding::NearestEven);initialization();
    std::vector<u8> bytes;
    const bool builtin=argc==1||std::strcmp(argv[1],"-")==0;
    if(builtin)bytes=fixture();
    else{std::ifstream file(argv[1],std::ios::binary);assert(file);bytes.assign(std::istreambuf_iterator<char>(file),{});}
    std::ofstream trace;if(argc>2){trace.open(argv[2],std::ios::binary);assert(trace);trace<<"script,frame,world,ui,rng,rng_calls,visual_rng,visual_calls,root_hash,graph_hash\n";}
    u32 final_hash=0,scripts=0,preserved=0;bool high=false;
    {
        Services env(std::move(bytes));auto& manager=*env.manager;
        std::vector<AnmVm*> occupied;for(unsigned i=0;i<4098;++i)occupied.push_back(manager.allocate(env));
        assert(!manager.is_pooled(occupied.back()));for(auto* vm:occupied)manager.remove(*vm,env);
        assert(!manager.load(-1,"fixture.anm",env));
        auto* file=manager.load(0,"fixture.anm",env);assert(file&&file->loaded&&file->script_count>0);env.check();
        scripts=u32(file->script_count);high=reinterpret_cast<uintptr_t>(file->loaded)>UINT32_MAX;
        if(sizeof(void*)>4)assert(high&&reinterpret_cast<uintptr_t>(manager.pool)>UINT32_MAX);
        if(builtin)assert(file->script_count==6&&file->sprite_count==2&&file->texture_count==2);
        for(u32 index=0;index<scripts;++index){
            manager.release(env);const auto id=manager.create(*file,i32(index),15,AnimationPlacement::WorldBack,env,env);
            for(u32 frame=0;frame<120;++frame){
                if(frame==60)manager.registry.interrupt_and_update(id,1,env);
                manager.update_ui(env);manager.update_world(env);env.check();
                Hash root,graph;u32 world=0,ui=0;if(const auto* vm=manager.registry.find(id))root.vm(*vm);
                for(auto* node=manager.registry.world_head;node;node=node->next){++world;graph.vm(*node->value);}
                for(auto* node=manager.registry.ui_head;node;node=node->next){++ui;graph.vm(*node->value);}
                graph.add(manager.cursor);graph.add(manager.last_id);graph.add(manager.started_scripts);final_hash=graph.value;
                if(trace)trace<<index<<','<<frame<<','<<world<<','<<ui<<','<<env.script.seed<<','<<env.script.calls<<','<<env.visual.seed<<','<<env.visual.calls<<','<<root.value<<','<<graph.value<<'\n';
            }
        }
        preserved=env.preserved;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        assert(preserved>=4096);
#endif
    }
    if(trace){trace.close();assert(trace);}
    std::printf("pointer_width=%u resource_above_4g=%u scripts=%u frames=%u final_hash=%u preserved=%u allocations=0\n",unsigned(sizeof(void*)),unsigned(high),scripts,scripts*120,final_hash,preserved);
}
