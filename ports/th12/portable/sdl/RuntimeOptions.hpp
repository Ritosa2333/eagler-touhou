#pragma once
namespace th12host {
struct RuntimeOptions {
    bool limit_presentation=true,always_hitbox=false,thprac=true;
    int language=0;
#if defined(__ANDROID__) || defined(__EMSCRIPTEN__)
    unsigned render_scale=1;
#else
    unsigned render_scale=2;
#endif
    bool music=true;
    bool full_music=false;
};
inline RuntimeOptions runtime_options;
}
