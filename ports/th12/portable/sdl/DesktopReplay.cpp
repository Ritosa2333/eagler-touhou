#include "DesktopReplay.hpp"

#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER)
#include <eagler/io/OutputPath.hpp>
#include <algorithm>
#include <charconv>
#include <memory>
#include <string_view>

namespace th12host {
bool DesktopReplay::configure(int argc,char** argv,std::string& error){
    i32 first_stage=0;
    for(int i=1;i<argc;++i){
        const std::string_view arg=argv[i];
        if(arg=="--uncapped")uncapped=true;
        else if(arg=="--replay"||arg=="--frame-times"){
            if(++i==argc||!*argv[i]){error="Missing value for "+std::string(arg);return false;}
            (arg=="--replay"?file:output)=argv[i];
        }else if(arg=="--stage"){
            if(++i==argc){error="Missing value for --stage";return false;}
            const auto value=std::string_view(argv[i]);
            const auto end=value.data()+value.size();
            const auto parsed=std::from_chars(value.data(),end,first_stage);
            if(parsed.ec!=std::errc{}||parsed.ptr!=end||first_stage<1||first_stage>7){
                error="Invalid replay stage";return false;
            }
        }else if((arg=="--data-dir"||arg=="--content"||arg=="--save-dir"||arg=="--save"||
                  arg=="--archive"||arg=="--music-dir"||arg=="--language-pack"||arg=="--touch-config"||arg=="--thprac-locale")&&i+1<argc)++i;
    }
    if(file.empty()){
        if(!uncapped&&output.empty()&&!first_stage)return true;
        error="Stage selection and frame timing require --replay";return false;
    }
    if(file.find_first_of("/\\:")!=std::string::npos||file.find("..")!=std::string::npos){
        error="Use a replay filename from the save directory's replay folder";return false;
    }
    const auto input=host::paths().save_file(("replay/"+file).c_str());
    if(eagler::io::OutputAliasesInput(std::filesystem::u8path(output),{std::filesystem::u8path(input)})){
        error="Frame-time output refers to the replay input";return false;
    }
    std::vector<u8> bytes;
    if(!host::read_file(input,bytes,64u*1024*1024)){
        error="Cannot read replay "+file;return false;
    }
    Replay replay;
    if(!parse_replay(bytes,replay,error))return false;
    recorded_score=replay.info.score_stored;
    recorded_final_stage=replay.info.final_stage;
    if(first_stage&&!replay.stage(first_stage)){error="Requested stage is absent from the replay";return false;}
    std::size_t frames=0;
    for(const auto& stage:replay.stages){
        if(first_stage&&stage.number<first_stage)continue;
        u32 inputs=0;
        for(;inputs<stage.frames;++inputs){const auto input=replay.input(stage.number,inputs);if(!input||input->end())break;}
        if(!inputs||(!route.empty()&&route.back().number>=stage.number)){
            error="Invalid recorded replay route";return false;
        }
        frames+=inputs;
        route.push_back({stage.number,inputs});
    }
    if(route.empty()){error="Replay has no recorded stages";return false;}
    if(!output.empty())samples.reserve(std::min<std::size_t>(frames+512,200000));
    return true;
}

bool DesktopReplay::tick_due(double now,bool swap_paced){
    if(uncapped){simulation_time+=FrameClock::interval;return true;}
    if(swap_paced){next=now+FrameClock::interval;return true;}
    if(now<next)return false;
    if(next<0||now-next>FrameClock::interval)next=now;
    next+=FrameClock::interval;
    return true;
}

bool DesktopReplay::advance(Game& game,const ReplayProgress& before,u64 work,u64 present,u64 began,std::string& error){
    const auto after=game.replay_progress();
    if(!output.empty()){
        const bool gameplay=after.cursor>1&&before.gameplay&&after.gameplay&&before.stage==after.stage;
        samples.push_back({after.stage,after.cursor,after.score,work,present,previous?began-previous:0,gameplay});
        previous=began;
    }
    if(!opened){
        if(std::string_view(game.phase_name())!="title")return true;
        opened=game.playback(0,file.c_str(),route.front().number);
        if(!opened){error="Cannot start replay "+file;return false;}
        started_at=began;
        return true;
    }
    if(++ticks>1000000){error="Replay exceeded the frame budget";return false;}
    if(after.stage){
        if(after.stage!=route[current].number){
            if(route[current].seen!=route[current].expected||current+1==route.size()||route[current+1].number!=after.stage){
                error="Replay changed stage before the expected input boundary";return false;
            }
            ++current;
        }
        if(after.cursor!=route[current].seen&&after.cursor!=route[current].seen+1){error="Replay skipped an input cursor";return false;}
        route[current].seen=after.cursor;
        last_score=after.score;
        if(!after.game_over)return true;
        if(current+1!=route.size()||route[current].seen!=route[current].expected||after.stage!=recorded_final_stage){
            if(!write_times()){error="Cannot write replay frame times";return false;}
            error="Replay ended after losing the last life at stage "+std::to_string(after.stage)+
                ", input "+std::to_string(after.cursor);
            return false;
        }
    }else if(std::string_view(game.phase_name())!="title")return true;
    if(current+1!=route.size()||route[current].seen!=route[current].expected){error="Replay returned early";return false;}
    for(const auto& stage:route)host::log("replay stage=%d consumed=%u expected=%u",stage.number,stage.seen,stage.expected);
    host::log("replay complete score=%lld recorded_score=%lld seconds=%.3f",
        static_cast<long long>(last_score)*10,static_cast<long long>(recorded_score)*10,double(began-started_at)/1e9);
    if(last_score!=recorded_score){
        if(!write_times()){error="Cannot write replay frame times";return false;}
        error="Playback score differs from the replay's recorded score";
        return false;
    }
    complete=true;
    return true;
}

bool DesktopReplay::write_times()const{
    if(output.empty())return true;
    const auto input=host::paths().save_file(("replay/"+file).c_str());
    if(eagler::io::OutputAliasesInput(std::filesystem::u8path(output),{std::filesystem::u8path(input)}))return false;
    std::unique_ptr<FILE,decltype(&std::fclose)> report(host::open_file(output,"wb"),std::fclose);
    if(!report)return false;
    std::fputs("tick,stage,replay_frame,work_ns,present_ns,active_gameplay,interval_ns,score_stored\n",report.get());
    for(std::size_t i=0;i<samples.size();++i){
        const auto& s=samples[i];
        std::fprintf(report.get(),"%zu,%d,%u,%llu,%llu,%d,%llu,%d\n",i+1,s.stage,s.cursor,
            static_cast<unsigned long long>(s.work),static_cast<unsigned long long>(s.present),int(s.gameplay),
            static_cast<unsigned long long>(s.interval),s.score);
    }
    const bool written=std::ferror(report.get())==0;
    const bool closed=std::fclose(report.release())==0;
    return written&&closed;
}
}
#endif
