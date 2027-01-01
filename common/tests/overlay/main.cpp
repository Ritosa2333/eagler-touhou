// Isolated submission timing with a sentinel context and GL window recreation.
#include "Scenario.hpp"
#ifndef PROBE_BASELINE
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/SdlCallbackRoomInput.hpp>
#include <eagler/overlay/RoomChat.hpp>
#include <eagler/overlay/RoomRestartVote.hpp>
#include <eagler/overlay/RoomChatTransport.hpp>
#endif
#include <GLES3/gl3.h>
#include <GLES2/gl2ext.h>
#include <imgui.h>
#include <array>
#include <iostream>
#include <utility>
#include <vector>

using namespace overlay_probe;
using Json = nlohmann::json;
namespace {
SDL_Window* window;
SDL_GLContext gl;

void createWindow() {
    window = SDL_CreateWindow("Overlay probe", 960, 540, SDL_WINDOW_OPENGL | SDL_WINDOW_HIDDEN);
    check(window != nullptr, "window");
    gl = SDL_GL_CreateContext(window);
    check(gl != nullptr, "GLES context");
    SDL_GL_SetSwapInterval(0);
}

void destroyWindow() {
    SDL_GL_DestroyContext(gl);
    SDL_DestroyWindow(window);
}

#ifndef PROBE_BASELINE
void matchSamples() {
    using namespace eagler::overlay;
    MatchStatsBuffer stats;
    stats.Update(MatchStats{2,8,0,1});
    stats.Update(MatchStats{5,8,0,2});
    stats.Update(MatchStats{0,8,1,{}});
    const auto first = stats.Take();
    check(first && first->rollbackDepth==5 && first->inputDelay==1 && !first->lossPermille,"pending rollback peak");
    const auto repeated = stats.Take();
    check(repeated && repeated->rollbackDepth==0 && repeated->rollbackLimit==8,"repeated presentation");
    stats.Update(MatchStats{3,8,1,{}});
    stats.Update({});
    check(!stats.Take(),"end of match");
}

// Like Android's shared HUD, this probe does not link a touch profile into RoomChat.cpp.
void replayWarnings(const char* font) {
    using namespace eagler::overlay;
    auto draw=[](bool show=true) {
        glViewport(0,0,960,540);
        glClearColor(0,0,0,1);
        glClear(GL_COLOR_BUFFER_BIT);
        if (show) DrawRoomHud(window,160,30,640,480);
        else DrawRoomHud(window,160,30,640,480,false);
        std::vector<unsigned char> pixels(640*64*4);
        glReadPixels(160,540-30-64,640,64,GL_RGBA,GL_UNSIGNED_BYTE,pixels.data());
        return pixels;
    };
    auto capture=[&](int locale) {
        if (locale<0) PreviewFullReplaySlots(font);
        else PreviewFullReplaySlots(font,locale);
        const auto preview=draw();
        SetRoomMatchStats(MatchStats{});
        if (locale<0) SetRoomReplaySlotsFull(true,font,true);
        else SetRoomReplaySlotsFull(true,font,true,locale);
        const auto result=draw();
        const auto settings=draw(false);
        check(result!=settings && draw()==result,"replay notice did not yield to settings");
        SetRoomReplaySlotsBusy(font,true,locale);
        const auto busy=draw();
        check(busy!=result && busy!=settings && draw(false)==settings && draw()==busy,"reserved replay slot reported as full or hidden");
        SetRoomReplaySlotsFull(true,font,true,locale);
        check(draw()==result,"stale reservation warning after catalog filled");
        SetRoomReplaySlotsBusy(font,true,locale);
        SetRoomReplaySlotsFull(false);
        check(preview!=result && settings==draw(),"replay notices did not clear after saving");
        SetRoomMatchStats({});
        check(settings!=draw(),"settings hid the entire room HUD");
        return std::array{preview,result,busy};
    };
    auto language=[](const char* name) {
        check(SDL_SetHintWithPriority(SDL_HINT_PREFERRED_LOCALES,name,SDL_HINT_OVERRIDE),"system locale");
    };
    language("en_US");
    const auto english=capture(-1);
    for (const auto locale : {0,2}) {
        const auto configured=capture(locale);
        for (unsigned i=0;i<english.size();++i) check(english[i]!=configured[i],"ignored replay locale");
        check(capture(-1)==english,"replay locale persisted");
        language(locale==0?"zh_CN":"ja_JP");
        check(capture(-1)==configured && capture(1)==english,"wrong replay language");
        language("en_US");
    }
    DetachRoomChat();
    const auto blank=draw();
    // A player taking over a finished game can reach manual selection
    // without an earlier auto-save, room chat, or full-slot warning.
    auto notices=[&](int locale) {
        SetReplayOverwrite(0,font,locale);
        const auto question=draw();
        check(question!=blank && draw(false)==blank && draw()==question,"overwrite prompt under settings");
        ShowReplaySaveError(0,true,font,locale);
        const auto changed=draw();
        ShowReplaySaveError(0,false,font,locale);
        const auto failed=draw();
        check(changed!=blank && failed!=blank && changed!=failed && question!=changed && question!=failed,
              "manual replay notices indistinguishable");
        SetReplayOverwrite(-1);
        check(draw()==blank,"error survived cancellation");
        return std::array{question,changed,failed};
    };
    const auto defaults=notices(-1);
    check(notices(1)==defaults,"manual replay system language");
    for (const int locale : {0,2}) {
        const auto configured=notices(locale);
        for (unsigned i=0;i<defaults.size();++i)
            check(configured[i]!=defaults[i],"manual replay locale ignored");
        language(locale==0?"zh_CN":"ja_JP");
        check(notices(-1)==configured && notices(1)==defaults,"manual replay locale persisted");
    }
    SetRoomReplaySlotsFull(true,font,true,1);
    const auto full=draw();
    SetReplayOverwrite(0,font,1);
    check(draw()==defaults[0],"full warning covered overwrite prompt");
    SetReplayOverwrite(24,font,1);
    const auto last=draw();
    check(last!=defaults[0] && last!=full && last!=blank,"manual slot number missing");
    SetReplayOverwrite(25,font,1);
    check(draw()==full,"invalid manual slot did not release full warning");
    ShowReplaySaveError(0,true,font,1);
    check(draw()==defaults[1],"full warning covered changed slot");
    SetReplayOverwrite(-1);
    check(draw()==full,"cancellation lost full warning");
    SetReplayOverwrite(24,font,1);
    SetRoomReplaySlotsFull(false);
    check(draw()==last,"auto-save dismissed a manual confirmation");
    DetachRoomChat();
    SetRoomMatchStats(MatchStats{});
    SetRoomReplaySlotsFull(true,font,true,1);
    const auto next=draw();
    SetReplayOverwrite(-1);
    check(next==draw(),"overwrite prompt survived leaving the room");
    DetachRoomChat();
    SDL_ResetHint(SDL_HINT_PREFERRED_LOCALES);
}

void restartVote(const char* font) {
    using namespace eagler::overlay;
    bool connected=false;
    AttachRoomChat({[&](RoomChatView& view) {view.round=7;return connected;},{}},
        font,RoomChatLayout::Cooperative);
    const auto id=SDL_GetWindowID(window);
    constexpr RoomMenuBindings keys{0x10,0x20,0x40,0x80,0x1001,0xa};
    auto step=[&](std::uint16_t held) {return FilterRoomMenuInput(held,keys);};
    auto draw=[] {
        glViewport(0,0,960,540);
        glClearColor(0,0,0,1);
        glClear(GL_COLOR_BUFFER_BIT);
        DrawRoomHud(window,160,30,640,480);
    };
    auto pixels=[&] {
        draw();
        std::vector<unsigned char> area(336*110*4);
        glReadPixels(312,540-30-132,336,110,GL_RGBA,GL_UNSIGNED_BYTE,area.data());
        return area;
    };
    auto start=[](const char* key,bool canVote=true,int locale=1) {
        SetRoomRestartVote({key,"voting",0,2,SDL_GetTicks()+20000,canVote,locale});
    };
    auto event=[&](SDL_EventType type) {
        SDL_Event e{};
        e.type=type;
        e.window.windowID=id;
        return HandleRoomChatEvent(e);
    };
    auto alt=[&] {
        SDL_Event e{};
        e.type=SDL_EVENT_KEY_UP;
        e.key.windowID=id;
        e.key.scancode=SDL_SCANCODE_LALT;
        check(HandleRoomChatEvent(e),"vote blocked chat");
    };
    auto touch=[&](SDL_EventType type, float x, float y=130) {
        SDL_Event e{};
        e.type=type;
        e.tfinger.windowID=id;
        e.tfinger.touchID=2;
        e.tfinger.fingerID=5;
        e.tfinger.x=x/960;
        e.tfinger.y=y/540;
        return HandleRoomChatEvent(e);
    };
    auto submitted=[](const char* name,bool accept) {
        auto result=TakeRoomRestartBallot();
        check(result && result->id==name && result->accept==accept &&
              !TakeRoomRestartBallot(),"missing or repeated restart choice");
    };
    // No chat/peer sample, and a vote arrives during a held game action.
    check(step(1)==1,"vote capture before request");
    start("first");
    check(step(1)==0 && !TakeRoomRestartBallot(),"input leaked before first draw");
    draw();
    check(RoomMenuOpen() && step(1)==0 && !TakeRoomRestartBallot(),"held restart auto-accepted");
    step(0);
    check(step(1)==0,"mapped confirm leaked");
    submitted("first",true);
    start("first");
    check(!RoomMenuOpen() && step(1)==0 && step(0)==0 && step(1)==1 &&
          !TakeRoomRestartBallot(),"same vote rearmed or leaked held game input");
    start("second");
    draw();
    check(step(1)==0 && !TakeRoomRestartBallot(),"held confirm crossed vote id");
    step(0);
    check(!step(keys.right) && !step(0) && !step(0x1000),"direction leaked");
    submitted("second",false);
    start("third");
    draw();
    step(0);
    check(!step(0x8),"mapped cancel leaked");
    submitted("third",false);
    start("focus");
    draw();
    step(0);
    event(SDL_EVENT_WINDOW_FOCUS_LOST);
    step(0);
    check(!step(1) && !TakeRoomRestartBallot(),"unfocused vote");
    event(SDL_EVENT_WINDOW_FOCUS_GAINED);
    draw();
    check(!step(1) && !TakeRoomRestartBallot(),"held vote after refocus");
    step(0);
    check(!step(3) && !TakeRoomRestartBallot(),"conflicting vote inputs");
    step(0);
    check(touch(SDL_EVENT_FINGER_DOWN,400) && touch(SDL_EVENT_FINGER_CANCELED,400) &&
          !TakeRoomRestartBallot(),"cancelled finger submitted");
    check(touch(SDL_EVENT_FINGER_DOWN,400) && touch(SDL_EVENT_FINGER_UP,560) &&
          !TakeRoomRestartBallot(),"sliding across choices voted");
    check(touch(SDL_EVENT_FINGER_DOWN,400),"capture vote finger");
    start("next");
    draw();
    check(touch(SDL_EVENT_FINGER_UP,400) && !TakeRoomRestartBallot(),"old touch changed vote");
    check(touch(SDL_EVENT_FINGER_DOWN,560) && touch(SDL_EVENT_FINGER_UP,560),"touch decline");
    submitted("next",false);
    start("observer",false);
    draw();
    step(0);
    check(!RoomMenuOpen() && step(1)==1 && !touch(SDL_EVENT_FINGER_DOWN,400) &&
          !TakeRoomRestartBallot(),"observer can vote or loses controls");
    connected=true;
    start("chat");
    draw();
    step(0);
    check(touch(SDL_EVENT_FINGER_DOWN,400),"vote before chat");
    alt();
    touch(SDL_EVENT_FINGER_UP,400);
    check(!TakeRoomRestartBallot(),"chat inherited a pending vote");
    draw();
    step(1);
    alt();
    draw();
    check(!step(1) && !TakeRoomRestartBallot(),"held chat input voted");
    step(0);
    SetWaitingForPeer(true);
    draw();
    check(touch(SDL_EVENT_FINGER_DOWN,614,79),"wait exit hidden by vote");
    draw();
    check(touch(SDL_EVENT_FINGER_UP,614,79),"wait exit release");
    draw();
    check(!TakeRoomReturnRequest() && !TakeRoomRestartBallot(),"wait exit bypassed confirmation");
    draw();
    step(0);
    check(!step(1) && !TakeRoomReturnRequest() && !TakeRoomRestartBallot(),"default choice must keep waiting");
    draw();
    check(!step(1) && !TakeRoomRestartBallot(),"held choice voted after cancellation");
    SetWaitingForPeer(false);
    connected=false;
    start("ui");
    draw();
    const auto english=pixels();
    start("ui",true,0);
    const auto chinese=pixels();
    start("ui",true,2);
    const auto japanese=pixels();
    check(chinese!=english && japanese!=english && chinese!=japanese,"vote locale");
    check(touch(SDL_EVENT_FINGER_DOWN,400) && touch(SDL_EVENT_FINGER_UP,400),"touch accept");
    submitted("ui",true);
    auto status=[&](const char* state) {
        SetRoomRestartVote({"ui",state,2,2,SDL_GetTicks()+3000,false});
        check(!RoomMenuOpen() && !TakeRoomRestartBallot(),"status captured a vote");
        return pixels();
    };
    const auto countdown=status("countdown"), rejected=status("rejected"),
               expired=status("expired"), cancelled=status("cancelled");
    SetRoomRestartVote({});
    const auto blank=pixels();
    check(countdown!=blank && rejected!=blank && expired!=blank && cancelled!=blank &&
          rejected!=expired && rejected!=cancelled && cancelled!=expired &&
          countdown!=rejected && countdown!=expired && countdown!=cancelled,"restart outcome missing");
    start("late");
    draw();
    step(0);
    SetRoomRestartVote({"late","voting",0,2,SDL_GetTicks(),true});
    check(!RoomMenuOpen() && !touch(SDL_EVENT_FINGER_DOWN,400) && !TakeRoomRestartBallot(),"late vote");
    start("cleanup");
    draw();
    step(0);
    step(1);
    DetachRoomChat();
    check(!RoomMenuOpen() && !TakeRoomRestartBallot() && step(1)==1,"ballot survived detach");
}


void roomRecreation(const char* font) {
    using namespace eagler::overlay;
    check(!RoomHudReady().has_value(),"detached HUD reported ready");
    AttachRoomChat({},"missing-room-font.otf",RoomChatLayout::Versus);
    SetWaitingForPeer(true);
    DrawRoomHud(window,160,30,640,480);
    check(RoomHudReady()==false,"a missing font offered an interactive wait");
    DetachRoomChat();
    unsigned sent=0;
    int abandonRequests=0;
    std::optional<bool> reply;
    bool connected=true;
    std::int64_t selected=-1;
    AttachRoomChat({
        [&](RoomChatView& view) { view.round=17; view.canSendFreeChat=true; return connected; },
        [&](unsigned round, RoomChatAction action, std::string_view text) {
            check(round==17 && action==RoomChatAction::Quick && !text.empty(),"quick message");
            ++sent;
        },
        [](unsigned seat, PeerRoutes& choices, bool) {
            choices={{10,20},{"A","B"},0,false};
            return seat==1;
        },
        [&](unsigned seat, std::int64_t id) {
            check(seat==1,"wrong route peer");
            selected=id;
            return true;
        },
        [&](bool requested) {
            if (requested) ++abandonRequests;
            return std::exchange(reply,std::nullopt);
        }
    },font,RoomChatLayout::Cooperative);
    auto key=[](SDL_WindowID id, SDL_EventType type, SDL_Scancode code) {
        SDL_Event event{};
        event.type=type;
        event.key.windowID=id;
        event.key.scancode=code;
        return HandleRoomChatEvent(event);
    };
    const auto old=SDL_GetWindowID(window);
    check(!RoomHudReady().has_value(),"new HUD inherited the old initialization result");
    DrawRoomHud(window,160,30,640,480);
    check(RoomHudReady()==true,"valid room HUD unavailable");
    SetRoomMatchStats(MatchStats{});
    SetRoomPeerLink(1,{"direct",1},0);
    constexpr RoomMenuBindings menu{1,2,4,8,16,32};
    auto step=[&](std::uint16_t held) {
        auto game=FilterRoomMenuInput(held,menu);
        DrawRoomHud(window,160,30,640,480);
        return game;
    };
    check(!key(old,SDL_EVENT_KEY_DOWN,SDL_SCANCODE_F6),"retired route shortcut");
    SetReplayOverwrite(0);
    check(step(16)==16 && key(old,SDL_EVENT_KEY_DOWN,SDL_SCANCODE_TAB),"open routes");
    check(step(16)==0 && step(16)==0 && selected==-1,"held shot on entry");
    step(0);
    check(step(2)==0 && step(0)==0 && step(16)==0,"route navigation leaked");
    check(selected==20 && !RoomMenuOpen(),"confirm route");
    check(step(16)==0 && step(0)==0 && step(16)==16,"release after confirmation");
    step(0);
    // The room sees raw events before the desktop handles fullscreen.
    for (auto enter : {SDL_SCANCODE_RETURN,SDL_SCANCODE_KP_ENTER}) {
        SDL_Event chord{};
        chord.key.windowID=old;
        chord.key.scancode=enter;
        chord.key.mod=SDL_KMOD_LALT;
        for (auto type : {SDL_EVENT_KEY_DOWN,SDL_EVENT_KEY_UP}) {
            chord.type=type;
            check(!HandleRoomChatEvent(chord) && eagler::input::Keyboard().FullscreenShortcut(chord),
                  "fullscreen shortcut did not reach the desktop");
        }
        check(key(old,SDL_EVENT_KEY_UP,SDL_SCANCODE_LALT) && !RoomMenuOpen(),"fullscreen opened chat");
    }
    check(key(old,SDL_EVENT_KEY_UP,SDL_SCANCODE_LALT),"expand chat");
    step(0);
    step(0);
    check(step(32)==0 && !RoomMenuOpen() && step(32)==0 && step(0)==0,"cancel leaked");

    // Give the actual room composer focus without consuming a gameplay tick.
    check(key(old,SDL_EVENT_KEY_UP,SDL_SCANCODE_LALT),"open chat for text");
    step(0);
    step(0);
    for (auto type : {SDL_EVENT_MOUSE_BUTTON_DOWN,SDL_EVENT_MOUSE_BUTTON_UP}) {
        SDL_Event click{};
        click.type=type;
        click.button.windowID=old;
        click.button.button=SDL_BUTTON_LEFT;
        click.button.x=665;
        click.button.y=457;
        check(HandleRoomChatEvent(click),"chat text hit");
        DrawRoomHud(window,160,30,640,480);
    }
    check(RoomChatCapturesKeyboard(),"room text focus");
    for (auto code : {SDL_SCANCODE_1,SDL_SCANCODE_TAB,SDL_SCANCODE_LALT,SDL_SCANCODE_RALT}) {
        check(key(old,SDL_EVENT_KEY_DOWN,code) && key(old,SDL_EVENT_KEY_UP,code),"route text key");
        DrawRoomHud(window,160,30,640,480);
        check(!sent && RoomMenuOpen() && RoomChatCapturesKeyboard(),"shortcut during text input");
    }
    check(step(8)==0,"game input during text entry");
    SDL_Event loss{};
    loss.type=SDL_EVENT_WINDOW_FOCUS_LOST;
    loss.window.windowID=old;
    HandleRoomChatEvent(loss);
    check(!RoomMenuOpen() && !RoomChatCapturesKeyboard(),"release room text on focus loss");
    check(step(8)==0 && step(0)==0 && step(8)==8 && step(0)==0,"release after editing");

    // Room chat can disconnect while the game keeps receiving peer inputs.
    // The last menu direction must be released even without a chat overlay.
    check(key(old,SDL_EVENT_KEY_UP,SDL_SCANCODE_LALT),"open before room disconnect");
    check(step(0)==0 && step(2)==0 && RoomMenuOpen(),"hold chat direction");
    connected=false;
    DrawRoomHud(window,160,30,640,480);
    check(!RoomMenuOpen(),"room disconnect closes chat");
    check(step(2|8)==8 && step(2)==0,"held chat direction leaked on disconnect");
    check(step(0)==0 && step(2)==2,"release during room disconnect");
    connected=true;
    check(step(2)==2 && step(0)==0,"restored chat blocked gameplay");

    check(key(old,SDL_EVENT_KEY_UP,SDL_SCANCODE_LALT),"reopen chat");
    check(key(old,SDL_EVENT_KEY_DOWN,SDL_SCANCODE_1) && sent==1,"send before recreation");
    destroyWindow();
    createWindow();
    DrawRoomHud(window,160,30,640,480);
    const auto current=SDL_GetWindowID(window);
    check(!key(old,SDL_EVENT_KEY_DOWN,SDL_SCANCODE_1) && sent==1,"retired chat window");
    check(key(current,SDL_EVENT_KEY_DOWN,SDL_SCANCODE_1) && sent==2,"send after recreation");
    SetReplayOverwrite(-1);
    connected=false;
    SetRoomMatchStats({});
    check(!RequestRoomReturnIfWaiting() && !RoomAbandonPromptOpen() && !TakeRoomReturnRequest(),
        "active game's shortcut was captured");
    SetWaitingForPeer(true);
    step(16);
    step(16);
    check(!TakeRoomReturnRequest(),"held confirm left the game");
    check(!key(current,SDL_EVENT_KEY_UP,SDL_SCANCODE_LALT) &&
        !key(current,SDL_EVENT_KEY_DOWN,SDL_SCANCODE_TAB) &&
        !RoomMenuOpen(),"offline wait reopened chat");
    auto touch=[&](SDL_EventType type,float x=614,float y=79,std::uint16_t held=0) {
        SDL_Event event{};
        event.type=type;
        event.tfinger.windowID=current;
        event.tfinger.touchID=1;
        event.tfinger.fingerID=2;
        event.tfinger.x=x/960;
        event.tfinger.y=y/540;
        const auto handled=HandleRoomChatEvent(event);
        step(held);
        return handled;
    };
    check(touch(SDL_EVENT_FINGER_DOWN) && touch(SDL_EVENT_FINGER_CANCELED) &&
        !TakeRoomReturnRequest(),"cancelled wait tap");
    check(touch(SDL_EVENT_FINGER_DOWN),"capture before focus loss");
    SDL_Event lost{};
    lost.type=SDL_EVENT_WINDOW_FOCUS_LOST;
    lost.window.windowID=current;
    HandleRoomChatEvent(lost);
    step(0);
    check(!TakeRoomReturnRequest(),"focus loss clicked exit");
    check(touch(SDL_EVENT_FINGER_DOWN),"capture tap while waiting");
    SetWaitingForPeer(false);
    check(touch(SDL_EVENT_FINGER_UP) && !TakeRoomReturnRequest(),"late release after recovery");
    check(!touch(SDL_EVENT_FINGER_DOWN),"stale leave target");
    // A title's early exit shortcut can become available while the room
    // socket is offline and before the general input timeout has elapsed.
    SetWaitingForPeer(false,true);
    step(0);
    check(!touch(SDL_EVENT_FINGER_DOWN) && !RoomMenuOpen(),"early shortcut exposed the wait banner");
    check(RequestRoomReturnIfWaiting() && RoomAbandonPromptOpen(),"early shortcut bypassed confirmation");
    step(0);
    SetWaitingForPeer(false,true);
    step(0);
    check(!step(8) && !step(0) && !step(32) && !RoomMenuOpen() && !TakeRoomReturnRequest(),
        "early prompt unavailable without lobby chat");
    check(RequestRoomReturnIfWaiting(),"early shortcut unavailable after cancel");
    step(0);
    SetWaitingForPeer(true,true);
    check(RoomAbandonPromptOpen() && !TakeRoomReturnRequest(),"waiting banner dismissed early prompt");
    SetWaitingForPeer(true,false);
    check(RoomAbandonPromptOpen(),"first recovery signal dismissed a still-stalled prompt");
    SetWaitingForPeer(false,false);
    check(!RoomMenuOpen() && !RequestRoomReturnIfWaiting() && !TakeRoomReturnRequest(),
        "early prompt survived recovery");
    SetWaitingForPeer(true);
    step(0);
    step(0);
    auto prompt=[&](std::uint16_t held=0) {
        check(touch(SDL_EVENT_FINGER_DOWN,614,79,held) && touch(SDL_EVENT_FINGER_UP,614,79,held),
            "open wait confirmation");
        step(held);
        check(!TakeRoomReturnRequest() && RoomMenuOpen(),"wait exit must ask before returning");
    };
    prompt();
    eagler::input::SdlCallbackRoomInput controls(menu);
    auto confirm=[](const bool*) -> std::uint16_t {return 16;};
    controls.FinishTick(true,confirm);
    check(RoomMenuOpen(),"advanced tick polled the menu twice");
    check(!controls.Capture(0),"waiting menu passed through input");
    controls.FinishTick(false,confirm);
    check(RoomMenuOpen(),"stalled capture polled the menu twice");
    controls.FinishTick(false,confirm);
    check(!RoomMenuOpen() && !TakeRoomReturnRequest(),"idle tick ignored the mapped default choice");
    step(0);
    prompt(16);
    check(!step(16) && RoomMenuOpen(),"held confirm accepted a new prompt");
    check(!step(0) && !step(16) && !RoomMenuOpen() && !TakeRoomReturnRequest(),"default chose exit");
    check(!step(16) && !step(0) && step(16)==16,"held confirm leaked after returning to wait");
    prompt();
    check(!step(8) && !step(0) && !step(32) && !RoomMenuOpen() && !TakeRoomReturnRequest(),
        "cancel submitted the selected exit");
    prompt();
    check(touch(SDL_EVENT_FINGER_DOWN,560,294) && touch(SDL_EVENT_FINGER_CANCELED,560,294) &&
        !TakeRoomReturnRequest() && RoomMenuOpen(),"cancelled touch ended a run");
    check(touch(SDL_EVENT_FINGER_DOWN,560,294) && touch(SDL_EVENT_FINGER_UP,400,294) &&
        !TakeRoomReturnRequest() && RoomMenuOpen(),"drag across wait choices ended a run");
    check(touch(SDL_EVENT_FINGER_DOWN,560,294),"capture before recovery");
    SetWaitingForPeer(false);
    check(!RoomMenuOpen(),"confirmation survived recovery");
    SetWaitingForPeer(true);
    step(0);
    check(touch(SDL_EVENT_FINGER_UP,560,294) && !TakeRoomReturnRequest(),"previous wait ended the next wait");
    check(RequestRoomReturnIfWaiting() && RoomAbandonPromptOpen() && !TakeRoomReturnRequest(),
        "return shortcut did not ask before leaving");
    step(0); // Draw the choices before releasing and pressing a direction.
    check(!step(0) && !step(8) && RequestRoomReturnIfWaiting() && RoomAbandonPromptOpen() &&
        !step(0) && !step(16) && !TakeRoomReturnRequest() && abandonRequests==1,
        "mapped exit did not wait for a receipt");
    check(!step(16) && !TakeRoomReturnRequest() && !touch(SDL_EVENT_FINGER_DOWN) && abandonRequests==1,
        "pending exit was submitted twice");
    SetWaitingForPeer(false,true);
    reply=false;
    check(!TakeRoomReturnRequest(),"delivery failure reported as success");
    step(0);
    // A failed early exit still offers the retry button.
    prompt();
    reply.reset();
    check(touch(SDL_EVENT_FINGER_DOWN,560,294) && touch(SDL_EVENT_FINGER_UP,560,294) &&
        !TakeRoomReturnRequest() && abandonRequests==2,"explicit retry not sent");
    SetWaitingForPeer(false);
    check(RequestRoomReturnIfWaiting() && !RoomAbandonPromptOpen() && !TakeRoomReturnRequest() &&
        abandonRequests==2,"shortcut bypassed a pending receipt after recovery");
    reply=true;
    check(TakeRoomReturnRequest() && !TakeRoomReturnRequest() && abandonRequests==2,
        "acknowledged return must happen once");
    SetWaitingForPeer(true);
    connected=true;
    auto menuReturn=[&] {
        step(0);
        check(key(current,SDL_EVENT_KEY_UP,SDL_SCANCODE_LALT),"open room menu");
        step(0);
        step(0);
        check(touch(SDL_EVENT_FINGER_DOWN,772,343) && touch(SDL_EVENT_FINGER_UP,772,343),
            "room menu return button");
    };
    menuReturn();
    check(!TakeRoomReturnRequest() && abandonRequests==2 && RoomMenuOpen(),
        "room menu bypassed the wait prompt");
    check(touch(SDL_EVENT_FINGER_DOWN,400,294) && touch(SDL_EVENT_FINGER_UP,400,294) &&
        !RoomMenuOpen() && !TakeRoomReturnRequest(),"keep waiting from the room menu");
    SetWaitingForPeer(false);
    menuReturn();
    check(TakeRoomReturnRequest() && !TakeRoomReturnRequest() && abandonRequests==2,
        "ordinary room return submitted an abandonment");
    reply=true;
    check(TakeRoomReturnRequest() && !TakeRoomReturnRequest() && abandonRequests==2,
        "a remote decision did not reach this seat or caused a local request");
    DetachRoomChat();
    check(!key(current,SDL_EVENT_KEY_DOWN,SDL_SCANCODE_1) && sent==2,"send after detach");
}

// These titles do not poll mapped menu actions during an input stall.
void waitDeviceInput(const char* font) {
    using namespace eagler::overlay;
    using namespace eagler::input;
    auto previous=std::exchange(Keyboard(),LauncherKeyboard("0 2 25 29 0 0 29 25 0 0")); // swap V and Z
    bool connected=true;
    unsigned sent=0;
    AttachRoomChat({
        [&](RoomChatView&) {return connected;}, {}, {}, {},
        [&](bool requested) -> std::optional<bool> {
            if (!requested) return {};
            ++sent;
            return true;
        }
    },font,RoomChatLayout::Cooperative);
    const auto id=SDL_GetWindowID(window);
    auto draw=[] {DrawRoomHud(window,160,30,640,480);};
    auto click=[&] {
        for (auto type : {SDL_EVENT_MOUSE_BUTTON_DOWN,SDL_EVENT_MOUSE_BUTTON_UP}) {
            SDL_Event e{};
            e.type=type;
            e.button.windowID=id;
            e.button.button=SDL_BUTTON_LEFT;
            e.button.x=614;
            e.button.y=79;
            check(HandleRoomChatEvent(e),"waiting banner mouse");
            draw();
        }
        check(RoomMenuOpen() && RoomAbandonPromptOpen() && !TakeRoomReturnRequest(),"waiting banner returned directly");
    };
    auto press=[&](SDL_Scancode key,bool repeat=false) {
        SDL_Event e{};
        e.type=SDL_EVENT_KEY_DOWN;
        e.key.windowID=id;
        e.key.scancode=key;
        e.key.repeat=repeat;
        check(HandleRoomChatEvent(e),"waiting panel leaked a keyboard event");
        draw();
    };
    // No chat or match statistics have caused a first HUD draw yet.
    connected=false;
    SetWaitingForPeer(false,true);
    check(RequestRoomReturnIfWaiting(),"no prompt on a newly attached room");
    draw();
    check(RoomAbandonPromptOpen(),"first HUD draw dismissed the exit shortcut");
    press(SDL_SCANCODE_ESCAPE);
    check(!RoomAbandonPromptOpen() && !TakeRoomReturnRequest(),"offline shortcut could not be cancelled");
    SetWaitingForPeer(false);
    connected=true;
    SetWaitingForPeer(true);
    draw();
    draw();
    click();
    connected=false;
    draw();
    check(RoomMenuOpen(),"losing chat dismissed the local choice");
    press(SDL_SCANCODE_V,true);
    press(SDL_SCANCODE_Z);
    check(RoomMenuOpen() && !TakeRoomReturnRequest(),"old binding or held key answered");
    press(SDL_SCANCODE_V);
    check(!RoomMenuOpen() && !RoomAbandonPromptOpen() && !TakeRoomReturnRequest(),"mapped default submitted an exit");
    click();
    press(SDL_SCANCODE_RIGHT);
    press(SDL_SCANCODE_X);
    check(!RoomMenuOpen() && !TakeRoomReturnRequest(),"cancel ended the run");
    std::array<bool,SDL_SCANCODE_COUNT> physical{};
    physical[SDL_SCANCODE_RIGHT]=physical[SDL_SCANCODE_X]=true;
    const auto* sampled=Keyboard().Sample(physical.data());
    check(!sampled[SDL_SCANCODE_RIGHT] && !sampled[SDL_SCANCODE_X],"cancel became movement or bomb");
    click();
    press(SDL_SCANCODE_RIGHT);
    press(SDL_SCANCODE_V);
    check(TakeRoomReturnRequest() && !TakeRoomReturnRequest() && sent==1,"mapped exit did not submit once");
    DetachRoomChat();
    Keyboard()=std::move(previous);
}
#endif

void frame(bool chat) {
    glViewport(0,0,960,540);
    glClearColor(.05f,.1f,.2f,1.f);
    glClear(GL_COLOR_BUFFER_BIT);
    draw(chat);
}
}

