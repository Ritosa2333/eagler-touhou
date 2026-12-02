#include "platform/MenuData.hpp"
#include <algorithm>
#include <cassert>
#include <cstdio>
#include <fstream>
#include <iomanip>
#include <sstream>
#include <string>

using namespace th10;
namespace {
u32 identifier(const StageConfiguration& stage){
#ifdef MENU_BASELINE32
    return stage.resources[0];
#else
    return stage.resources.identifier;
#endif
}
const char* resource(const StageConfiguration& stage,u32 index){
#ifdef MENU_BASELINE32
    return reinterpret_cast<const char*>(std::uintptr_t(stage.resources[index+1]));
#else
    const char* paths[]={stage.resources.background,stage.resources.enemy_animations,
        stage.resources.enemy_script,stage.resources.stage_music,stage.resources.boss_music};
    return paths[index];
#endif
}
i32 track(const StageConfiguration& stage,bool boss){
#ifdef MENU_BASELINE32
    return boss?i32(reinterpret_cast<std::uintptr_t>(stage.music)):i32(stage.reserved_024);
#else
    return boss?stage.boss_track:stage.stage_track;
#endif
}
std::string hex(const char* text){
    assert(text);
    if(sizeof(void*)>4)assert(reinterpret_cast<std::uintptr_t>(text)>UINT32_MAX);
    std::ostringstream result;result<<std::hex<<std::setfill('0');u32 count=0;
    for(auto* p=reinterpret_cast<const u8*>(text);*p;++p){assert(++count<16384);result<<std::setw(2)<<unsigned(*p);}
    return result.str();
}
void dump(std::ostream& out){
    out<<"language,table,index,field,value\n";
    for(u32 language=0;language<2;++language){
        const auto& menu=browser::menu_data(language!=0);
        const auto write=[&](const char* table,u32 index,const char* field,const auto& value){out<<language<<','<<table<<','<<index<<','<<field<<','<<value<<'\n';};
        write("meta",0,"alphabet",hex(menu.alphabet));write("meta",0,"locked_title",hex(menu.locked_title));write("meta",0,"unknown_spell",hex(menu.unknown_spell));
        const auto texts=[&](const char* name,browser::MenuData::TextTable table,u32 count){for(u32 i=0;i<count;++i)write(name,i,"text",hex(table[i]));};
        texts("locked_comments",menu.locked_comments,8);texts("demo_files",menu.demo_files,4);
        texts("characters",menu.characters,6);texts("difficulties",menu.difficulties,5);texts("long_difficulties",menu.long_difficulties,5);
        texts("stage_names",menu.stage_names,10);texts("replay_stage_names",menu.replay_stage_names,10);
        for(u32 i=0;i<22;++i)write("unlock",i,"code",menu.unlock_sequence[i]);
        const char* names[]={"background","enemy_animations","enemy_script","stage_music","boss_music"};
        if(sizeof(void*)>4)assert(reinterpret_cast<std::uintptr_t>(menu.stages)>UINT32_MAX);
        for(u32 i=0;i<8;++i){
            const auto& stage=menu.stages[i];assert(identifier(stage)==i);
            assert(track(stage,false)==(i?i32(i*2-1):0)&&track(stage,true)==(i?i32(i*2):0));
            write("stage",i,"identifier",identifier(stage));
            for(u32 n=0;n<5;++n)write("stage",i,names[n],hex(resource(stage,n)));
            write("stage",i,"message0",hex(stage.messages[0]));write("stage",i,"message1",hex(stage.messages[1]));
            write("stage",i,"interface_animations",hex(stage.interface_animations));
            write("stage",i,"stage_track",track(stage,false));write("stage",i,"boss_track",track(stage,true));
            write("stage",i,"reserved",stage.reserved_02c);
        }
    }
}
}
int main(int argc,char** argv){
    std::ostringstream normalized;dump(normalized);const auto text=normalized.str();
    assert(std::count(text.begin(),text.end(),'\n')==339);
    if(argc>1){std::ofstream file(argv[1],std::ios::binary);assert(file);file<<text;file.close();assert(file);}
    std::printf("pointer_width=%u languages=2 stage_configurations=16 normalized_rows=338 high_addresses=%u\n",unsigned(sizeof(void*)),unsigned(sizeof(void*)>4));
}
