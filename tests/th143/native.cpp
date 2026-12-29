// Drive the actual core's shutter and draw queue, without retail data.
// Including the TU keeps this fixture's state setup out of the shipped host.
#include "../../ports/th143/cpp/core/BootRuntime.cpp"
#include "../../ports/th143/cpp/native/Renderer.hpp"
#include "../../ports/th143/cpp/native/Resources.hpp"
#include <SDL3/SDL.h>
#include <GLES3/gl3.h>
#include <stdexcept>

static void check(bool passed,const char* message) {
    if(!passed) throw std::runtime_error(message);
}

static void decoders(const char* codepages,const char* output) {
    using namespace th143;
    Resources resources(readFile(codepages));
    bool rejected=false;
    try { resources.metadata("open",nullptr,Bytes(32,0)); }
    catch(const std::runtime_error& e) { rejected=std::string(e.what()).find("THA1")!=std::string::npos; }
    check(rejected,"invalid archive must be rejected by the Web decoder");
    Bytes bank(84);
    bank[0]=8; bank[28]=64;
    std::memcpy(bank.data()+64,"THTX",4);
    bank[70]=bank[72]=bank[74]=1; bank[76]=4;
    bank[80]=10; bank[81]=20; bank[82]=30; bank[83]=255;
    auto entries=resources.metadata("bank",nullptr,bank);
    check(entries.size()==1&&resources.binary("pixels",0)==Bytes{30,20,10,255},"ANM RGBA decode");
    auto fresh=resources.metadata("restore");
    resources.metadata("record",{{"day",0},{"scene",0},{"record",{1,0,123,0}},{"primary",1},{"earned",0}});
    auto packed=resources.binary("save",fresh.at("progress"));
    auto restored=resources.metadata("restore",nullptr,packed);
    check(restored.at("records").at("01-01")==Json::array({1,0,123,0}),"native score round trip");
    if(output) writeFile(output,packed);

    // A two-record stream consists of one input, a terminator and one FPS
    // byte. The optional motion extension uses the same USER block as Web.
    constexpr int meta=0xa8, prefix=meta+0x10c;
    Bytes body(prefix+13);
    body[meta+4]=2; body[meta+8]=13;
    std::fill_n(body.begin()+prefix+6,6,255);
    body.back()=60;
    const Json motion=Json::array({Json::array({0,Json::array({42,120})})});
    auto encoded=resources.binary("writeReplay",motion,body);
    auto replay=resources.metadata("replay",0,encoded);
    check(replay.at("metadata").size()==meta&&resources.binary("body")==body,"replay body round trip");
    check(resources.metadata("motion")==motion,"replay gesture round trip");
    if(output) writeFile(std::string(output)+".rpyx",encoded);
    auto text=resources.metadata("stamps",{{"text","ABC"},{"spell",true},{"width",256},{"byteLength",3}});
    check(text.size()==9&&text.at(8).at("x")==209,"Web right-aligned text stamps");
}

static bool pixel(int x,int y,int channel) {
    unsigned char rgba[4]{};
    glReadPixels(x,479-y,1,1,GL_RGBA,GL_UNSIGNED_BYTE,rgba);
    return rgba[channel]>240&&rgba[(channel+1)%3]<15&&rgba[(channel+2)%3]<15;
}

