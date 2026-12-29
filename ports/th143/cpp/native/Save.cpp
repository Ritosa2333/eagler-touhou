#include "Save.hpp"
#include "../core/Runtime.hpp"
#include <SDL3/SDL.h>
#include <eagler/audio/LauncherVolume.hpp>
#include <eagler/io/SdlCallbackLaunch.hpp>
#include <filesystem>
#include <algorithm>
#include <cstdio>
#include <stdexcept>

namespace th143 {
namespace fs=std::filesystem;

void Save::publish(int slot,const std::string& path,const Bytes& bytes) {
    const auto row=resources.metadata("replay",slot,bytes);
    const auto meta=row.at("metadata").get<Bytes>();
    if(meta.size()!=0xa8 || !boot_replay_entry(slot,meta.data(),row.at("row").get<std::string>().c_str(),
                                               row.at("saveRow").get<std::string>().c_str()))
        throw std::runtime_error("Invalid TH143 replay entry");
    files.at(slot)=path;
}

void Save::open() {
    const auto path=fs::u8path(folder);
    const auto score=resources.metadata("restore",nullptr,fs::exists(path/"scoreth143.dat")
        ?readFile(folder+"scoreth143.dat",1048576):Bytes{});
    for(auto& [key,value]:score.at("records").items()) {
        int d=0,s=0;
        if(std::sscanf(key.c_str(),"%d-%d",&d,&s)!=2||d<1||d>10||s<1||s>10)
            throw std::runtime_error("Invalid TH143 score index");
        auto& r=records[d-1][s-1];
        r=value.get<Record>();
        boot_set_scene_record(d-1,s-1,r[0],r[1],r[2],r[3]);
    }
    auto progress=score.at("progress").get<std::vector<int>>();
    if(!boot_progress_restore(progress.data(),int(progress.size())))
        throw std::runtime_error("Invalid TH143 progression");
    revision=boot_progress_revision();
    if(fs::exists(path/"th143.cfg")) {
        const auto config=Json::parse(readFile(folder+"th143.cfg",65536));
        int music=config.at("music"),effects=config.at("effects");
        if(config.at("version")!=1||music<0||music>100||effects<0||effects>100)
            throw std::runtime_error("Invalid TH143 configuration");
        eagler::audio::launcherVolume.Load(music,effects);
        boot_host_config(music,effects);
    }
    std::vector<fs::path> replays;
    if(fs::exists(path/"replay")) {
        for(auto it=fs::recursive_directory_iterator(path/"replay");it!=fs::recursive_directory_iterator();++it) {
            if(it.depth()>=1) it.disable_recursion_pending();
            if(!it->is_regular_file()) continue;
            const auto ext=it->path().extension().string();
            if(SDL_strcasecmp(ext.c_str(),".rpy")==0||SDL_strcasecmp(ext.c_str(),".rpyx")==0)
                replays.push_back(it->path());
        }
    }
    std::sort(replays.begin(),replays.end());
    int user=25;
    for(auto& file:replays) {
        const auto name=eagler::io::SdlCallbackLaunch::Path(file);
        const auto stem=eagler::io::SdlCallbackLaunch::Path(file.stem());
        int index=0;
        const bool numbered=file.parent_path()==path/"replay"&&stem.size()==8&&
            std::sscanf(stem.c_str(),"th143_%02d",&index)==1&&index>0&&index<=25;
        const int slot=numbered?index-1:user++;
        if(slot>=75) continue;
        try { publish(slot,name,readFile(name,16*1024*1024)); }
        catch(const std::exception& e) { SDL_Log("TH143 replay skipped: %s",e.what()); }
    }
    boot_replay_ready(1);
}

void Save::select(int d,int s) {
    if(unsigned(d)>=10||unsigned(s)>=10) throw std::runtime_error("Invalid TH143 scene");
    day=d; scene=s; recorded.clear(); playback.clear(); frame=-1;
    const auto& r=records[d][s];
    stage_restore_record(r[0],r[1],r[2],r[3]);
}

void Save::suspend() {
    flush(true);
    day=scene=-1;
}

void Save::restoreReplay(int slot,int& d,int& s) {
    auto metadata=resources.metadata("replay",slot,readFile(files.at(slot),16*1024*1024));
    d=metadata.at("day"); s=metadata.at("scene");
    playback.clear();
    for(auto& row:resources.metadata("motion"))
        playback[row.at(0).get<int>()]=row.at(1).get<std::array<float,2>>();
}

void Save::beforeTick() {
    int next=stage_replay_frame();
    if(next<frame) recorded.clear();
    frame=next;
    stage_host_motion(0,0,-1);
    if(stage_replay_mode()==2) {
        auto point=playback.find(frame);
        if(point!=playback.end()) stage_host_motion(point->second[0],point->second[1],2);
    }
}

void Save::afterTick() {
    const auto* motion=stage_host_applied();
    if(stage_replay_mode()==1&&motion[0]) recorded[frame]={motion[1],motion[2]};
    if(day>=0&&stage_replay_mode()!=2) {
        auto& previous=records[day][scene];
        const auto* value=stage_record();
        if(!std::equal(previous.begin(),previous.end(),value)) {
            auto* stats=stage_save_stats();
            Record record{value[0],value[1],value[2],value[3]};
            resources.metadata("record",{{"day",day},{"scene",scene},{"record",record},
                                          {"primary",stats[0]},{"earned",stats[1]}});
            previous=record;
            boot_set_scene_record(day,scene,value[0],value[1],value[2],value[3]);
            dirty=true;
        }
    }
    saveReplay();
    flush(false);
}

void Save::saveReplay() {
    const auto* state=boot_replay_save_state();
    if(!state[2]||lastSave==state[0]) return;
    lastSave=state[0];
    try {
        const int slot=state[1];
        if(unsigned(slot)>=25) throw std::runtime_error("Invalid TH143 replay save slot");
        stage_replay_finalize(boot_replay_name(),boot_replay_timestamp(),0);
        int size=stage_replay_body_size();
        const auto* body=stage_replay_body_ptr();
        if(size<=0||!body) throw std::runtime_error("No recorded TH143 inputs");
        auto bytes=resources.binary("writeReplay",recorded,Bytes(body,body+size));
        if(!SDL_CreateDirectory((folder+"replay").c_str())) throw std::runtime_error(SDL_GetError());
        char prefix[32];
        std::snprintf(prefix,sizeof(prefix),"replay/th143_%02d.rpy",slot+1);
        auto path=folder+prefix+(recorded.empty()?"":"x");
        writeFile(path,bytes);
        if(!files[slot].empty()&&files[slot]!=path) SDL_RemovePath(files[slot].c_str());
        publish(slot,path,bytes);
        boot_replay_saved(1);
    } catch(const std::exception& e) {
        SDL_Log("TH143 replay save failed: %s",e.what());
        boot_replay_saved(0);
    }
}

void Save::flush(bool force) {
    const auto now=SDL_GetTicks();
    if(!force&&now-lastWrite<1000) return;
    if(dirty||revision!=boot_progress_revision()) {
        const auto* p=boot_progress_state();
        writeFile(folder+"scoreth143.dat",resources.binary("save",std::vector<int>(p,p+boot_progress_size())));
        revision=boot_progress_revision();
        dirty=false;
        lastWrite=now;
    }
    if(force) {
        const auto* s=boot_state();
        auto cfg=Json{{"version",1},{"music",s->bgm},{"effects",s->se}}.dump();
        writeFile(folder+"th143.cfg",Bytes(cfg.begin(),cfg.end()));
    }
}
}
