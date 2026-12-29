#include "AsciiManager.hpp"
#include "BackgroundScript.hpp"
#include "EffectSystem.hpp"
#include "EnemyDrawing.hpp"
#include "PlayerBombPatterns.hpp"
#include <algorithm>

namespace th08 {
const float* AsciiManager::audit_presentation_sample(uintptr_t object)const{
    static float out[20];std::fill(out,out+20,0.0f);
    const AnmVm* current=nullptr;const presentation::VisualSample* before=nullptr;
    const auto bind=[&](const AnmVm& vm,const presentation::VisualSample& sample){if(object==reinterpret_cast<uintptr_t>(&vm)){current=&vm;before=&sample;}};
    bind(state.gauge,presentation_state.gauge_vm);bind(state.human_icon,presentation_state.human_icon_vm);bind(state.youkai_icon,presentation_state.youkai_icon_vm);
    bind(state.cursor,presentation_state.cursor_vm);bind(state.percentage,presentation_state.percentage_vm);bind(state.border,presentation_state.border_vm);
    if(!current||!before)return out;
    out[0]=before->file?1.0f:0.0f;out[1]=before->file==current->anmFile?1.0f:0.0f;out[2]=before->script_start==current->beginningOfScript?1.0f:0.0f;
    out[3]=float(before->script);out[4]=float(current->scriptIndex);out[5]=before->visible?1.0f:0.0f;out[6]=current->visible?1.0f:0.0f;
    out[7]=float(before->color1.a);out[8]=float(current->color1.a);out[9]=float(before->continuous);out[10]=float(presentation::VisualSample::continuous_fields(*current));
    out[11]=before->matches(*current)?1.0f:0.0f;out[12]=presentation_state.valid?1.0f:0.0f;out[13]=presentation::active?1.0f:0.0f;
    out[14]=presentation::world_alpha;out[15]=float(current->currentTimeInScript.current);out[16]=float(current->interpCurrentTimers[AnmInterp_Alpha1].current);out[17]=float(current->interpEndTimers[AnmInterp_Alpha1].current);
    out[18]=float(presentation_marker.last_epoch&0xffffffu);out[19]=float(presentation::calculation_epoch&0xffffffu);return out;
}

bool BackgroundScript::audit_cameras(SceneCamera& previous,SceneCamera& current,bool& rebased)const{
    previous=presentation_previous_camera;current=state.camera;rebased=presentation_camera_rebased;return presentation_camera_valid;
}

const float* EffectSystem::audit_presentation_sample(uintptr_t object)const{
    static float out[16];std::fill(out,out+16,0.0f);
    const auto* begin=state.objects;const auto* end=std::end(state.objects);const auto* current=reinterpret_cast<const EffectState*>(object);
    if(current<begin||current>=end)return out;const size_t index=size_t(current-begin);const auto& before=presentation_previous[index];
    out[0]=before.active?1.0f:0.0f;out[1]=float(before.age);out[2]=float(before.kind);out[3]=before.visual.scale.x;out[4]=before.visual.scale.y;
    out[5]=float(before.visual.color1.a);out[6]=float(before.visual.continuous);out[7]=before.position.x;out[8]=before.position.y;
    out[9]=current->scale.x;out[10]=current->scale.y;out[11]=float(current->color1.a);out[12]=float(presentation::VisualSample::continuous_fields(*current));
    out[13]=current->position.x;out[14]=current->position.y;out[15]=float(presentation_marker.last_epoch&0xffffffu);return out;
}

const float* EnemyDrawing::audit_presentation_sample(uintptr_t object,u32 index)const{
    static float out[28];std::fill(out,out+28,0.0f);if(index>=3)return out;
    auto* enemy=reinterpret_cast<EclVm*>(object);const auto found=previous.find(enemy);if(found==previous.end()||!found->second.active)return out;
    const auto& sample=found->second;const auto& before=sample.visual[index];const auto& current=enemy->animation[index];
    out[0]=1;out[1]=float(sample.age);out[2]=float(enemy->lifetime.current);out[3]=float(sample.subroutine);out[4]=float(enemy->main_context.subroutine);out[5]=float(index);
    out[6]=float(before.continuous);out[7]=float(presentation::VisualSample::continuous_fields(current));out[8]=current.usePosOffset?1.0f:0.0f;
    out[9]=before.visible?1.0f:0.0f;out[10]=current.visible?1.0f:0.0f;out[11]=before.matches(current)?1.0f:0.0f;
    out[12]=before.pos2.x;out[13]=before.pos2.y;out[14]=before.pos2.z;out[15]=current.pos2.x;out[16]=current.pos2.y;out[17]=current.pos2.z;
    out[18]=before.pos.x;out[19]=before.pos.y;out[20]=before.pos.z;out[21]=current.pos.x;out[22]=current.pos.y;out[23]=current.pos.z;
    out[24]=float(current.interpCurrentTimers[AnmInterp_Pos].current);out[25]=float(current.interpEndTimers[AnmInterp_Pos].current);out[26]=float(current.currentTimeInScript.current);out[27]=float(current.scriptIndex);
    return out;
}

const float* PlayerBombPatterns::audit_presentation_sample(uintptr_t object,u32 part)const{
    static float out[24];std::fill(out,out+24,0.0f);
    const auto* begin=objects.objects;const auto* end=objects.objects+128;const auto* current=reinterpret_cast<const PlayerBombObject*>(object);
    if(current<begin||current>=end||part>=8)return out;
    const size_t index=size_t(current-begin);const auto& before=presentation_previous[index];const auto& vm=current->animation[part];
    const auto& visual=part?presentation_additional[part-1]:before.visual;const i32 previous_age=part?presentation_additional_age[part-1]:before.age;
    out[0]=float(index);out[1]=float(before.state);out[2]=float(current->state);out[3]=float(before.script);out[4]=float(vm.scriptIndex);
    out[5]=float(previous_age);out[6]=float(vm.currentTimeInScript.current);out[7]=before.position.x;out[8]=before.position.y;out[9]=before.position.z;
    out[10]=current->position.x;out[11]=current->position.y;out[12]=current->position.z;out[13]=visual.scale.x;out[14]=visual.scale.y;
    out[15]=vm.scale.x;out[16]=vm.scale.y;out[17]=float(visual.color1.a);out[18]=float(vm.color1.a);out[19]=float(visual.continuous);
    out[20]=float(presentation::VisualSample::continuous_fields(vm));out[21]=float(presentation_marker.last_epoch&0xffffffu);out[22]=float(bomb.timer.current);out[23]=float(current->frame);
    return out;
}
}
