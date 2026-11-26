#include "FrameImage.hpp"
#include "AnmCheckpoint.hpp"
#include "../game/AnmManager.hpp"
#include <algorithm>

namespace th17 {
bool AnmManager::save_rollback(multiplayer::FrameImage& image){
    if(!registry.save_rollback(image))return false;
    // Retired banks can still back scripts in an earlier registry image.
    ++rollback_leases;
    auto lease=std::shared_ptr<AnmManager>(this,[](AnmManager* owner){--owner->rollback_leases;});
    image.restore_with([lease=std::move(lease)]{return true;});
    image.save(error,rate);
    return true;
}

bool AnmRegistry::save_rollback(multiplayer::FrameImage& image){
    if(!pending_deletion.empty()||active_count!=groups[0].size()+groups[1].size())return false;

    struct SavedNode {
        Node* owner;
        AnmVm* borrowed;
        multiplayer::AnmCheckpoint value;
        u32 handle;
        bool active,registered,alternate,frozen;
        u32 draw_layer,draw_position;
        u32 child_start,child_count;
        SavedNode(Node& n,multiplayer::AnmCheckpoint::Storage& storage,std::vector<Node*>& children):
            owner(&n),borrowed(n.borrowed),value(borrowed?*borrowed:n.vm,n.rollback_curves,storage),
            handle(n.handle),active(n.active),registered(n.registered),alternate(n.alternate),frozen(n.frozen_root),
            draw_layer(n.draw_layer),draw_position(n.draw_position),
            child_start(u32(children.size())),child_count(n.children.size()){
            for(auto* child:n.children)children.push_back(child);
        }
    };
    struct Snapshot {
        std::vector<Node*> selected,children,free_overflow;
        std::vector<SavedNode> saved;
        multiplayer::AnmCheckpoint::Storage storage;
        // Capture only needs ownership and keys. Rebuild the lookup table on
        // restore so ordinary capture and release don't allocate map nodes.
        std::vector<std::pair<AnmVm*,std::shared_ptr<Node>>> borrowed;
        std::vector<u16> free_slots;
        decltype(AnmRegistry::layers) layers;

        void reset(){
            // The pool keeps one spare per type. Reuse enough space for
            // normal boss waves and bound the cached size after larger bursts.
            size_t bytes=saved.capacity()*sizeof(SavedNode)+storage.capacity_bytes()+
                (selected.capacity()+children.capacity()+free_overflow.capacity())*sizeof(Node*)+
                borrowed.capacity()*sizeof(decltype(borrowed)::value_type)+
                free_slots.capacity()*sizeof(u16);
            for(const auto& layer:layers)bytes+=layer.entries.capacity()*sizeof(AnmVm*);
            if(bytes>768*1024){*this=Snapshot{};return;}
            selected.clear();children.clear();saved.clear();storage.clear();
            borrowed.clear();free_slots.clear();free_overflow.clear();
            for(auto& layer:layers)layer.entries.clear();
        }
    };
    auto& snapshot=image.reuse<Snapshot>();
    auto& selected=snapshot.selected;
    selected.reserve(active_count+external.size());
    // Erasing a VM also clears its draw slot. The two registration groups
    // already contain every VM that could appear in a layer.
    for(const auto& group:groups)for(auto* n:group)selected.push_back(n);
    for(const auto& entry:external)selected.push_back(entry.second.get());
    auto& saved=snapshot.saved;
    auto& children=snapshot.children;
    auto& storage=snapshot.storage;
    size_t child_count=0,changing=0,trails=0;
    for(const auto* n:selected){
        const auto& vm=n->borrowed?*n->borrowed:n->vm;
        child_count+=n->children.size();
        changing+=multiplayer::AnmCheckpoint::changing(vm);
        trails+=bool(vm.geometry.trail);
    }
    saved.reserve((selected.size()+63)/64*64);
    children.reserve(child_count);
    storage.changing.reserve(changing);
    storage.trails.reserve(trails);
    for(auto* n:selected)saved.emplace_back(*n,storage,children);
    snapshot.borrowed.assign(external.begin(),external.end());
    snapshot.free_slots=free_slots;
    snapshot.free_overflow=free_overflow;
    snapshot.layers=layers;
#if TH17_ROOM_BENCHMARK
    image.payload[image.Animation]=u32(saved.capacity()*sizeof(SavedNode)+children.capacity()*sizeof(Node*)+storage.capacity_bytes());
    image.unused_capacity+=u32((saved.capacity()-saved.size())*sizeof(SavedNode));
#endif
    image.save(generation,active_count,next_slot,error);
    image.restore_with([this,checkpoint=&snapshot]{
        for(auto& group:groups){
            for(auto* n:group){n->children.clear();n->parent=nullptr;n->active=n->registered=false;n->handle=0;}
            group.clear();
        }
        for(auto& entry:external)entry.second->children.clear();
        external.clear();
        external.insert(checkpoint->borrowed.begin(),checkpoint->borrowed.end());
        overflow_handles.clear();
        pending_deletion.clear();
        update_next={};
        free_slots=checkpoint->free_slots;
        free_overflow=checkpoint->free_overflow;
        // Extra nodes allocated by the abandoned timeline stay recyclable.
        // Snapshot addresses remain valid while the registry is alive.
        for(const auto& entry:overflow){
            auto* n=entry.first;
            if(!n->active&&std::find(this->free_overflow.begin(),this->free_overflow.end(),n)==this->free_overflow.end())
                this->free_overflow.push_back(n);
        }
        for(const auto& row:checkpoint->saved){
            auto& n=*row.owner;
            n.borrowed=row.borrowed;
            row.value.restore(n.borrowed?*n.borrowed:n.vm,n.rollback_curves,checkpoint->storage);
            n.handle=row.handle;n.active=row.active;n.registered=row.registered;n.alternate=row.alternate;n.frozen_root=row.frozen;
            n.draw_layer=row.draw_layer;n.draw_position=row.draw_position;
            n.parent=nullptr;
        }
        auto& free=this->free_overflow;
        free.erase(std::remove_if(free.begin(),free.end(),[](const Node* n){return n->active;}),free.end());
        // Saved nodes begin with both registration groups in queue order.
        for(const auto& row:checkpoint->saved)if(row.registered){
            auto* n=row.owner;
            auto& list=groups[row.alternate];
            n->position=list.insert(list.end(),n->group_link);
            if(n->slot==slot_mask)overflow_handles.emplace(n->handle,n);
        }
        for(const auto& row:checkpoint->saved){
            auto& n=*row.owner;
            for(u32 i=row.child_start;i<row.child_start+row.child_count;++i){
                auto* child=checkpoint->children[i];
                child->parent=&n;child->child_position=n.children.insert(n.children.end(),child->child_link);
            }
        }
        layers=checkpoint->layers;
        return true;
    });
    return true;
}
}