static void camera(const char* codepages,const char* output) {
    th143::Renderer renderer;
    state.primaryId=1;
    stage::bossSlots[0]=-1;
    stage::skillX=0; stage::skillY=224;
    stage::ui.uses=2;
    stage_camera_ready(1);
    stage::skillMode=1;
    stage::skillCameraTick(false,false);
    check(stage::skillMode==2&&!stage_camera_state()[4],"shutter entry");
    stage::skillCameraTick(false,false);
    check(stage_camera_state()[4]==1&&stage::ui.uses==1,"single exposure on first raw tick");
    commands.clear();
    stage::skillCameraOverlay();
    check(commands.size()==1&&commands[0].texture==-426,"core camera callback");
    const Command capture=commands[0];
    // Unrelated geometric colors. The green overlay must be excluded from
    // the capture; the core's -pi/2 rotation makes red appear above blue.
    const Command red{-606,5,1,0,0,0,0,320,480,0,1,1,0,0,1,1};
    const Command blue{-606,5,0,0,1,320,0,320,480,0,1,0,0,1,1,1};
    const Command ui{-606,5,0,1,0,0,0,640,480,0,1,0,1,0,1,24};
    const Command sample{16000,320,0,120,160,30,20,120,160,0,1,1,1,1,0,29};
    Command frame[]{red,blue,ui,capture};
    const stage_data::EclIns bestShot{0,0,1004};
    stage_data::subs={{&bestShot,1}};
    stage::Thread script;
    script.alive=true;
    stage::run(script);
    stage_data::subs.clear();
    check(stage_preview_state()[3]==1&&stage_preview_state()[0]==0,"ECL 1004 requests capture before clear");
    renderer.requestPreview();
    renderer.draw(frame,4,640,480,true);
    const auto preview=renderer.previewPixels();
    check(preview.size()==288*336*4&&preview[4*32]==255&&preview[4*255+2]==255,
          "world preview before overlay");
    replay::mode=replay::Mode::Playback;
    stage::recordClear();
    check(stage_preview_state()[0]==0,"playback cannot replace a saved clear");
    replay::mode=replay::Mode::Record;
    state.page=state.scene=0;stage::attempts=1;
    stage::recordClear();
    stage::recordClear();
    const auto* clear=stage_preview_state();
    check(clear[0]==1&&clear[1]==0&&clear[2]==0,"only one clear per attempt");
    if(output) {
        const auto folder=std::string(output)+".previews/";
        check(SDL_CreateDirectory(folder.c_str()),"create preview directory");
        {
            th143::Resources first(th143::readFile(codepages));
            first.savePreview(folder,clear[1],clear[2],preview);
            bool rejected=false;
            try { first.savePreview(folder,0,0,th143::Bytes(8)); }
            catch(const std::exception&) { rejected=true; }
            check(rejected,"incomplete capture must not overwrite the last clear");
        }
        th143::Resources reopened(th143::readFile(codepages));
        check(reopened.loadPreview(folder,0,0)==preview,"reopen clear preview from disk");
        check(reopened.loadPreview(folder,0,1).empty(),"missing preview belongs to no other scene");
    }
    check(pixel(30,40,1),"foreground layer");
    renderer.draw(&sample,1,640,480,false);
    check(pixel(80,45,0)&&pixel(80,150,2),"photo orientation, crop and layer ordering");
    Command duplicate[]{ui,capture};
    renderer.draw(duplicate,2,640,480,true);
    renderer.draw(&sample,1,640,480,false);
    check(pixel(80,45,0),"repainting a serial must not recapture");
    // Cross the left edge. The left half wraps to the blue right edge.
    frame[0].layer=frame[1].layer=20; // Draw after the clipped 384x448 world copy.
    frame[3].x0=2; frame[3].x=0; frame[3].rotation=0;
    renderer.draw(frame,4,640,480,true);
    renderer.draw(&sample,1,640,480,false);
    check(pixel(50,90,2)&&pixel(130,90,0),"screen edge wrapping");
    renderer.resetScene();
    renderer.draw(&sample,1,640,480,false);
    check(renderer.previewPixels().empty()&&!pixel(50,90,2)&&glGetError()==GL_NO_ERROR,"retry must clear photo atlas");
}

int main(int argc,char** argv) {
    try {
        check(argc==2||argc==3,"usage: th143-native-test codepages.bin [scratch-score.dat]");
        decoders(argv[1],argv[2]);
        check(SDL_Init(SDL_INIT_VIDEO),SDL_GetError());
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK,SDL_GL_CONTEXT_PROFILE_ES);
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION,3);
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION,0);
        auto* w=SDL_CreateWindow("TH143 fixture",640,480,SDL_WINDOW_OPENGL|SDL_WINDOW_HIDDEN);
        if(!w) throw std::runtime_error(SDL_GetError());
        auto context=SDL_GL_CreateContext(w);
        if(!context) throw std::runtime_error(SDL_GetError());
        camera(argv[1],argv[2]);
        SDL_GL_DestroyContext(context);
        SDL_DestroyWindow(w);
        SDL_Quit();
        std::puts("TH143 Web decoders, core camera and GLES pixels passed");
    } catch(const std::exception& error) {
        std::fprintf(stderr,"TH143 test failed: %s\n",error.what());
        return 1;
    }
}
