void clear_inputs(){
#ifdef EAGLER_NATIVE_TOUCH
    eagler::touch::Cancel();
#endif
    practice_pointers.reset();
#ifdef TH_ENABLE_THPRAC
    browser::ThpracUi::cancel_pointer();
    app.session.practice.input.reset();
#endif
    th11_reset_browser_keyboard();SDL_ResetKeyboard();
#ifndef __EMSCRIPTEN__
    eagler::input::Keyboard().Clear();
#endif
    for(auto& k:keyboard_map)k.hosted=false;previous_scans.fill(0);gestures.reset();neutralize_live_touch();
}
void add_controller(SDL_JoystickID id){
    if(!eagler::input::ClaimGamepad(id)&&!controller)controller=SDL_OpenJoystick(id);
}
void enumerate_controllers(){
    int count=0;
    auto* ids=SDL_GetJoysticks(&count);
    for(int i=0;i<count;++i)add_controller(ids[i]);
    SDL_free(ids);
}
void close_controllers(){
    if(controller){SDL_CloseJoystick(controller);controller=nullptr;}
    eagler::input::CloseGamepads();
}
void initialize_controller(){
    close_controllers();
#ifndef __EMSCRIPTEN__
    // Mapped seats release their handles on GAMEPAD_REMOVED, not JOYSTICK_REMOVED.
    SDL_InitSubSystem(eagler::input::Gamepads().Enabled()?SDL_INIT_GAMEPAD:SDL_INIT_JOYSTICK);
#else
    SDL_InitSubSystem(SDL_INIT_JOYSTICK);
#endif
    enumerate_controllers();
}

void poll_input_events(){
    SDL_Event event;while(SDL_PollEvent(&event)){
        if(!eagler::input::IsGameWindowEvent(event))continue;
#if defined(EAGLER_WEB_ROOM_HUD) || defined(TH11_NATIVE_ROOM)
        if(eagler::overlay::HandleRoomChatEvent(event))continue;
#endif
#ifdef EAGLER_NATIVE_TOUCH
#ifdef __EMSCRIPTEN__
        if(event.type==SDL_EVENT_QUIT){EM_ASM({Module.onTouchExit?.();});continue;}
#endif
        if(eagler::touch::ProcessEvent(event,touch_event))continue;
        if(event.type==SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED){cancel_touch();continue;}
        if(eagler::touch::Configured()&&(event.type==SDL_EVENT_FINGER_DOWN||event.type==SDL_EVENT_FINGER_MOTION||event.type==SDL_EVENT_FINGER_UP))continue;
#endif
#ifndef __EMSCRIPTEN__
        if(event.type==SDL_EVENT_QUIT||event.type==SDL_EVENT_WINDOW_CLOSE_REQUESTED)closing=true;
        if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST||event.type==SDL_EVENT_WILL_ENTER_BACKGROUND)desktop_command=SDL_SCANCODE_UNKNOWN;
        if(event.type==SDL_EVENT_KEY_DOWN&&!event.key.repeat)desktop_command=event.key.scancode;
        eagler::input::Keyboard().Handle(event);
        eagler::input::Gamepads().Handle(event);
#endif
#ifdef TH_ENABLE_THPRAC
        browser::ThpracUi::process_event(event);
#endif
        // Canvas gestures belong to SDL; the host bridge handles only gestures
        // originating outside it. Match TH08/TH10's native finger-event path.
        if(event.type==SDL_EVENT_FINGER_CANCELED){cancel_touch();continue;}
        if(event.type==SDL_EVENT_FINGER_DOWN||event.type==SDL_EVENT_FINGER_MOTION||event.type==SDL_EVENT_FINGER_UP)
            touch_event(event.type==SDL_EVENT_FINGER_DOWN?0:event.type==SDL_EVENT_FINGER_MOTION?1:2,
                        int(event.tfinger.fingerID),event.tfinger.x,event.tfinger.y);
        if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST||event.type==SDL_EVENT_WILL_ENTER_BACKGROUND)clear_inputs();
        else if(event.type==SDL_EVENT_JOYSTICK_ADDED)add_controller(event.jdevice.which);
        else if(event.type==SDL_EVENT_JOYSTICK_REMOVED&&controller&&SDL_GetJoystickID(controller)==event.jdevice.which){
            SDL_CloseJoystick(controller);
            controller=nullptr;
            enumerate_controllers();
        }
    }
}
