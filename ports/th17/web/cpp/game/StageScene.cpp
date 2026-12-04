#include "StageScene.hpp"
namespace th17 {
StageScene::StageScene(const StageResource& f,AnmManager& a,AnmEnvironment& env,StageSceneServices& world,i32 id):file(f),animations(a),environment(env),services(world),bank(id),primitives(f.animation_count),object_flags(f.objects.size()),instance_flags(f.instances.size()),script(f,*this){}
StageScene::~StageScene(){for(auto& vm:primitives)animations.registry.destroy_tree(vm);for(auto& vm:embedded)animations.registry.destroy_tree(vm);}
bool StageScene::fail(const std::string& message){error=message;return false;}
bool StageScene::bind(AnmVm& vm,i32 index){if(!animations.bind_template(vm,bank,index))return fail(animations.error);vm.rotation_parent=vm.creation_parent=nullptr;if(animations.tick_instance(vm)<0)return fail(animations.error);return true;}
bool StageScene::initialize(const StageCamera& initial_camera){
    if(initialized)return fail("Background scene already initialized");if(!file.error.empty())return fail(file.error);if(!animations.resource(bank))return fail("Background animation bank unavailable");
    script.state.camera=initial_camera;view_direction=initial_camera.direction;script.state.camera.position={0,0,-600};script.state.camera.direction={0,300,600};script.state.camera.up={0,1,0};script.state.camera.eye_offset={};script.state.camera.target_offset={};script.state.timer.set(0);script.state.culling_distance_squared=9999999.f;
    for(u32 i=0;i<file.objects.size();++i){object_flags[i]=1;for(const auto& p:file.objects[i].primitives){if(p.animation>=primitives.size())return fail("Background primitive index outside pool");if(!bind(primitives[p.animation],p.script))return false;}}
    stage_bounds.reserve(file.objects.size());
    for(const auto& object:file.objects)stage_bounds.push_back(StageVisibility::bounds(object));
    for(u32 i=0;i<file.instances.size();++i){
        const auto& instance=file.instances[i];
        instance_flags[i]=instance.flags;
        layer_instances[file.objects[u32(instance.object)].layer].push_back(i);
    }
    initialized=true;return true;
}
bool StageScene::clear_color(u32 value){color=value;return true;}
bool StageScene::animation(u32 index,i32 value,i32){if(index>=embedded.size())return fail("Background embedded slot outside pool");auto& vm=embedded[index];if(value==-2||value==-1){vm.visual.flags&=~1u;vm.visible=false;if(value==-1)vm.instruction_offset=-1;}else if(value>=0&&!bind(vm,value))return false;return true;}
bool StageScene::deformation(i32 mode,i32 index){if(!services.begin_deformation(mode,index))return fail("Background deformation creation unavailable");deforming=true;return true;}
bool StageScene::object_interrupt(i32 label){return interrupt_objects(label);}
bool StageScene::interrupt(i32 label){if(!script.interrupt(label))return fail(script.error);return true;}
bool StageScene::interrupt_objects(i32 label){auto interrupt=[&](AnmVm& vm){if(!animations.interrupt_effect(vm,label,rate))return fail(animations.error);vm.pending_interrupt=label;if(animations.tick_instance(vm)<0)return fail(animations.error);return true;};for(auto& vm:primitives)if(!interrupt(vm))return false;for(auto& vm:embedded)if(!interrupt(vm))return false;return true;}
bool StageScene::update(const StageSceneFrame& f){
    if(!error.empty())return false;if(!initialized)return fail("Background scene not initialized");if((f.flags&8)||((f.flags&4)&&f.transition_age>=60))return true;rate=f.rate;animations.rate=rate;script.state.camera.animation_delta={};
    // The original normalizes the prior frame's direction before executing STD.
    const auto& d=script.state.camera.direction;const auto& o=script.state.camera.target_offset;const auto reference=normalize_scene_vector({float(d.x+o.x),float(d.y+o.y),float(d.z+o.z)});view_direction=reference;
    if(!(f.flags&4)||f.transition_age<30){for(u32 i=0;i<file.objects.size();++i){if(!(object_flags[i]&1))continue;u32 active=0;for(const auto& p:file.objects[i].primitives){auto& vm=primitives[p.animation];if(animations.tick_instance(vm)<0)return fail(animations.error);if(vm.instruction_offset>=0)active++;}if(!active)object_flags[i]&=~1u;}if(!script.step(rate))return fail(script.error);}
    // Publish the STD camera before the embedded and ordinary ANM passes.
    // This displacement belongs to animations with flag 0x8000; player and
    // enemy world movement use their separate per-frame displacement.
    environment.camera_origin=script.state.camera.eye_offset;environment.screen_translation=script.state.camera.position;environment.reference_position=view_direction;environment.background_delta=script.state.camera.animation_delta;
    for(auto& vm:embedded)if(animations.tick_instance(vm)<0)return fail(animations.error);
    if(deforming&&!services.update_deformation(script.state,rate))return fail("Background deformation update unavailable");frames++;return true;
}
bool StageScene::draw(AnmRenderer& renderer,ZunGraphics& graphics,i32 layer,const GraphicsViewport& viewport,Vec2 origin){
    return draw_layers(renderer,graphics,layer,layer,viewport,origin);
}
std::vector<u8>& StageScene::visibility_for(const AnmCamera& camera,const GraphicsViewport& viewport,Vec2 origin){
    std::array<u32,41> key;
    const auto append=[&](size_t offset,const Matrix4& matrix){
        for(size_t i=0;i<16;++i)key[offset+i]=float_to_bits(matrix.m[i]);
    };
    append(0,camera.view);
    append(16,camera.projection);
    key[32]=float_to_bits(camera.eye.x);
    key[33]=float_to_bits(camera.eye.y);
    key[34]=float_to_bits(camera.eye.z);
    // Each viewport location/dimension is a full 32-bit integer.
    // Fold none of the float inputs, including signed zero.
    key[35]=viewport.x;key[36]=viewport.y;key[37]=viewport.width;key[38]=viewport.height;
    key[39]=float_to_bits(viewport.near_depth);key[40]=float_to_bits(viewport.far_depth);
    for(auto& entry:visibility_cache)
        if(entry.valid&&entry.key==key&&entry.origin[0]==float_to_bits(origin.x)&&
           entry.origin[1]==float_to_bits(origin.y)&&entry.distance==float_to_bits(script.state.culling_distance_squared))
            return entry.entries;
    auto& entry=visibility_cache[next_visibility_cache];
    next_visibility_cache=(next_visibility_cache+1)%visibility_cache.size();
    entry.key=key;
    entry.origin={float_to_bits(origin.x),float_to_bits(origin.y)};
    entry.distance=float_to_bits(script.state.culling_distance_squared);
    entry.entries.assign(file.instances.size(),0);
    entry.valid=true;
    return entry.entries;
}
bool StageScene::draw_layers(AnmRenderer& renderer,ZunGraphics& graphics,i32 first,i32 last,const GraphicsViewport& viewport,Vec2 origin){
    if(!error.empty())return false;if(!initialized)return fail("Background scene not initialized");auto camera_state=script.state.camera;camera_state.direction=view_direction;const auto camera=stage_camera(camera_state,viewport);renderer.set_viewport(viewport);renderer.set_camera(camera);
    const StageVisibility visibility(camera,viewport,origin,script.state.culling_distance_squared);
    auto& visible=visibility_for(camera,viewport,origin);
    for(i32 layer=first;layer<=last;++layer){
        if(!draw_layer(renderer,graphics,layer,camera,visibility,visible))return false;
        if(layer==last)break;
    }
    return true;
}
bool StageScene::draw_layer(AnmRenderer& renderer,ZunGraphics& graphics,i32 layer,const AnmCamera& camera,const StageVisibility& visibility,std::vector<u8>& visible){
    for(u32 i=0;i<embedded.size();++i)if(script.state.animation_layers[i]==layer){renderer.flush();graphics.set_fog(false);graphics.set_depth_mask(false);if(renderer.draw(embedded[i])==-2)return fail(renderer.error);}
    renderer.flush();if(!draw_objects){graphics.set_depth_mask(false);return true;}graphics.set_fog(true);
    if(layer<i32(INT8_MIN)||layer>i32(INT8_MAX))return true;
    for(u32 i:layer_instances[u8(layer)]){const auto& instance=file.instances[i];const auto& object=file.objects[u32(instance.object)];
        auto& result=visible[i];
        if(!result)result=visibility.visible(stage_bounds[u32(instance.object)],instance.position)?2:1;
        if(result==1){culled_instances++;instance_flags[i]&=~1;continue;}object_flags[u32(instance.object)]|=2;
        for(const auto& p:object.primitives){if(p.type!=0)continue;auto& vm=primitives[p.animation];auto& v=vm.visual;const u32 mode=v.draw_mode();if(mode>=4){v.translation={float(p.position.x+instance.position.x),float(p.position.y+instance.position.y),float(p.position.z+instance.position.z)};// The original looks up the selected bank/index only for a nonzero
            // STD size. A delayed sprite instruction can leave vm.sprite null.
            if(p.size.x!=0||p.size.y!=0){auto* source=vm.sprite_resource?vm.sprite_resource:vm.resource;if(!source||v.sprite<0||u32(v.sprite)>=source->sprites.size())return fail("Background primitive sprite unavailable");const auto& sprite=source->sprites[u32(v.sprite)];if(p.size.x!=0){v.scale.x=float(p.size.x/sprite.width);v.flags|=8;}if(p.size.y!=0){v.scale.y=float(p.size.y/sprite.height);v.flags|=8;}}}
            const bool fog=mode==8||mode==24,depth_write=!(v.flags&0x2000);if(graphics.pipeline().fog!=fog||graphics.pipeline().depthWrite!=depth_write)renderer.flush();graphics.set_depth_mask(depth_write);graphics.set_fog(fog);graphics.set_fog_color(camera.fog_color);graphics.set_fog_range(camera.fog_near,camera.fog_far);if(renderer.draw(vm)==-2)return fail(renderer.error);drawn_primitives++;
        }instance_flags[i]|=1;drawn_instances++;
    }renderer.flush();graphics.set_depth_mask(false);return true;
}
AnmVm* StageScene::primitive(u32 index)noexcept{return index<primitives.size()?&primitives[index]:nullptr;}
AnmVm* StageScene::slot(u32 index)noexcept{return index<embedded.size()?&embedded[index]:nullptr;}
u8 StageScene::object_state(u32 index)const noexcept{return index<object_flags.size()?object_flags[index]:0;}
i16 StageScene::instance_state(u32 index)const noexcept{return index<instance_flags.size()?instance_flags[index]:0;}
}
