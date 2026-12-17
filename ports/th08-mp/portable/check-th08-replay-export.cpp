#include "thprac_th08.cpp"
#include "game/ReplayExport.hpp"
#include "../../portable/input/MotionTrack.hpp"
#include <cassert>
#include <cstring>
using namespace th08;
namespace practice=THPrac::TH08;
int main(){
    for(int id=1;id<int(std::size(practice::th_sections_bgm));++id){
        practice::THPracParam p{};
        p.mode=1;p.section=id;
        int matches=0;
        for(int stage=0;stage<=9;++stage){
            p.stage=stage;
            if(!practice::matches(p))continue;
            assert(practice::runtimeStage(p)>=0&&practice::runtimeStage(p)<9);
            ++matches;
        }
        assert(matches==1);
    }
    for(int stage=0;stage<9;++stage){
        practice::THPracParam p{};
        p.stage=stage;p.mode=1;
        const auto& limits=practice::THGuiPrac::mChapterSetup[stage];
        p.section=10000+100*(stage+1)+limits[0]+limits[1];
        assert(practice::matches(p));
        ++p.section;
        assert(!practice::matches(p));
    }
    GameplaySession session{};session.display_config.lives=2;session.display_config.bombs=1;
    EclGlobals game{};game.shot=0;game.difficulty=1;game.stage=4;game.game_flags=1;game.current_spell=-1;
    ReplayRecording recording;
    assert(recording.begin(4,session,game,0));
    for(i32 f=0;f<120;f++){recording.input.flags=4;recording.input.physical=u16(f&3);recording.input.timing_level=60;recording.update();}
    recording.stop();
    ReplayExportContext context;std::memcpy(context.player_name,"NO N",4);std::memcpy(context.date,"09/19",5);
    std::memcpy(context.timestamp,"26/09/19 12:00:00",18);
    context.rendered_frames=120;context.total_frames=120;context.human_frames=120;context.active_frames=120;
    auto bytes=export_replay(recording,session,game,context);
    assert(!bytes.empty());

    auto& config=practice::thPracParam;config.Reset();config.mode=1;config.stage=4;config.section=practice::TH08_ST4B_BOSS1;config.life=4;config.bomb=2;config.power=112;
    config.gauge=3000;config.score=123456780;config.graze=123;config.point_total=45;config.point_stage=6;
    config.time=700;config.value=765430;config.night=3;config.familiar=12;config.rank=14;config.rankLock=0;
    assert(practice::matches(config));
    const auto vanilla=bytes;
    practice::active=false;
    practice::save(bytes);
    assert(bytes==vanilla);
    practice::active=true;
    assert(!practice::THSaveReplay(bytes,bytes.size()));
    assert(bytes==vanilla);
    practice::save(bytes);
    assert(bytes.size()>vanilla.size());

    touhou::input::MotionTrack motion;motion.begin(4,true,false,true);motion.record(4,true,-1.f,2.f);
    const auto tail=motion.trailer(8);assert(!tail.empty());
    bytes.insert(bytes.end(),tail.begin(),tail.end());

    // The saved file must still decode as a replay, reveal its PRAC parameters
    // and keep the touch movement readable, all from the same bytes.
    ReplayFile file;assert(file.decode(bytes.data(),u32(bytes.size())));
    practice::THPracParam found{};
    auto load=[&](const auto& file){
        return THPrac::ReplayLoadParam(file,found,"T8RP",practice::THGuiPrac::mChapterSetup,
            practice::th_sections_cba,practice::th_sections_cbt);
    };
    assert(!load(vanilla));
    assert(load(bytes));
    assert(found.mode==1&&found.stage==4&&found.section==config.section&&found.life==4&&found.power==112);
    assert(found.gauge==3000&&found.score==123456780&&found.point_total==45&&found.point_stage==6);
    assert(found.time==700&&found.value==765430&&found.night==3&&found.familiar==12&&found.rank==14&&!found.rankLock);
    touhou::input::MotionTrack playback;assert(playback.load(bytes.data(),bytes.size(),8));
    float x=0,y=0;playback.playing=true;assert(playback.playback(4,x,y)&&x==-1.f&&y==2.f);

    bytes.resize(vanilla.size()+8);
    assert(!load(bytes));
}
