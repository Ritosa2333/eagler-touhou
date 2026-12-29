#include "Disk.hpp"
#include "Machine.hpp"
#ifdef TH04_TEST_CHALLENGE
#include "ChallengeLayout.hpp"
#endif
#include <algorithm>
#include <cstdio>
#include <filesystem>
#include <stdexcept>
#include <string_view>

int main(int argc,char** argv) {
    if (argc!=5) return 2;
    try {
        namespace fs=std::filesystem;
        const bool japanese=std::string_view(argv[3])=="ja";
        const auto mode=std::string_view(argv[4]);
        const bool coop=mode=="coop" || mode=="challenge";
        const auto content=fs::absolute(argv[1]);
        const auto archive=argv[2][0]?fs::absolute(argv[2]):fs::path{};
        eagler::pc98::Content saves;
        const auto save=saves.Workspace();
        const auto before=fs::current_path();
        for (int run=0;run<(coop?2:1);++run) {
            th04::Setup settings;
            if (run==1) settings={3,2,3,1,{1,2,3}};
#ifdef TH04_TEST_CHALLENGE
            if (mode=="challenge") settings.challenge=&th04::challenge;
#endif
            th04::Disk disk(archive,content,save,japanese,coop,settings);
            const auto score=fs::file_size("game/GENSO/GENSOU.SCR");
            unsigned displays=0,pcm=0;
            bool title=false,battle=false,visible=false;
            int initial=0,moved=0,third=0,left=0;
            th04::Machine machine(coop?settings.players:1,settings.challenge);
            for (int i=0;i<1200;++i) {
                Th04Frame frame{};
                const int step=machine.Advance(!coop && i>200 && i%46<14?(i%8<4?32u:256u):0u,32u|8u,32u|4u,frame);
                if (step!=1) break;
                const std::string_view program=frame.program?frame.program:"";
                if (!(i%120)) std::printf("TH04 tick %d presents %u program %s play %u\n",i,frame.displays,frame.program?frame.program:"",frame.gameTicks);
                title|=program==(coop?"MAIN":"OP");
                if (coop && frame.gameTicks) {
                    if (!initial) initial=frame.secondX;
                    moved=std::max(moved,frame.secondX-initial);
                    if (!third) third=frame.thirdX;
                    left=std::max(left,third-frame.thirdX);
                }
                battle|=frame.gameTicks>60;
                if (frame.sampleCount>0 && frame.samples && frame.rate==44100) pcm+=frame.sampleCount;
                if (frame.displays!=displays && title) {
                    displays=frame.displays;
                    visible|=std::any_of(frame.pixels,frame.pixels+640*400,[](auto pixel){return pixel&0xffffff;});
                }
                if (battle && displays>100 && (!coop || moved>32) && (!run || left>32)) break;
            }
            if (!title || !visible || !pcm || displays<30)
                throw std::runtime_error("TH04 did not render a title with audio");
            if (coop && moved<=32) throw std::runtime_error("TH04 second seat did not move");
            if (run && left<=32) throw std::runtime_error("TH04 third seat did not move");
            if (!battle) throw std::runtime_error("TH04 did not enter the game");
            disk.Save();
            disk.Save();
            if (coop?!fs::is_empty(save):fs::file_size(save/"GENSOU.SCR")!=score)
                throw std::runtime_error("TH04 save scope mismatch");
        }
        if (fs::current_path()!=before) throw std::runtime_error("TH04 work directory leaked");
        return 0;
    } catch (const std::exception& error) {
        std::fprintf(stderr,"%s\n",error.what());
        return 1;
    }
}
