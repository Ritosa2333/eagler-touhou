struct Key{
    const char* code;const char* sdl;u32 scan,vk;bool hosted=false;SDL_Scancode native=SDL_SCANCODE_UNKNOWN;
};
#include "../../../portable/input/KeyboardMap.inc"

void poll_input_events(){
    SDL_Event event;
    while(SDL_PollEvent(&event)){
        if(!eagler::input::IsGameWindowEvent(event))continue;
#ifdef EAGLER_WEB_ROOM_HUD
        if(eagler::overlay::HandleRoomChatEvent(event))continue;
#endif
#ifndef __EMSCRIPTEN__
        if(event.type==SDL_EVENT_QUIT||event.type==SDL_EVENT_WINDOW_CLOSE_REQUESTED)desktop::request_stop();
        if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST||event.type==SDL_EVENT_WILL_ENTER_BACKGROUND){
            SDL_ResetKeyboard();
            for(auto& key:keyboard_map)key.hosted=false;
            cancel_touch();
        }
        eagler::input::Keyboard().Handle(event);
        eagler::input::Gamepads().Handle(event);
#ifdef TH08_NATIVE_ROOM
        if(event.type==SDL_EVENT_KEY_DOWN&&!event.key.repeat&&runtime->app.session.netplay.Spectator()){
            if(event.key.scancode==SDL_SCANCODE_ESCAPE){desktop::request_room_return();continue;}
            if(auto* driver=runtime->network_driver()){
                auto& network=driver->Network();
                const auto& playback=network.StagePlayback();
                const auto run=Netplay::SpectatorStageView::Run(playback);
                if(event.key.scancode==SDL_SCANCODE_SPACE){
                    network.SpectatorControl(run.c_str(),playback.Paused()?"play":"pause",0);continue;
                }
                if(event.key.scancode==SDL_SCANCODE_END){network.SpectatorControl(run.c_str(),"live",0);continue;}
                if(event.key.scancode==SDL_SCANCODE_LEFT||event.key.scancode==SDL_SCANCODE_RIGHT){
                    const auto position=playback.Position();
                    const auto target=event.key.scancode==SDL_SCANCODE_LEFT?
                        position-std::min(position,300u):std::min(playback.Edge(),position+300u);
                    network.SpectatorControl(run.c_str(),"seek",target);continue;
                }
            }
        }
#endif
#endif
        ThpracUi::process_event(event);
        if(event.type==SDL_EVENT_FINGER_CANCELED)cancel_touch();
        if(event.type==SDL_EVENT_FINGER_DOWN||event.type==SDL_EVENT_FINGER_MOTION||event.type==SDL_EVENT_FINGER_UP)pointer(event.type==SDL_EVENT_FINGER_DOWN?0:event.type==SDL_EVENT_FINGER_MOTION?1:2,int(event.tfinger.fingerID),event.tfinger.x,event.tfinger.y);
        if(event.type==SDL_EVENT_GAMEPAD_ADDED&&!eagler::input::ClaimGamepad(event.gdevice.which)&&!gamepad)gamepad=SDL_OpenGamepad(event.gdevice.which);
        if(event.type==SDL_EVENT_GAMEPAD_REMOVED&&gamepad&&SDL_GetGamepadID(gamepad)==event.gdevice.which){SDL_CloseGamepad(gamepad);gamepad=nullptr;}
    }
}

void sample_keyboard(u8* keys){
    std::memset(keys,0,256);
#ifdef EAGLER_WEB_ROOM_HUD
    if(eagler::overlay::RoomChatCapturesKeyboard()){
        eagler::input::GameplayKeys(true); // Discard pending taps while the composer owns input.
        return;
    }
#endif
    // GameplayKeys latches short taps before remapping. Never reapply the raw scancode.
    const bool* physical=eagler::input::GameplayKeys(th08_browser_keyboard());
    for(const auto& key:keyboard_map){
        const bool down=key.hosted||(physical&&key.native!=SDL_SCANCODE_UNKNOWN&&physical[key.native]);
        if(!down)continue;
        keys[key.vk]=128;
        if(key.vk>=160&&key.vk<=165)keys[16+(key.vk-160)/2]=128;
    }
}
