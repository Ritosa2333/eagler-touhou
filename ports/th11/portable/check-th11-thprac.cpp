#include "thprac_th11.cpp"
#include "Archive.hpp"
#include "../web/tests/cpp/PracticeSiteChecks.hpp"
#include <fstream>
#include <iostream>
#include <cassert>
#include <functional>
#include <set>

using namespace th11;
using namespace THPrac;
using namespace THPrac::TH11;

struct PracticeBuffers {
    std::vector<std::vector<u8>> ecl;
    std::vector<u8> scene, background;
};

static u32 site_crc(const u8* data,size_t size){u32 crc=~0u;for(size_t i=0;i<size;++i){crc^=data[i];for(int bit=0;bit<8;++bit)crc=(crc>>1)^(0xedb88320u&u32(-i32(crc&1)));}return ~crc;}

static void practice_title_rows(){
    AnmManager animations;
    AnmResource title,variant,ascii;
    auto scores=std::make_unique<ScoreFile>();
    TitleMenu menu(animations,title,variant,ascii,*scores);
    AsciiText text(ascii);
    menu.screen=TitleScreen::Practice;
    menu.substate=3;
    Sdl::enabled=true;
    menu.queue_ascii(text);
    assert(text.requests.size()==6); // no GUI context yet
    g_gameGuiContext=ImGui::CreateContext();
    for(int character : {0,1}){
        menu.selection.character=character;
        menu.substate=0;
        assert(!th11_disable_bg_1(menu,104));
        assert(!th11_disable_bg_1(menu,106-character));
        assert(th11_disable_bg_1(menu,105+character)==0u);
        menu.substate=2;
        menu.timer.current=10;
        text.clear();
        Sdl::enabled=false;
        menu.queue_ascii(text);
        assert(text.requests.size()==6);
        text.clear();
        Sdl::enabled=true;
        menu.queue_ascii(text);
        assert(text.requests.empty());
    }
    menu.screen=TitleScreen::Replays;
    menu.queue_ascii(text);
    assert(text.requests.size()==25);
    Sdl::enabled=false;
    ImGui::DestroyContext(g_gameGuiContext);
    g_gameGuiContext=nullptr;
}

int main(int argc,char** argv){
    assert(argc==2);
    practice_title_rows();
    std::ifstream input(argv[1],std::ios::binary);
    std::vector<u8> bytes((std::istreambuf_iterator<char>(input)),{});
    Archive archive;assert(archive.open(bytes.data(),u32(bytes.size())));
    auto read=[&](const std::string& name){std::vector<u8> out;bool found=false;for(u32 i=0;i<archive.entries.size();++i)if(archive.entries[i].name==name){assert(archive.read(i,out));found=true;break;}assert(found);return out;};
    std::vector<PracticeBuffers> originals;
    for(int stage=1;stage<=7;++stage){
        PracticeBuffers b;std::function<void(const std::string&)> load=[&](const std::string& name){auto data=read(name);EclResource resource;assert(resource.open(data.data(),u32(data.size())));b.ecl.push_back(std::move(data));for(const auto& include:resource.includes)load(include);};
        char name[40];std::snprintf(name,sizeof(name),"stage%02d.ecl",stage);load(name);
        std::snprintf(name,sizeof(name),"stage%02d.std",stage);b.scene=read(name);
        std::snprintf(name,sizeof(name),"stage%02d.anm",stage);b.background=read(name);originals.push_back(std::move(b));
    }

    for(const auto& site:practice_site_checks){
        const auto& data=originals.at(site.stage);
        const auto& file=site.file==-1?data.scene:site.file==-2?data.background:data.ecl.at(site.file);
        assert(site.offset+site.length<=file.size());
        assert(site_crc(file.data()+site.offset,site.length)==site.crc);
    }
    unsigned passed=0;
    auto exercise=[&](int stage,int id,int phases){
        for(int phase=0;phase<phases;++phase)for(bool dialogue:{false,true}){
            thPracParam.Reset();
            thPracParam.mode=1;
            thPracParam.stage=stage;
            thPracParam.section=id;
            thPracParam.phase=phase;
            thPracParam.dlg=dialogue;
            thPracParam.score=9999999990LL;
            auto b=originals.at(stage);
            EclProgram program;
            for(auto& bytes:b.ecl){
                auto& file=program.files.emplace_back(std::make_unique<EclResource>());
                file->bytes=std::move(bytes);
            }
            if(!PatchTimeline(program)){
                std::cerr<<"Rejected section "<<id<<", phase "<<phase<<'\n';
                std::abort();
            }
            if(stage6Std)assert(THStage6STD(b.scene));
            if(stage6Anm)assert(THStage6ANM(b.background));
            if(id==TH11_ST5_MID3&&phase>=2){
                const auto& file=program.files.at(2)->bytes;
                assert(file.size()==extraScript+sizeof MBossCardECLData);
                assert(file[extraScript+16]==(phase==2?0:MBossCardECLData[16]));
            }
            std::vector<u8> replay(0x24+16);
            std::memcpy(replay.data(),"t11r",4);
            replay[4]=4;
            replay[12]=0x24;
            std::memcpy(replay.data()+0x24,"USER",4);
            replay[0x28]=16;
            std::memcpy(replay.data()+0x2c,"TOUC",4);
            assert(THSaveReplay(replay,UINT32_MAX));
            THPracParam restored{};
            auto load=[&]{return ReplayLoadParam(replay,restored,"t11r",THGuiPrac::mChapterSetup,th_sections_cba,th_sections_cbt,3);};
            assert(load()&&restored.section==id&&restored.phase==phase&&restored.score==thPracParam.score);
            replay.pop_back();
            assert(!load());
            ++passed;
        }
    };
    std::set<int> sections;
    for(size_t row=0;row<std::size(th_sections_cba);++row){
        for(const auto& group:th_sections_cba[row])for(int id:group){
            if(!id||!sections.insert(id).second)continue;
            const int phases=id==TH11_ST6_BOSS9?8:id==TH11_ST7_END_S10||id==TH11_ST5_MID3?4:
                id==TH11_ST4_RA2||id==TH11_ST4_RA_BOSS5?2:1;
            exercise(row>=7?3:int(row),id,phases);
        }
    }
    assert(sections.size()==136);
    for(int stage=0;stage<7;++stage){
        const auto& counts=THGuiPrac::mChapterSetup[stage];
        for(int chapter=1;chapter<=counts[0]+counts[1];++chapter){
            const int id=10100+stage*100+chapter;
            exercise(stage,id,id==10504?2:1);
        }
    }
    EclProgram broken;
    thPracParam.section=TH11_ST1_MID1;
    assert(!PatchTimeline(broken));
    std::vector<u8> truncated(64);
    assert(!THStage6ANM(truncated)&&!THStage6STD(truncated));
    std::cout<<"TH11 patch and replay cases passed: "<<passed<<'\n';
}
