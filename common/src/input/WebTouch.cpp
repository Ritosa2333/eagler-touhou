#include <eagler/input/NativeTouch.hpp>
#include <eagler/wasm/Export.hpp>
#include <emscripten.h>

namespace {
void Save(int music,int effects,bool fire){
    EM_ASM({ Module.onTouchPreferences?.($0,$1,!!$2); },music,effects,int(fire));
}
void Preview(int music,int effects){
    EM_ASM({ Module.onTouchPreferences?.($0,$1); },music,effects);
}
}

extern "C" EAGLER_WASM_EXPORT("eagler_touch_configure") int ConfigureWebTouch(int enabled,int held){
    using namespace eagler::touch;
    if(!enabled){Shutdown();return 1;}
    if(!Configure("/touch.json",{held?FireMode::Held:FireMode::Toggle}))return 0;
    SetCallbacks(Save,Preview,nullptr);
    return 1;
}

extern "C" EAGLER_WASM_EXPORT("eagler_touch_configured") int WebTouchConfigured(){
    return eagler::touch::Configured();
}
