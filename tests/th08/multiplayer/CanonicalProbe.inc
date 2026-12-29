// Read the private traces populated by multiplayer_canonical_state.
extern "C" EAGLER_WASM_EXPORT("mp_fixture_enemy_canonical")
const u32* mp_fixture_enemy_canonical(BrowserRuntime* runtime,u32 index){
    using namespace multiplayer;
    static std::vector<u32> out;out.assign(16,0);
    if(!runtime||!runtime->app.in_game()||index>481)return out.data();
    auto& g=runtime->app.game;StateHash world{g};Hash h;std::vector<u8> bytes;h.trace=&bytes;
    if(index==481){
        auto manager=g.enemies.state;
        for(auto& layer:manager.layers)layer=token<EclVm>(world.enemy(layer));
        for(auto& timeline:manager.timelines){timeline.program=nullptr;timeline.instruction=token<EclTimelineInstruction>(offset(timeline.instruction,g.program.data(),g.program.size()));}
        h.add(manager);
    }else{
        const auto* enemy=g.enemies.population.at(index);if(!enemy)return out.data();
        world.ecl(*enemy,h);
    }
    out[0]=1;out[1]=bytes.size();out[2]=h.value;out[3]=offsetof(EclVm,asynchronous);
    out[4]=offsetof(EclVm,asynchronous_generations);out[5]=sizeof(EclVm);
    out[6]=offsetof(EclVm,animation);out[7]=sizeof(AnmVm);out[8]=offsetof(EclVm,resolved_position);
    out[9]=offsetof(EclVm,position);out[10]=offsetof(EclVm,trail);
    out.resize(16+(bytes.size()+3)/4);std::memcpy(out.data()+16,bytes.data(),bytes.size());return out.data();
}
extern "C" EAGLER_WASM_EXPORT("mp_fixture_canonical_group_bytes")
const u32* mp_fixture_canonical_group_bytes(BrowserRuntime* runtime,u32 group){
    using namespace multiplayer;
    static std::vector<u32> words;words.clear();
    if(!runtime||group>=11){words.push_back(0);return words.data();}
    if(!multiplayer_canonical_state(runtime)||!CanonicalTrace(group)){words.push_back(0);return words.data();}
    const auto& bytes=*CanonicalTrace(group);words.resize(1+(bytes.size()+3)/4);words[0]=u32(bytes.size());
    if(!bytes.empty())std::memcpy(words.data()+1,bytes.data(),bytes.size());return words.data();
}
extern "C" EAGLER_WASM_EXPORT("mp_fixture_canonical_field_info")
const u32* mp_fixture_canonical_field_info(BrowserRuntime* runtime,u32 group,u32 offset){
    using namespace multiplayer;
    static u32 words[4]{};std::fill(words,words+4,~u32(0));
    if(!runtime||group>=11)return words;
    if(!multiplayer_canonical_state(runtime))return words;SnapshotCanonicalPlayerRegions();
    if(group==1){words[0]=CanonicalPlayerField(offset);words[1]=CanonicalPlayerFieldByteOffset(offset);words[2]=CanonicalPlayerSeat(offset);}
    else if(group==8){const auto field=CanonicalSupervisorField(offset);words[0]=field[0];words[1]=field[1];words[2]=~u32(0);}
    return words;
}
