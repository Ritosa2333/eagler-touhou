#include "Session.hpp"
#include "WaitMenu.hpp"
#include <deque>
#include <memory>
#include <stdexcept>
#include <vector>

namespace {
using namespace eagler::pc98;
using namespace Netplay;
void Require(bool ok) {
    if (!ok) throw std::runtime_error("PC-98 room wait regression");
}

// Two actual Session instances, with only their transport replaced. No game
// assets, local profiles, real controllers or wall-clock delays are needed.
struct Wire final : PeerTransport {
    Wire* other=nullptr;
    std::deque<std::vector<std::uint8_t>> packets;
    bool hideAck=false;
    bool IsOpen() const override { return true; }
    bool Failed() const override { return false; }
    std::size_t BufferedAmount() const override { return 0; }
    bool SendTo(std::uint8_t,const std::uint8_t* bytes,std::size_t n) override {
        InputPacket row{};
        if (hideAck && DecodeInputPacket(bytes,n,&row)) {
            row.ackFrame=INVALID_FRAME;
            Require(EncodeInputPacket(row,&other->packets.emplace_back()));
        } else other->packets.emplace_back(bytes,bytes+n);
        return true;
    }
    bool SendRepairTo(std::uint8_t seat,const std::uint8_t* bytes,std::size_t n) override {
        return SendTo(seat,bytes,n);
    }
    bool SendControl(const std::uint8_t* bytes,std::size_t n) override { return SendTo(0,bytes,n); }
    bool Poll(std::vector<std::uint8_t>* output) override {
        if (packets.empty()) return false;
        *output=std::move(packets.front());
        packets.pop_front();
        return true;
    }
};

struct Seat {
    Wire wire;
    Session game{wire};
    unsigned local=0,samples=0;
    static unsigned InputAt(unsigned seat,unsigned frame) { return frame%11==seat; }
    void Step(unsigned ms) {
        Require(game.Pump(ms));
        if (!game.Ready()) return;
        if (game.NeedsInput()) Require(game.Capture(InputAt(local,samples++),ms));
        RoomFrame row{};
        switch (game.Prepare(row)) {
        case Session::Action::Wait: break;
        case Session::Action::Advance:
            for (unsigned i=0;i<2;++i) Require(row.inputs[i]==InputAt(i,row.frame));
            Require(game.Finish(row.frame));
            break;
        default: Require(false);
        }
    }
};

void Interrupted(unsigned title,bool ackOnly) {
    auto seats=std::make_unique<Seat[]>(2);
    auto& a=seats[0];
    auto& b=seats[1];
    const std::array<std::uint32_t,2> id{8034,title};
    for (unsigned i=0;i<2;++i) {
        RoomRules setup{};
        setup.title=title;
        setup.seat=i;
        setup.players=2;
        setup.seed=42;
        seats[i].wire.other=&seats[1-i].wire;
        seats[i].local=i;
        Require(seats[i].game.Begin(setup,id,1,2,0,0,true));
    }
    b.wire.hideAck=ackOnly;
    for (unsigned now=0;now<20000;now+=16) {
        a.Step(now);
        if (ackOnly || now<1024) b.Step(now);
        if (now==320) for (auto& seat:{&a,&b}) {
            Require(seat->samples>0 && !seat->game.EnableRoomWaiting({8033,title}));
            Require(seat->game.EnableRoomWaiting(id));
        }
        if (now==14000) Require(!a.game.Waiting());
    }
    const auto before=a.game.Confirmed();
    Require(before && a.game.Waiting());
    b.wire.hideAck=false;
    for (unsigned now=20000;now<26000;now+=16) {
        b.Step(now);
        a.Step(now);
    }
    for (auto* seat:{&a,&b}) {
        Require(!seat->game.Waiting() && seat->game.Confirmed()>before+120);
        seat->game.Clear();
        Require(!seat->game.EnableRoomWaiting(id));
    }
}

void Menu() {
    WaitMenu menu;
    auto key=[&](SDL_Scancode code){
        Input input;
        input.keys.set(code);
        menu.Filter(input);
        const bool passed=input.keys[code];
        input={};
        menu.Filter(input);
        return passed;
    };
    Require(key(SDL_SCANCODE_ESCAPE));
    menu.SetWaiting(true);
    Require(!key(SDL_SCANCODE_ESCAPE) && key(SDL_SCANCODE_F5) && key(SDL_SCANCODE_F6));
    Require(!key(SDL_SCANCODE_Z) && !menu.Pending());
    Require(!key(SDL_SCANCODE_ESCAPE) && !key(SDL_SCANCODE_RIGHT));
    Require(!key(SDL_SCANCODE_X) && !menu.Pending());
    Require(!key(SDL_SCANCODE_ESCAPE));
    Input input;
    input.keys.set(SDL_SCANCODE_RIGHT);
    menu.Filter(input);
    menu.SetWaiting(false);
    input.keys.set(SDL_SCANCODE_RIGHT);
    menu.Filter(input);
    Require(!input.keys.any() && !menu.Visible() && !menu.Take());
    menu.SetWaiting(true);
    input={}; menu.Filter(input);
    Require(!key(SDL_SCANCODE_ESCAPE) && !key(SDL_SCANCODE_RIGHT) && !key(SDL_SCANCODE_Z));
    Require(menu.Take() && !menu.Take());
    menu.Resolve(false);
    Require(menu.Visible() && !menu.Pending());
    menu.NewRun();
    Require(!menu.Visible() && !menu.Take() && key(SDL_SCANCODE_RIGHT));
}

void Devices() {
    SDL_SetHint(SDL_HINT_JOYSTICK_ALLOW_BACKGROUND_EVENTS,"1");
    Require(SDL_Init(SDL_INIT_VIDEO|SDL_INIT_GAMEPAD));
    auto* window=SDL_CreateWindow("PC-98 test",960,600,SDL_WINDOW_HIDDEN);
    Require(window);
    WaitMenu menu;
    auto click=[&](float x,float y){
        for (auto type:{SDL_EVENT_MOUSE_BUTTON_DOWN,SDL_EVENT_MOUSE_BUTTON_UP}) {
            SDL_Event event{};
            event.button.type=type;
            event.button.button=SDL_BUTTON_LEFT;
            event.button.x=x;
            event.button.y=y;
            Require(menu.Pointer(window,event));
        }
    };
    menu.SetWaiting(true);
    click(750,550);
    click(335,345);
    Require(!menu.Pending());
    click(750,550);
    click(625,345);
    Require(menu.Take() && !menu.Take());
    menu.Resolve(true);

    auto touch=[&](SDL_EventType type,SDL_FingerID finger,float x,float y){
        SDL_Event event{};
        event.tfinger.type=type;
        event.tfinger.fingerID=finger;
        event.tfinger.x=x;
        event.tfinger.y=y;
        return menu.Pointer(window,event);
    };
    Require(!touch(SDL_EVENT_FINGER_DOWN,1,.3f,.45f));
    Require(touch(SDL_EVENT_FINGER_DOWN,2,.78f,.92f));
    Require(touch(SDL_EVENT_FINGER_UP,2,.78f,.92f));
    Require(!touch(SDL_EVENT_FINGER_UP,1,.3f,.45f));
    Require(!touch(SDL_EVENT_FINGER_DOWN,3,.3f,.05f)); // vote strip
    Require(touch(SDL_EVENT_FINGER_DOWN,4,.65f,.58f));
    menu.CancelInput();
    Require(!touch(SDL_EVENT_FINGER_UP,4,.65f,.58f));
    Require(!menu.Take());

    SDL_VirtualJoystickDesc desc{};
    SDL_INIT_INTERFACE(&desc);
    desc.type=SDL_JOYSTICK_TYPE_GAMEPAD;
    desc.nbuttons=SDL_GAMEPAD_BUTTON_COUNT;
    desc.naxes=SDL_GAMEPAD_AXIS_COUNT;
    const auto id=SDL_AttachVirtualJoystick(&desc);
    auto* pad=SDL_OpenGamepad(id);
    Require(pad);
    for (auto button:{SDL_GAMEPAD_BUTTON_START,SDL_GAMEPAD_BUTTON_DPAD_RIGHT,SDL_GAMEPAD_BUTTON_SOUTH}) {
        for (bool down:{true,false}) {
            Require(SDL_SetJoystickVirtualButton(SDL_GetGamepadJoystick(pad),button,down));
            SDL_UpdateGamepads();
            Input input;
            input.pads[0]=pad;
            menu.Filter(input);
            Require(bool(input.pads[0])!=down);
        }
    }
    Require(menu.Take() && !menu.Take());
    SDL_CloseGamepad(pad);
    SDL_DetachVirtualJoystick(id);
    SDL_DestroyWindow(window);
    SDL_Quit();
}
}

int main() {
    for (unsigned title=1;title<=4;++title)
        for (bool ackOnly:{false,true}) Interrupted(title,ackOnly);
    Menu();
    Devices();
}
