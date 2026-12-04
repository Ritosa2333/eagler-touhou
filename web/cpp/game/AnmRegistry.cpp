#include "AnmRegistry.hpp"
#include "AnmOverlay.hpp"
#include <algorithm>
namespace th17 {
void AnmRegistry::retire_resource(const AnmResource* resource)noexcept{if(!resource)return;for(auto& group:groups)for(auto* entry:group)if(entry->vm.resource==resource)entry->vm.visual.render_flags=(entry->vm.visual.render_flags&~64u)|32u;}
bool AnmRegistry::references_resource(const AnmResource* resource)const noexcept{
 if(!resource)return false;const auto uses=[&](auto&& self,const AnmVm& vm)->bool{if(vm.resource==resource||vm.sprite_resource==resource)return true;if(vm.geometry.overlay)for(const auto& panel:vm.geometry.overlay->panels)if(panel&&self(self,*panel))return true;return false;};
 for(u32 i=0;i<next_slot;i++)if(auto* entry=pooled(i);entry->active&&uses(uses,entry->vm))return true;
 for(const auto& entry:nodes)if(entry.second->active&&uses(uses,entry.second->vm))return true;
 for(const auto& entry:external)if(entry.second->active&&uses(uses,*entry.second->borrowed))return true;return false;
}
AnmRegistry::Node* AnmRegistry::pooled(u32 slot)const noexcept{
    const auto page=slot/page_size;
    return page<page_count?&pages[page][slot%page_size]:nullptr;
}
AnmRegistry::Node* AnmRegistry::node(AnmVm& vm)const noexcept{
    const auto address=reinterpret_cast<uintptr_t>(&vm);
    const auto within=[&](Node* page)->Node*{
        if(!page)return nullptr;
        const auto base=reinterpret_cast<uintptr_t>(&page[0].vm);
        if(address<base||address-base>=size_t(page_size)*sizeof(Node)||(address-base)%sizeof(Node)!=0)return nullptr;
        return &page[(address-base)/sizeof(Node)];
    };
    if(auto* entry=within(recent_page))return entry;
    auto page=std::upper_bound(address_pages.begin(),address_pages.end(),address,
        [](uintptr_t key,const Node* first){return key<reinterpret_cast<uintptr_t>(&first->vm);});
    if(page!=address_pages.begin())if(auto* entry=within(*--page)){
        recent_page=*page;
        return entry;
    }
    const auto it=nodes.find(&vm);if(it!=nodes.end())return it->second;const auto borrowed=external.find(&vm);return borrowed==external.end()?nullptr:borrowed->second.get();
}
AnmVm* AnmRegistry::allocate(){
    Node* entry=nullptr;if(!free_slots.empty()){entry=pooled(free_slots.back());free_slots.pop_back();}
    else if(next_slot<slot_mask){
        const auto slot=next_slot++;
        if(slot/page_size==page_count){
            auto page=std::make_unique<Node[]>(page_size);
            auto* first=page.get();
            const auto position=std::lower_bound(address_pages.begin(),address_pages.end(),first,
                [](const Node* a,const Node* b){return reinterpret_cast<uintptr_t>(a)<reinterpret_cast<uintptr_t>(b);});
            address_pages.insert(position,first);
            pages[page_count++]=std::move(page);
        }
        entry=pooled(slot);
        if(entry->slot!=slot_mask)entry->vm=AnmVm{};
        entry->slot=slot;
    }
    else if(!free_overflow.empty()){entry=free_overflow.back();free_overflow.pop_back();entry->vm=AnmVm{};}
    else{auto extra=std::make_unique<Node>();entry=extra.get();nodes.emplace(&entry->vm,entry);overflow.emplace(entry,std::move(extra));}
    entry->active=true;entry->registered=false;entry->handle=0;entry->parent=nullptr;entry->children.clear();entry->vm.rotation_parent=entry->vm.creation_parent=nullptr;active_count++;return &entry->vm;
}
u32 AnmRegistry::submit(AnmVm& vm,u32 ordering){
    auto* entry=node(vm);if(!entry||entry->borrowed||!entry->active||entry->registered){error="Animation instance cannot be registered";return 0;}
    generation=(generation+1)&generation_mask;if(!generation)generation=1;entry->handle=(generation<<slot_bits)|(entry->slot&slot_mask);entry->alternate=ordering&4;
    auto& list=groups[entry->alternate];if(ordering&2)entry->position=list.insert(list.begin(),entry->group_link);else entry->position=list.insert(list.end(),entry->group_link);entry->registered=true;if(entry->slot==slot_mask)overflow_handles.emplace(entry->handle,entry);return entry->handle;
}
AnmVm* AnmRegistry::find(u32 handle)const noexcept{
    if(!handle)return nullptr;const u32 slot=handle&slot_mask;
    if(slot<slot_mask){auto* entry=pooled(slot);return entry&&entry->active&&entry->handle==handle?&entry->vm:nullptr;}
    const auto range=overflow_handles.equal_range(handle);if(range.first==range.second)return nullptr;
    auto next=range.first;++next;if(next==range.second)return &range.first->second->vm;
    // A forced generation wrap can produce duplicate overflow handles. The
    // original chooses the first queued instance across the two groups.
    for(const auto& list:groups)for(auto* entry:list)if(entry->handle==handle)return &entry->vm;return nullptr;
}
bool AnmRegistry::attach(AnmVm& child,AnmVm& parent){
    // Children retain their resource script identity for game callbacks.
    auto* entry=node(child);auto* owner=node(parent);if(!entry||entry->borrowed||!entry->active||entry==owner||entry->parent){error="Animation child relationship invalid";return false;}
    // Player and bullet objects embed their root VM instead of allocating it
    // in the global pool. Track only its child list; never own its lifetime.
    if(!owner){auto borrowed=std::make_shared<Node>();borrowed->borrowed=&parent;borrowed->active=true;owner=borrowed.get();external.emplace(&parent,std::move(borrowed));}
    if(!owner->active){error="Animation parent inactive";return false;}
    for(auto* ancestor=owner;ancestor;ancestor=ancestor->parent)if(ancestor==entry){error="Animation parent cycle";return false;}
    entry->parent=owner;entry->child_position=owner->children.insert(owner->children.begin(),entry->child_link);return true;
}
void AnmRegistry::collect(Node& entry){
    for(auto* child:entry.children)collect(*child);
    const auto position=entry.deletion_position;
    if((entry.vm.visual.render_flags&0x60)!=0x40&&
       (position>=pending_deletion.size()||pending_deletion[position]!=&entry)){
        entry.deletion_position=u32(pending_deletion.size());
        pending_deletion.push_back(&entry);
    }
    entry.vm.rotation_parent=entry.vm.creation_parent=nullptr;entry.vm.visual.render_flags=(entry.vm.visual.render_flags&~32u)|64;
}
void AnmRegistry::erase(Node& entry){
    if(entry.borrowed){external.erase(entry.borrowed);return;}
    // Both queues can be drained out of order by an immediate tree deletion.
    // Leave holes so removing an entry never shifts the remaining order.
    const auto deletion=entry.deletion_position;
    if(deletion<pending_deletion.size()&&pending_deletion[deletion]==&entry)pending_deletion[deletion]=nullptr;
    auto& layer=layers[entry.draw_layer];
    const auto position=entry.draw_position;
    if(position<layer.entries.size()&&layer.entries[position]==&entry.vm){
        layer.entries[position]=nullptr;
        layer.first_removed=std::min(layer.first_removed,position);
    }
    if(entry.vm.geometry.gather)for(auto& h:entry.vm.geometry.gather->handles){auto* child=find(h);if(!child){h=0;continue;}child->visual.flags&=~1u;child->visible=false;child->instruction_offset=-1;}
    if(entry.registered){
        if(update_next==entry.position)++update_next;
        groups[entry.alternate].erase(entry.position);
        if(entry.slot==slot_mask){const auto range=overflow_handles.equal_range(entry.handle);for(auto it=range.first;it!=range.second;++it)if(it->second==&entry){overflow_handles.erase(it);break;}}
    }
    if(auto* parent=entry.parent){
        parent->children.erase(entry.child_position);
        if(parent->frozen_root&&parent->children.empty())external.erase(parent->borrowed);
        entry.parent=nullptr;
    }
    for(auto* child:entry.children){child->parent=nullptr;child->vm.rotation_parent=child->vm.creation_parent=nullptr;}entry.children.clear();
    entry.vm.rotation_parent=entry.vm.creation_parent=nullptr;entry.vm.instruction_offset=-1;entry.active=entry.registered=false;entry.handle=0;active_count--;
    if(entry.slot<slot_mask)free_slots.push_back(u16(entry.slot));else free_overflow.push_back(&entry);
}
bool AnmRegistry::discard(AnmVm& vm){auto* entry=node(vm);if(!entry||!entry->active)return true;if(!entry->children.empty()){error="Animation with children needs recursive deletion";return false;}erase(*entry);return true;}
void AnmRegistry::destroy_subtree(Node& entry){
    while(!entry.children.empty())destroy_subtree(*entry.children.front());
    erase(entry);
}
bool AnmRegistry::destroy_tree(AnmVm& vm){
    auto* entry=node(vm);
    if(!entry||!entry->active)return true;
    // Keep a frozen root alive until its explicit tree deletion finishes.
    entry->frozen_root=false;
    destroy_subtree(*entry);
    return true;
}
bool AnmRegistry::preserve_embedded_children(AnmVm& vm){
    auto it=external.find(&vm);if(it==external.end())return true;auto owner=std::move(it->second);external.erase(it);
    if(owner->children.empty())return true;owner->vm=vm;owner->vm.sprite_source=nullptr;owner->borrowed=&owner->vm;owner->frozen_root=true;
    const auto remap=[&](auto&& self,Node& entry)->void{if(entry.vm.creation_parent==&vm)entry.vm.creation_parent=&owner->vm;if(entry.vm.rotation_parent==&vm)entry.vm.rotation_parent=&owner->vm;for(auto* child:entry.children)self(self,*child);};
    for(auto* child:owner->children)remap(remap,*child);const auto* key=owner->borrowed;external.emplace(const_cast<AnmVm*>(key),std::move(owner));return true;
}
void AnmRegistry::retire(Node& entry){if(entry.vm.visual.render_flags&0x4000000)return;entry.vm.visual.render_flags=(entry.vm.visual.render_flags&~64u)|32;for(auto* child:entry.children)retire(*child);}
bool AnmRegistry::retire_children(AnmVm& vm){auto* entry=node(vm);if(!entry||!entry->active)return true;for(auto* child:entry->children)retire(*child);return true;}
void AnmRegistry::queue_draw(Node& entry){
    i32 index=entry.vm.visual.layer;
    if(entry.alternate){
        if(index>=24&&index<=31)index+=12;
        else if(index<36||index>42)index=38;
    }else if(index>=36&&index<=42)index-=12;
    // Rendering chooses a layer without rewriting the script's value.
    const i32 limit=entry.alternate?i32(layers.size()):36;
    if(index<0||index>=limit)return;
    auto& entries=layers[index].entries;
    entry.draw_layer=u32(index);
    entry.draw_position=u32(entries.size());
    entries.push_back(&entry.vm);
}
const std::vector<AnmVm*>& AnmRegistry::layer(u32 index)const noexcept{
    auto& layer=layers[index];
    if(layer.first_removed!=UINT32_MAX){
        auto& entries=layer.entries;
        u32 write=layer.first_removed;
        for(u32 read=write+1;read<entries.size();++read){
            auto* vm=entries[read];
            if(!vm)continue;
            node(*vm)->draw_position=write;
            entries[write++]=vm;
        }
        entries.resize(write);
        layer.first_removed=UINT32_MAX;
    }
    return layer.entries;
}
bool AnmRegistry::update(bool alternate,Rng& random,float rate){
    const u32 first=alternate?36:0,last=alternate?u32(layers.size()):36;
    for(u32 i=first;i<last;++i){
        layers[i].entries.clear();
        layers[i].first_removed=UINT32_MAX;
    }
    update_next=groups[alternate].begin();
    const auto end=groups[alternate].end();
    while(update_next!=end){
        auto* entry=*update_next++;
        const u32 mode=entry->vm.visual.render_flags>>5&3;
        if(mode==1){collect(*entry);continue;}
        if(mode)continue;
        const auto handle=entry->handle;
        const int result=entry->vm.tick(random,rate);
        if(result<0){error=entry->vm.error;update_next={};return false;}
        if(!entry->registered||entry->handle!=handle)continue;
        if(result)collect(*entry);
        else queue_draw(*entry);
    }
    update_next={};
    // The source queues children first and prepends each entry, so release is
    // parent first. Freed pool slots are placed at the front of the free list.
    while(!pending_deletion.empty()){
        auto* entry=pending_deletion.back();
        pending_deletion.pop_back();
        if(entry)erase(*entry);
    }
    return true;
}
bool AnmRegistry::pause_tree(AnmVm& vm,bool paused){auto* entry=node(vm);if(!entry||!entry->active)return true;if(paused)vm.visual.flags&=~2u;else vm.visual.flags|=2;for(auto* child:entry->children)if(!pause_tree(child->vm,paused))return false;return true;}
bool AnmRegistry::interrupt(AnmVm& vm,i32 label,Rng& random,float rate,bool immediate){
    auto* entry=node(vm);if(!entry||!entry->active)return true;if(vm.object_host&&!vm.object_host->interrupt_effect(vm,label,rate))return false;vm.pending_interrupt=label;if(immediate&&vm.tick(random,rate)<0){error=vm.error;return false;}
    for(auto* child:entry->children){if(child->vm.object_host&&!child->vm.object_host->interrupt_effect(child->vm,label,rate))return false;child->vm.pending_interrupt=label;if(immediate&&child->vm.tick(random,rate)<0){error=child->vm.error;return false;}}return true;
}
u32 AnmRegistry::handle(const AnmVm& vm)const noexcept{auto* entry=node(const_cast<AnmVm&>(vm));return entry?entry->handle:0;}
std::vector<AnmVm*> AnmRegistry::children(const AnmVm& vm)const{std::vector<AnmVm*> result;const auto* entry=node(const_cast<AnmVm&>(vm));if(entry)for(auto* child:entry->children)result.push_back(&child->vm);return result;}
AnmVm* AnmRegistry::find_child_script(AnmVm& vm,i32 script,i32 occurrence)const noexcept{auto* entry=node(vm);if(!entry||occurrence<0)return nullptr;for(auto* child:entry->children){if(child->vm.source_script==script||script==-1){if(occurrence==0)return &child->vm;occurrence--;}if(!child->children.empty())if(auto* found=find_child_script(child->vm,script,occurrence))return found;}return nullptr;}
u32 AnmRegistry::slot(const AnmVm& vm)const noexcept{auto* entry=node(const_cast<AnmVm&>(vm));return entry?entry->slot:slot_mask;}
u32 AnmRegistry::ordered_handle(bool alternate,u32 index)const noexcept{for(auto* entry:groups[alternate])if(index--==0)return entry->handle;return 0;}
}
