#include "SoloReplay.hpp"
#include <cstdio>
#include <exception>

int main(int argc,char** argv) {
    if (argc!=2) return 2;
    wasm_rt_init();
    int result=1;
    try {
        th01::SoloReplay playback(argv[1]);
        while (playback.Advance()) {
            if (playback.Frame()%120==0) playback.Game().Render();
        }
        std::printf("%u %08x %d %d\n",playback.Frame(),playback.Checksum(),
                    playback.Game().Get(0),playback.Game().Get(2));
        result=0;
    } catch (const std::exception& error) {
        std::fprintf(stderr,"%s\n",error.what());
    }
    wasm_rt_free();
    return result;
}
