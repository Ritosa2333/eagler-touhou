#include "Output.hpp"
#include "Portable.hpp"

#include <array>
#include <cstdio>
#include <stdexcept>

namespace {
void Check(bool condition) {
    if (!condition) throw std::runtime_error("TH02 confirmed state mismatch");
}

void Run(char** args) {
    using namespace soew::portable;
    eagler::pc98::Content data;
    content = data.Open(args[1], "th02", "native/content/");
    save = args[2];
    std::filesystem::create_directories(save);
    Output output(args[3]);
    Check(!soew_full_start(1,0,0,0,1,1));
    Check(soew_full_start_confirmed_coop(2,0,1,2,3,0,1,2,739,3,0,0,0,0));
    unsigned frame = 0;
    for (; soew_full_input_scene(-1,-1)!=1 && frame<1000; ++frame)
        Check(soew_full_confirmed_step(frame,frame%2 ? 16 : 0,0,0));
    Check(frame < 1000);
    for (int i=0; i<4; ++i) Check(soew_full_confirmed_step(frame++,0,0,0));
    const auto initial = soew_full_confirmed_hash();
    const auto effects = soew_full_coop_effects();
    constexpr unsigned rows[][2] = {{32,16},{0,4},{64,0},{0,0},{0,16},{0,8}};
    for (unsigned i=0; i<6; ++i) {
        Check(soew_full_coop_save(frame+i));
        Check(soew_full_confirmed_step(frame+i,rows[i][0]^64,0,0));
    }
    Check(!soew_full_coop_save(frame+6));
    Check(soew_full_coop_restore(frame) && soew_full_confirmed_hash()==initial);
    Check(!soew_full_coop_confirm(frame));
    for (unsigned i=0; i<6; ++i) {
        Check(soew_full_coop_save(frame+i));
        Check(soew_full_confirmed_step(frame+i,rows[i][0],rows[i][1],0));
    }
    Check(!soew_full_coop_confirm(frame+1));
    Check(soew_full_coop_effects()==effects && !soew_full_coop_paused());
    const auto final = soew_full_confirmed_hash();
    for (unsigned i=0; i<6; ++i) {
        Check(soew_full_coop_confirm(frame+i)==2);
        Check(bool(soew_full_coop_paused())==(i==2 || i==3));
        const auto calls = soew_full_coop_effects();
        Check(soew_full_coop_confirm(frame+i)==1 && soew_full_coop_effects()==calls);
    }
    Check(soew_full_coop_effects()>effects);
    Check(!soew_full_coop_restore(frame));
    soew_host_frame();
    Check(soew_full_coop_frame()==frame+6 && soew_full_confirmed_hash()==final);
    std::printf("frame=%u hash=%u effects=%u\n",frame+6,final,soew_full_coop_effects()-effects);
}
}

int main(int argc, char** argv) {
    if (argc!=4 || !SDL_Init(SDL_INIT_VIDEO)) return 1;
    int result=0;
    try { Run(argv); }
    catch (const std::exception& error) { SDL_Log("%s",error.what()); result=1; }
    SDL_Quit();
    return result;
}