int main(int argc, char** argv) try {
    check(argc==5,"probe separate|combined touch.json font.otf frame.bmp");
    const bool combined = std::string(argv[1])=="combined";
    SDL_SetHint(SDL_HINT_OPENGL_ES_DRIVER,"1");
    auto begin = SDL_GetTicksNS();
    check(SDL_Init(SDL_INIT_VIDEO),"SDL");
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK,SDL_GL_CONTEXT_PROFILE_ES);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION,3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION,0);
    createWindow();
    auto* previous = ImGui::CreateContext();
    open(window,argv[2],argv[3],combined);
    frame(false);
    glFinish();
    Json result{{"coldNs",SDL_GetTicksNS()-begin},{"mode",argv[1]}};
    describe(result);
    begin = SDL_GetTicksNS();
    frame(true);
    glFinish();
    result["expandNs"] = SDL_GetTicksNS()-begin;
    capture(argv[4]);
    const auto timer = SDL_GL_ExtensionSupported("GL_EXT_disjoint_timer_query")
        ? reinterpret_cast<PFNGLGETQUERYOBJECTUI64VEXTPROC>(SDL_GL_GetProcAddress("glGetQueryObjectui64vEXT"))
        : nullptr;
    GLuint query = 0;
    if (timer) glGenQueries(1,&query);
    // Isolated submissions, not presentation latency. The synchronous fence
    // fixes queue depth and makes extension availability explicit in the data.
    result["gpuTimer"] = query != 0;
    result["columns"] = {"cpuSubmitNs","finishWaitNs","gpuElapsedNs"};
    for (int i=0;i<160;++i) {
        if (query) glBeginQuery(GL_TIME_ELAPSED_EXT,query);
        begin = SDL_GetTicksNS();
        frame(true);
        const auto submitted=SDL_GetTicksNS();
        if (query) glEndQuery(GL_TIME_ELAPSED_EXT);
        glFinish();
        const auto finished=SDL_GetTicksNS();
        Json gpu = nullptr;
        if (query) {
            GLuint64 elapsed = 0;
            timer(query,GL_QUERY_RESULT,&elapsed);
            GLint disjoint = 0;
            glGetIntegerv(GL_GPU_DISJOINT_EXT,&disjoint);
            if (!disjoint && elapsed) gpu = elapsed;
        }
        if(i>=40) result["framesNs"].push_back({submitted-begin,finished-submitted,gpu});
    }
    if (query) glDeleteQueries(1,&query);
#ifndef PROBE_BASELINE
    auto* other=SDL_CreateWindow("Other window",320,240,SDL_WINDOW_HIDDEN);
    check(other!=nullptr,"secondary window");
    const auto otherId=SDL_GetWindowID(other);
    checkIsolation(otherId);
    SDL_DestroyWindow(other);
    checkIsolation(otherId);
    result["windowIsolation"]=true;
#endif
    exercise(result,argv[3]);
#ifndef PROBE_BASELINE
    destroyWindow();
    createWindow();
    recreate(window,argv[3]);
    result["recreated"]=true;
#endif
    overlay_probe::close();
#ifndef PROBE_BASELINE
    matchSamples();
    roomRecreation(argv[3]);
    waitDeviceInput(argv[3]);
    replayWarnings(argv[3]);
    restartVote(argv[3]);
    result["chatRecreated"]=true;
#endif
    check(ImGui::GetCurrentContext()==previous,"sentinel lost");
    ImGui::DestroyContext(previous);
    destroyWindow();
    SDL_Quit();
    std::cout<<result.dump()<<'\n';
    return 0;
} catch (const std::exception& e) {
    std::cerr<<e.what()<<'\n';
    return 1;
}
