#include "Content.hpp"
#include "Session.hpp"
#include <cstdio>
#include <filesystem>
#include <stdexcept>

namespace {
void Check(bool value,const char* reason) {
    if (!value) throw std::runtime_error(reason);
}
void Run(const char* source,const char* saves) {
    namespace fs=std::filesystem;
    eagler::pc98::Content content;
    const auto root=content.Open(source,"th01","");
    fs::create_directories(fs::path(saves)/"solo");
    fs::create_directories(fs::path(saves)/"coop");
    th01::Session solo(root,fs::path(saves)/"solo",false);
    auto step=[&](unsigned mask,int count) {
        for (int i=0;i<count;++i) solo.Advance(mask,0);
    };
    if (fs::exists(root/"assets/th01-opening.bin")) {
        step(0,3);
        step(4,18);
        step(0,1);
        step(4,1);
        step(0,1);
        step(4,18);
        step(0,1);
    }
    Check(solo.Game().Get(50)==1,"title menu was skipped");
    step(4,34);
    Check(solo.Game().Get(50)==0 && !solo.Paused(),"title did not start");
    Check(solo.Game().Get(0)==0,"held title press launched a ball");
    step(0,1);
    step(128,1);
    Check(solo.Paused() && solo.Game().Get(50)==3,"pause did not open");
    step(0,1);
    step(4,1);
    step(0,19);
    Check(solo.Paused(),"pause overlay left too early");
    step(0,1);
    Check(!solo.Paused(),"pause did not release");
    const auto hash=solo.Game().Checksum();
    auto* pixels=solo.Pixels();
    Check(pixels && pixels==solo.Pixels() && hash==solo.Game().Checksum(),"redraw changed the game");
    th01::Session room(root,fs::path(saves)/"coop",true);
    Check(room.Game().Get(3)==2 && room.Game().Get(50)==0,"wrong co-op mode");
    room.Advance(0,128);
    Check(room.Paused() && !solo.Paused(),"second seat pause leaked");
    room.Advance(0,4);
    Check(room.Game().Get(50)==3,"non-host accepted the menu");
    room.Advance(4,0);
    for (int i=0;i<20;++i) room.Advance(0,0);
    Check(!room.Paused() && hash==solo.Game().Checksum(),"pause release changed solo");
}
}
int main(int argc,char** argv) {
    if (argc!=3) return 2;
    wasm_rt_init();
    int result=0;
    try { Run(argv[1],argv[2]); }
    catch (const std::exception& error) { std::fprintf(stderr,"%s\n",error.what()); result=1; }
    wasm_rt_free();
    return result;
}
