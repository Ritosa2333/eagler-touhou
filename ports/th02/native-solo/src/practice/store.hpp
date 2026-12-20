#pragma once
#include "contract.hpp"
#include "../contract/settings_json.hpp"
#include <atomic>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <system_error>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif

namespace soew {
struct PracticeStore {
    std::filesystem::path path;
    PracticeSpec saved;
    bool writable=true;
    bool removed_section=false;
    bool has_saved_target()const{return exists&&writable;}
    std::string warning;
    explicit PracticeStore(std::filesystem::path root):path(std::move(root)/"user"/"soew-practice.json"){}
    PracticeSpec load(int defaultRespawn=3){
        warning.clear();writable=true;loaded=true;exists=false;migrate=false;removed_section=false;PracticeSpec out;
        out.respawn_bombs=std::clamp(defaultRespawn,0,3);const auto defaults=out;
        try{
            exists=std::filesystem::exists(path);
            if(!exists){saved=out;return out;}
            std::ifstream file(path,std::ios::binary|std::ios::ate);
            if(!file)throw std::runtime_error("Cannot read practice config; file protected");
            const auto size=file.tellg();if(size<2||size>16384)throw std::runtime_error("Invalid practice config size; file protected");
            std::string data(static_cast<std::size_t>(size),' ');file.seekg(0);
            if(!file.read(data.data(),static_cast<std::streamsize>(size)))throw std::runtime_error("Cannot read practice config; file protected");
            const auto fields=SettingsJson::parse(data);
            const auto version=fields.find("version");
            if(version==fields.end()||!version->second.integer||(version->second.text!="1"&&version->second.text!="2"&&version->second.text!="3"&&version->second.text!="4"&&version->second.text!="5"))throw std::runtime_error("Unsupported practice config version; file protected");
            const bool has_seed_mode=version->second.text=="5";
            const bool expanded=has_seed_mode||version->second.text=="4";
            const bool has_phase=expanded||version->second.text=="3";
            migrate=!has_seed_mode||fields.find("respawn_bombs")==fields.end()||fields.find("seed_mode")==fields.end();
            constexpr std::array<std::string_view,14> keys={"version","stage","section","chapter_id","boss_phase","shot","rank","dynamic_rank","power","lives","bombs","respawn_bombs","dialogue","seed"};
            for(const auto &[key,value]:fields){
                (void)value;
                if(std::find(keys.begin(),keys.end(),key)==keys.end()&&!(has_seed_mode&&key=="seed_mode"))invalid();
            }
            auto integer=[&](const char *key,int &target,int min,int max){
                const auto it=fields.find(key);if(it==fields.end())return;
                int value=0;const auto &x=it->second;const auto parsed=std::from_chars(x.text.data(),x.text.data()+x.text.size(),value);
                if(!x.integer||parsed.ec!=std::errc{}||parsed.ptr!=x.text.data()+x.text.size()||value<min||value>max){invalid();return;}target=value;
            };
            integer("stage",out.stage,0,expanded?practice_extra_stage:2);
            int section=static_cast<int>(out.section);integer("section",section,0,expanded?static_cast<int>(PracticeSection::Midboss2):3);
            if(section==4){out.section=PracticeSection::StageStart;migrate=true;removed_section=true;}
            else out.section=static_cast<PracticeSection>(section);
            const bool extra=out.stage==practice_extra_stage;
            if(extra)out.rank=4;
            integer("chapter_id",out.chapter_id,-1,std::numeric_limits<int>::max());integer("shot",out.shot,0,2);integer("rank",out.rank,extra?4:0,extra?4:3);integer("power",out.power,1,80);integer("lives",out.lives,0,5);integer("bombs",out.bombs,0,5);
            if(version->second.text!="1")integer("dynamic_rank",out.dynamic_rank,-6,out.rank==0?4:16);
            if(has_phase){integer("respawn_bombs",out.respawn_bombs,0,3);integer("boss_phase",out.boss_phase,0,expanded?practice_max_boss_phase:3);}
            int dialogue=static_cast<int>(out.dialogue);integer("dialogue",dialogue,0,1);out.dialogue=static_cast<PracticeDialogue>(dialogue);
            if(has_seed_mode){
                int seed_mode=0;integer("seed_mode",seed_mode,0,1);out.seed_mode=static_cast<PracticeSeedMode>(seed_mode);
            }
            if(const auto it=fields.find("seed");it!=fields.end()){
                const auto &x=it->second;const auto &text=x.text;std::uint32_t seed=0;
                const auto result=std::from_chars(text.data(),text.data()+text.size(),seed);
                if(x.string||text.empty()||text.front()=='-'||result.ec!=std::errc{}||result.ptr!=text.data()+text.size())invalid();else out.seed=seed;
            }
            if(out.section==PracticeSection::Chapter&&out.chapter_id<0){invalid();out.section=PracticeSpec{}.section;out.chapter_id=-1;}
            if(out.section!=PracticeSection::Chapter&&out.chapter_id!=-1){invalid();out.chapter_id=-1;}
            if(out.section!=PracticeSection::Boss&&out.boss_phase!=0){invalid();out.boss_phase=0;}
            if(out.boss_phase>0&&out.dialogue!=PracticeDialogue::Skip){invalid();out.dialogue=PracticeDialogue::Skip;}
        }catch(const std::exception &e){warning=e.what();writable=false;out=defaults;}
        saved=out;return out;
    }
    bool save(const PracticeSpec &value){
        if(!loaded)load();
        if(!writable)return false;
        if(const auto error=validate_practice(value);!error.empty()){warning=error;return false;}
        if(exists&&value==saved&&!migrate)return true;
        std::filesystem::path temp;
        try{
            std::filesystem::create_directories(path.parent_path());
            static std::atomic<unsigned long long> sequence{0};temp=path;
            temp+=".tmp-"+std::to_string(std::chrono::steady_clock::now().time_since_epoch().count())+"-"+std::to_string(sequence++);
            const auto data=std::string("{\n  \"version\": 5,\n  \"stage\": ")+std::to_string(value.stage)+",\n  \"section\": "+std::to_string(static_cast<int>(value.section))+",\n  \"chapter_id\": "+std::to_string(value.chapter_id)+",\n  \"boss_phase\": "+std::to_string(value.boss_phase)+",\n  \"shot\": "+std::to_string(value.shot)+",\n  \"rank\": "+std::to_string(value.rank)+",\n  \"dynamic_rank\": "+std::to_string(value.dynamic_rank)+",\n  \"power\": "+std::to_string(value.power)+",\n  \"lives\": "+std::to_string(value.lives)+",\n  \"bombs\": "+std::to_string(value.bombs)+",\n  \"respawn_bombs\": "+std::to_string(value.respawn_bombs)+",\n  \"dialogue\": "+std::to_string(static_cast<int>(value.dialogue))+",\n  \"seed_mode\": "+std::to_string(static_cast<int>(value.seed_mode))+",\n  \"seed\": "+std::to_string(value.seed)+"\n}\n";
#ifdef _WIN32
            const auto file=CreateFileW(temp.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
            if(file==INVALID_HANDLE_VALUE)throw std::runtime_error("Cannot create temporary practice config");
            DWORD written=0;
            const bool flushed=WriteFile(file,data.data(),static_cast<DWORD>(data.size()),&written,nullptr)&&written==data.size()&&FlushFileBuffers(file);
            const bool closed=CloseHandle(file)!=0;
            if(!flushed||!closed)throw std::runtime_error("Cannot flush practice config");
            if(!MoveFileExW(temp.c_str(),path.c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH))throw std::runtime_error("Atomic practice config replace failed");
#else
            {std::ofstream file(temp,std::ios::binary|std::ios::trunc);if(!file)throw std::runtime_error("Cannot create temporary practice config");file<<data;file.flush();if(!file)throw std::runtime_error("Cannot flush practice config");file.close();if(!file)throw std::runtime_error("Cannot close practice config");}
            std::filesystem::rename(temp,path);
#endif
            saved=value;exists=true;migrate=false;removed_section=false;warning.clear();return true;
        }catch(const std::exception &e){if(!temp.empty()){std::error_code ignored;std::filesystem::remove(temp,ignored);}warning=e.what();return false;}
    }
private:
    bool loaded=false,exists=false,migrate=false;
    void invalid(){writable=false;warning="Invalid or unknown practice config fields; defaults used; file protected";}
};
}
