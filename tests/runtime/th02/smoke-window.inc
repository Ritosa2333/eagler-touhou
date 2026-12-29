#if !defined(__EMSCRIPTEN__) && !defined(SOEW_SDL_HOST)
        if(app->smoke) {
            KillTimer(hwnd, 1);
            for(unsigned f:{0u,20u,49u,67u,68u,73u,78u,85u,Opening::flash_end,Opening::flash_end+6,Opening::end-1}) {
                app->opening.active=true;app->opening.frame=f;
                const auto frame=opening_frame(*app);app->check(frame.pixels.size()==640*400);
                InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);
            }
            SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);app->check(!app->opening.active);
            SendMessageW(hwnd,WM_KEYUP,VK_RETURN,0);
            app->menu.rank=3;app->menu.music=2;app->menu.lives=4;app->menu.bombs=1;app->menu.reduced=true;
            SendMessageW(hwnd,WM_KEYDOWN,VK_F3,0);
            app->check(app->opening.active&&app->opening.frame==0&&app->menu.rank==3&&app->menu.music==2&&app->menu.lives==4&&app->menu.bombs==1&&app->menu.reduced);
            SendMessageW(hwnd,WM_KILLFOCUS,0,0);app->check(!app->focused);
            SendMessageW(hwnd,WM_SETFOCUS,0,0);app->check(app->focused&&!app->menu.allowed);
            SendMessageW(hwnd,WM_ENTERSIZEMOVE,0,0);app->check(app->resizing);
            SendMessageW(hwnd,WM_EXITSIZEMOVE,0,0);app->check(!app->resizing);
            app->menu=Menu{};app->keys=0;
            app->opening.skip();
            app->menu_visible=false;
            for(const auto size : std::array<std::array<int, 2>, 5>{{{800, 600}, {1200, 500}, {400, 800}, {640, 400}, {1000, 700}}}) {
                SetWindowPos(hwnd, HWND_TOPMOST, 20, 20, size[0], size[1], SWP_SHOWWINDOW);
                RedrawWindow(hwnd, nullptr, nullptr, RDW_INVALIDATE | RDW_UPDATENOW | RDW_ALLCHILDREN);
                for(const auto key : std::array<WPARAM, 5>{'1', '2', '3', VK_F2, VK_F2}) {
                    SendMessageW(hwnd, WM_KEYDOWN, key, 0);
                    InvalidateRect(hwnd, nullptr, FALSE); UpdateWindow(hwnd);
                    RECT r{}; GetClientRect(hwnd, &r); auto v = fit(r.right, r.bottom, app->crt);
                    app->check(v.w > 0 && v.h > 0 && v.x >= 0 && v.y >= 0 && v.x + v.w <= r.right && v.y + v.h <= r.bottom);
                    GdiFlush(); DwmFlush();
                    const auto dc = GetDC(hwnd);
                    const auto &f = app->frames[app->scene];
                    const auto sampled = GetPixel(dc, v.x + v.w / 2, v.y + v.h / 2);
                    ReleaseDC(hwnd, dc);
                    // GDI stretch rounding can select either adjacent source pixel.
                    bool matches = false;
                    for(int sy = f.h / 2 - 1; sy <= f.h / 2 + 1; ++sy) for(int sx = f.w / 2 - 1; sx <= f.w / 2 + 1; ++sx) {
                        const auto pixel = f.pixels[std::size_t(sy) * f.w + sx];
                        matches |= sampled == RGB((pixel >> 16) & 255, (pixel >> 8) & 255, pixel & 255);
                    }
                    if(!matches) std::cout << "pixel_mismatch scene=" << app->scene << " actual=" << sampled << '\n';
                    app->check(matches);
                }
            }
            app->check(app->scene == 2 && !app->crt && app->keys == 25 && app->paints >= 25 && app->sizes >= 5);
            app->menu_visible=true; app->menu.update(0);
            SendMessageW(hwnd,WM_KEYDOWN,VK_DOWN,0); app->check(app->menu.selected==6);
            SendMessageW(hwnd,WM_KEYDOWN,VK_DOWN,1LL<<30); app->check(app->menu.selected==6);
            SendMessageW(hwnd,WM_KEYUP,VK_DOWN,0);
            SendMessageW(hwnd,WM_KEYDOWN,VK_UP,0); app->check(app->menu.selected==0);
            SendMessageW(hwnd,WM_KEYUP,VK_UP,0);
            SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0); app->check(app->menu.shot_screen && app->menu.shot==1);
            SendMessageW(hwnd,WM_KEYUP,VK_RETURN,0);
            SendMessageW(hwnd,WM_KEYDOWN,VK_LEFT,0);app->check(app->menu.shot==0);
            SendMessageW(hwnd,WM_KEYUP,VK_LEFT,0);
            SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);app->check(app->menu.shot_confirmed&&app->stage_scene.has_value());
            if(app->stage_scene){const auto old_x=app->stage_scene->player.x;app->stage_scene->tick(soew::Right);app->check(app->stage_scene->player.x>old_x);}
            UpdateWindow(hwnd);
            SendMessageW(hwnd,WM_KEYDOWN,'P',0);app->check(app->stage_scene&&app->stage_scene->paused);
            SendMessageW(hwnd,WM_KEYUP,VK_RETURN,0);
            SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);app->check(app->run_pause_menu&&app->stage_scene&&app->stage_scene->paused);
            SendMessageW(hwnd,WM_KEYUP,VK_ESCAPE,0);SendMessageW(hwnd,WM_KEYDOWN,'Q',0);app->check(!app->stage_scene&&!app->menu.shot_screen&&!app->run_pause_menu);
            SendMessageW(hwnd,WM_KEYUP,VK_ESCAPE,0);
            SendMessageW(hwnd,WM_KEYUP,VK_RETURN,0);
            app->menu.selected=3;app->menu.update(0);
            const auto option_key=[&](WPARAM key){SendMessageW(hwnd,WM_KEYDOWN,key,0);SendMessageW(hwnd,WM_KEYUP,key,0);};
            using Option=Menu::Option;
            option_key(VK_RETURN);app->check(app->menu.options&&app->menu.option()==Option::Rank);
            const int initial_rank=app->menu.rank;
            option_key('Z');app->check(app->menu.rank==initial_rank);
            option_key(VK_RIGHT);app->check(app->menu.option()==Option::Rank&&app->menu.rank==Menu::ring(initial_rank,1,4));
            option_key(VK_TAB);option_key(VK_DOWN);
            app->check(app->menu.option()==Option::Fullscreen);
            RECT windowed{},full{},restored{};GetWindowRect(hwnd,&windowed);
            option_key(VK_RIGHT);GetWindowRect(hwnd,&full);
            MONITORINFO monitor{};monitor.cbSize=sizeof(monitor);
            app->check(GetMonitorInfoW(MonitorFromWindow(hwnd,MONITOR_DEFAULTTONEAREST),&monitor)&&EqualRect(&full,&monitor.rcMonitor)&&app->window_fullscreen&&app->menu.fullscreen);
            option_key(VK_RIGHT);GetWindowRect(hwnd,&restored);
            app->check(!app->window_fullscreen&&!app->menu.fullscreen&&EqualRect(&windowed,&restored));
            option_key(VK_DOWN);app->check(app->menu.option()==Option::Hitboxes);
            using Hitboxes=soew::HitboxMode;
            using Tools=soew::PracticeToolsPanel;
            const auto initial_hitboxes=app->menu.hitboxes;
            const auto initial_autofire=app->menu.option_value(Option::Autofire);
            option_key(VK_F12);app->check(app->practice_tools.open);
            app->practice_tools.focus=Tools::first_setting;
            option_key(VK_RIGHT);
            app->check(app->menu.hitboxes==static_cast<Hitboxes>(Menu::ring(static_cast<int>(initial_hitboxes),1,3)));
            option_key(VK_DOWN);option_key(VK_RETURN);
            app->check(app->menu.option_value(Option::Autofire)==Menu::ring(initial_autofire,1,3));
            option_key(VK_F12);app->check(!app->practice_tools.open&&app->menu.option()==Option::Hitboxes);
            option_key(VK_LEFT);app->check(app->menu.hitboxes==initial_hitboxes);
            for(int i=0;i<4;++i)option_key(VK_DOWN);
            app->check(app->menu.option()==Option::Focus&&app->menu.focus_enabled);
            option_key(VK_LEFT);app->check(!app->menu.focus_enabled);
            option_key(VK_RIGHT);app->check(app->menu.focus_enabled);
            option_key(VK_TAB);app->check(app->menu.option()==Option::Autofire);
            option_key(VK_LEFT);app->check(app->menu.option_value(Option::Autofire)==initial_autofire);
            option_key(VK_TAB);
            for(int i=0;i<3;++i)option_key(VK_UP);
            app->check(app->menu.option()==Option::Language);
            const auto initial_language=app->menu.language;
            InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);
            auto initial_options=app->frames[0];compose_options(initial_options,app->font,app->menu,app->settings_warning);
            const int target_language=Menu::ring(static_cast<int>(initial_language),1,4);
            option_key(VK_F12);app->check(app->practice_tools.open);
            app->practice_tools.focus=Tools::first_language+target_language;
            option_key(VK_RETURN);option_key(VK_F12);
            InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);
            auto translated_options=app->frames[0];compose_options(translated_options,app->font,app->menu,app->settings_warning);
            app->check(app->menu.language!=initial_language&&translated_options.pixels!=initial_options.pixels);
            if(!app->evidence_dir.empty()){
                const auto options_path=[&](soew::Language lang){return app->evidence_dir/(std::string("options-")+soew::Settings::language_id(lang)+".bmp");};
                dump(initial_options,options_path(initial_language));
                dump(translated_options,options_path(app->menu.language));
            }
            option_key(VK_LEFT);
            app->check(app->menu.language==initial_language);
            option_key(VK_DOWN);app->check(app->menu.option()==Option::StageIntro&&app->menu.stage_intro);
            option_key(VK_LEFT);app->check(!app->menu.stage_intro);
            option_key(VK_RIGHT);app->check(app->menu.stage_intro);
            option_key(VK_DOWN);option_key(VK_DOWN);option_key(VK_DOWN);app->check(app->menu.option()==Option::Back);
            option_key(VK_RETURN);app->check(!app->menu.options&&app->menu.selected==3);
            app->menu.selected=2;app->menu.update(0);
            SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);app->check(app->scores_visible&&app->scores.has_value());
            UpdateWindow(hwnd);
            SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,1LL<<30);app->check(app->scores_visible);
            SendMessageW(hwnd,WM_KEYUP,VK_RETURN,0);SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);app->check(!app->scores_visible&&app->menu.selected==2);
            // In-memory synthetic clear state only; never touch loaded score bytes.
            const Menu saved_menu=app->menu;
            app->menu.unlocked=true;app->menu.cleared_main={true,false,true};app->menu.cleared_extra={false,true,false};app->menu.selected=1;app->menu.update(0);
            SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);app->check(app->menu.shot_screen&&app->menu.extra_mode);
            UpdateWindow(hwnd);
            app->check(app->menu.rules().rank==4&&app->menu.rules().bombs==1&&app->menu.rules().lives==2);
            SendMessageW(hwnd,WM_KEYUP,VK_RETURN,0);SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);app->check(!app->menu.extra_mode&&app->menu.selected==1);
            app->audio_test_silent=true;
            app->menu=saved_menu;app->menu.selected=4;app->menu.update(0);
            SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);app->check(app->menu.music_room);
            // Returning to title now intentionally restarts OP; begin the F4
            // activation test with no preview already playing under its cursor.
            app->audio.stop();
            SendMessageW(hwnd,WM_KEYDOWN,VK_F4,0);app->check(app->fm_enabled&&app->audio.active());
            UpdateWindow(hwnd);
            SendMessageW(hwnd,WM_KEYUP,VK_RETURN,0);SendMessageW(hwnd,WM_KEYDOWN,VK_DOWN,0);app->check(app->menu.music_selected==1&&app->menu.music_comment==0);
            SendMessageW(hwnd,WM_KEYUP,VK_DOWN,0);SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);app->check(app->menu.music_comment==1);
            const auto title_song_hash=[&](){std::uint32_t h=2166136261u;for(auto byte:app->songs[0]){h^=std::to_integer<std::uint8_t>(byte);h*=16777619u;}return h;}();
            std::set<std::uint32_t> routed_pcm_hashes;
            for(int track=0;track<15;++track){
                // Deliberately leave stale comment=0 to reproduce the reported path.
                app->menu.music_comment=0;app->menu.music_selected=track;
                if(app->audio.active()&&app->playing_track==track){app->audio.stop();}
                SendMessageW(hwnd,WM_KEYDOWN,VK_F4,0);
                std::uint32_t expected=2166136261u;for(auto byte:app->songs[track]){expected^=std::to_integer<std::uint8_t>(byte);expected*=16777619u;}
                app->check(app->audio.active()&&app->playing_track==track&&app->menu.music_comment==track);
                app->check(app->audio.song_hash()==expected);
                if(track>0)app->check(app->audio.song_hash()!=title_song_hash);
                const auto pcm=app->audio.pcm_hash();app->check(pcm!=2166136261u);routed_pcm_hashes.insert(pcm);
                SendMessageW(hwnd,WM_KEYDOWN,VK_F4,1LL<<30);app->check(app->audio.active()&&app->playing_track==track);
                SendMessageW(hwnd,WM_KEYDOWN,VK_F4,0);app->check(!app->audio.active()&&!app->fm_enabled);
                SendMessageW(hwnd,WM_KEYDOWN,VK_F4,0);app->check(app->audio.active()&&app->audio.pcm_hash()==pcm);
                // Next iteration switches while active, without confirm.
            }
            app->check(routed_pcm_hashes.size()==15);
            app->check(app->audio.effect(2));
            // Native Music Room confirm restarts even the same track; cursor
            // movement and exiting retain the existing song/stream.
            app->menu.music_selected=3;app->menu.update(0);SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);app->check(app->playing_track==3&&app->menu.music_comment==3);const auto room_hash=app->audio.song_hash();
            app->menu.update(0);SendMessageW(hwnd,WM_KEYDOWN,VK_DOWN,0);app->check(app->audio.song_hash()==room_hash&&app->menu.music_comment==3);
            app->menu.music_selected=3;app->menu.update(0);SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);app->check(app->playing_track==3&&app->audio.submitted()==3840);
            app->menu.update(0);SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);app->check(!app->menu.music_room&&app->playing_track==3&&app->audio.active());
            app->menu.selected=3;app->menu.update(0);option_key(VK_RETURN);option_key(VK_DOWN);
            app->check(app->menu.option()==Option::Music);
            option_key(VK_RIGHT);app->check(app->menu.music==2&&app->midi_mode&&app->playing_track==3);
            option_key(VK_RIGHT);app->check(app->menu.music==0&&app->playing_track==-1&&app->audio.active());
            option_key(VK_RIGHT);app->check(app->menu.music==1&&!app->midi_mode&&app->playing_track==3);
            option_key(VK_ESCAPE);app->check(!app->menu.options&&app->playing_track==3);
            app->menu.selected=4;app->menu.update(0);SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);
            for(unsigned id=1;id<=18;++id)app->check(app->audio.effect(id));
            app->check(app->audio.effect_calls()>=18);
            app->menu.music_selected=16;SendMessageW(hwnd,WM_KEYDOWN,VK_F4,0);app->check(!app->audio.active());
            SendMessageW(hwnd,WM_KEYDOWN,VK_F5,0);app->check(app->midi_mode&&app->audio.active());
            std::set<std::uint32_t> midi_hashes;
            for(int track=0;track<15;++track){
                app->menu.music_selected=track;app->menu.music_comment=0;
                SendMessageW(hwnd,WM_KEYDOWN,VK_F4,0);
                app->check(app->audio.active()&&app->playing_track==track&&app->midi_mode);
                std::uint32_t hash=2166136261u;for(auto byte:app->midi_songs[track]){hash^=std::to_integer<std::uint8_t>(byte);hash*=16777619u;}
                app->check(app->audio.song_hash()==hash);midi_hashes.insert(app->audio.pcm_hash());
            }
            app->check(midi_hashes.size()==15);app->check(app->audio.effect(9));
            SendMessageW(hwnd,WM_KEYDOWN,VK_F5,0);app->check(!app->midi_mode&&app->audio.active()&&app->playing_track==14);
            SendMessageW(hwnd,WM_KEYDOWN,VK_F5,0);app->check(app->midi_mode&&app->audio.active()&&app->playing_track==14);
            UpdateWindow(hwnd);
            SendMessageW(hwnd,WM_KEYUP,VK_RETURN,0);SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);app->check(!app->menu.music_room&&app->menu.selected==4);app->check(app->audio.active());
            UpdateWindow(hwnd);
            // Physical message edges are retained independently of async polling.
            app->menu.autofire=false;launch_stage(*app,0);app->focused=true;
            app->check(app->stage_entry_release&&!app->z_input.tick(false));
            app->stage_entry_release=false; // Simulate the release poll before sending new physical edges.
            app->z_input.event(false,false);
            SendMessageW(hwnd,WM_KEYDOWN,'Z',0);SendMessageW(hwnd,WM_KEYUP,'Z',0);app->check(app->z_input.tick(false));app->check(!app->z_input.tick(false));
            app->menu.autofire=true;app->z_input.event(true,true);app->check(app->z_input.tick(true));SendMessageW(hwnd,WM_KEYUP,'Z',0);app->check(!app->z_input.tick(true)&&app->z_input.edges.empty());
            app->z_input.event(true,true);SendMessageW(hwnd,WM_KILLFOCUS,0,0);app->check(!app->z_input.tick(true));app->menu.autofire=false;app->stage_scene.reset();
            for(int stage=0;stage<6;++stage){
                try{launch_stage(*app,stage);app->check(app->stage_scene.has_value());app->check(app->stage_scene->script.complete()==(stage!=3));UpdateWindow(hwnd);for(unsigned i=0;i<10;++i)app->stage_scene->tick(soew::Up);app->check(app->stage_scene->ticks==10);app->stage_scene.reset();}catch(const std::exception &error){std::cerr<<"scene regression "<<stage<<": "<<error.what()<<'\n';app->check(false);}
            }
            // Repeated unchanged stage paints must preserve full pixels and
            // simulation state. Repainting must not advance the logic clock.
            const auto smoke_repaint=[&]{
                const auto before=app->paints;
                InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);
                // An occluded smoke-test window may not get an update region.
                // Exercise the same compositor even in that case.
                if(app->paints==before)SendMessageW(hwnd,WM_PAINT,0,0);
                return app->paints>before;
            };
            launch_stage(*app,0);std::vector<std::uint32_t> expected_stage;
            for(unsigned i=0;i<80;++i){const bool painted=smoke_repaint();if(i==0)expected_stage=app->composed.pixels;app->check(painted&&app->composed.pixels==expected_stage);app->check(app->stage_scene->ticks==0);}
            for(unsigned i=0;i<40;++i)app->stage_scene->tick(soew::Shot);
            app->check(app->stage_scene->shots.fired==7);app->check(app->stage_scene->ticks==40);
            app->menu.hitboxes=soew::HitboxMode::All;app->stage_scene->set_hitbox_mode(app->menu.hitboxes);
            app->stage_scene->tick(0);app->check(smoke_repaint());
            const auto overlay_pixels=app->composed.pixels;const auto overlay_tick=app->stage_scene->ticks;
            app->check(smoke_repaint()&&app->composed.pixels==overlay_pixels&&app->stage_scene->ticks==overlay_tick);
            app->menu.hitboxes=soew::HitboxMode::Off;app->stage_scene->set_hitbox_mode(app->menu.hitboxes);
            app->check(smoke_repaint()&&app->composed.pixels!=overlay_pixels);
            // Keep subsequent historical checks on their original frame schedule.
            launch_stage(*app,0);for(unsigned i=0;i<40;++i)app->stage_scene->tick(soew::Shot);
            InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);
            for(unsigned shot_type=0;shot_type<3;++shot_type){app->stage_scene->player.shot=int(shot_type);for(unsigned level=0;level<10;++level){constexpr unsigned power[]={1,4,8,16,24,32,40,52,64,80};app->stage_scene->pickups.power=power[level];app->stage_scene->tick(soew::Shot);InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);app->check(!app->stage_scene->weapon_blocked);}}
            app->stage_scene->pickups.power=1;app->stage_scene->life.register_hit();for(unsigned i=0;i<68;++i)app->stage_scene->tick(0);
            app->stage_scene->enable_bombing();app->stage_scene->life.bombs=1;app->stage_scene->bomb.stage_used=0;
            app->stage_scene->tick(soew::Bomb);app->check(app->stage_scene->bomb.active&&app->stage_scene->life.bombs==0&&app->stage_scene->life.bomb_invincible);app->stage_scene->tick(soew::Bomb);app->check(app->stage_scene->bomb.stage_used==1);
            for(unsigned i=0;i<210&&app->stage_scene->bomb.active;++i){app->stage_scene->tick(0);InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);}
            app->check(!app->stage_scene->bomb.active&&!app->stage_scene->life.bomb_invincible&&app->stage_scene->life.invincibility>0);
            app->check(app->stage_scene->life.stage_misses==1);app->check(!app->stage_scene->life.miss_active);app->check(unsigned(app->stage_scene->life.lives)+1==unsigned(app->menu.lives));
            app->stage_scene->life.lives=0;app->stage_scene->life.invincibility=0;app->stage_scene->life.register_hit();for(unsigned i=0;i<24;++i)app->stage_scene->tick(0);app->check(app->stage_scene->life.game_over);const auto terminal_tick=app->stage_scene->ticks;app->stage_scene->tick(soew::Right);app->check(app->stage_scene->ticks==terminal_tick);
            InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);
            // Exercise normal map end and all16 dialogue boxes through actual
            // window paints, without changing the live game entry or resources.
            const auto bgm_before=app->gameplay_audio_starts;
            launch_stage(*app,0);app->check(app->audio.active()&&app->playing_track==1&&app->gameplay_audio_starts==bgm_before+1);
            const auto song_begin=app->audio.song_hash();for(unsigned i=0;i<8;++i)sync_gameplay_bgm(*app,true);app->check(app->gameplay_audio_starts==bgm_before+1);
            SendMessageW(hwnd,WM_KEYDOWN,'P',0);app->check(app->audio.paused());const auto submitted=app->audio.submitted();app->check(app->audio.pump()&&app->audio.submitted()==submitted);
            SendMessageW(hwnd,WM_KEYDOWN,'P',0);app->check(!app->audio.paused());sync_gameplay_bgm(*app,false);app->check(app->audio.paused());sync_gameplay_bgm(*app,true);app->check(!app->audio.paused());
            for(unsigned i=0;i<10000&&!app->stage_scene->dialogue.active();++i){app->stage_scene->life.invincibility=200;app->stage_scene->tick(0);}
            app->check(app->stage_scene->dialogue.active()&&!app->stage_scene->rika_enabled);
            sync_gameplay_bgm(*app,true);app->check(app->audio.active()&&app->playing_track==6&&app->audio.song_hash()!=song_begin&&app->gameplay_audio_starts==bgm_before+2);
            for(unsigned box=0;box<16;++box){while(app->stage_scene->dialogue.phase==soew::StageDialogue::Phase::SlideIn||app->stage_scene->dialogue.phase==soew::StageDialogue::Phase::Text)app->stage_scene->tick(soew::Shot,true);InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);app->check(app->stage_scene->dialogue.current==box);for(unsigned i=0;i<4;++i)app->stage_scene->tick(0,false);for(unsigned i=0;i<2;++i)app->stage_scene->tick(soew::OK,true);}
            for(unsigned i=0;i<24;++i)app->stage_scene->tick(0,false);
            app->check(app->stage_scene->normal_rika_handoff&&app->stage_scene->rika_stage_frame==0);
            sync_gameplay_bgm(*app,true);app->check(app->playing_track==6&&app->gameplay_audio_starts==bgm_before+2);
            for(unsigned i=0;i<100;++i){app->stage_scene->life.invincibility=200;app->stage_scene->tick(0);}
            InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);app->check(app->stage_scene->rika_stage_frame==100);
            app->stage_scene->rika.done=true;app->stage_scene->life.invincibility=0;app->stage_scene->tick(0);app->check(app->stage_scene->dialogue.postboss);
            for(unsigned box=16;box<24;++box){while(app->stage_scene->dialogue.phase==soew::StageDialogue::Phase::SlideIn||app->stage_scene->dialogue.phase==soew::StageDialogue::Phase::Text)app->stage_scene->tick(soew::Shot,true);InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);app->check(app->stage_scene->dialogue.current==box);for(unsigned i=0;i<4;++i)app->stage_scene->tick(0,false);for(unsigned i=0;i<2;++i)app->stage_scene->tick(soew::OK,true);}
            for(unsigned ack=0;ack<2;++ack){InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);if(ack==0&&!app->evidence_dir.empty()){Frame proof{640,400,std::vector<std::uint32_t>(640*400)};app->stage_scene->render(proof.pixels);compose_transition(proof,*app->stage_scene,app->font);dump(proof,app->evidence_dir/"stage1-bonus-proof.bmp");}for(unsigned i=0;i<4;++i)app->stage_scene->tick(0,false);for(unsigned i=0;i<2;++i)app->stage_scene->tick(soew::OK,true);}
            for(unsigned i=0;i<142;++i){app->stage_scene->tick(0);if(i%2==0){InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);}}
            app->check(app->stage_scene->transition.phase==soew::StageTransition::Phase::Ready);apply_next_stage(*app);app->check(app->stage_scene->stage==1&&app->playing_track==2);
            for(unsigned i=0;i<42;++i){app->stage_scene->tick(0);InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);}app->stage_scene->tick(0);app->check(app->stage_scene->ticks==1);InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);if(!app->evidence_dir.empty()){Frame proof{640,400,std::vector<std::uint32_t>(640*400)};app->stage_scene->render(proof.pixels);compose_transition(proof,*app->stage_scene,app->font);dump(proof,app->evidence_dir/"stage2-entry-proof.bmp");}
            SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);app->check(app->run_pause_menu&&app->stage_scene->paused&&app->audio.paused());
            SendMessageW(hwnd,WM_KEYDOWN,'R',1LL<<30);app->check(app->stage_scene->stage==1);
            SendMessageW(hwnd,WM_KEYDOWN,'R',0);app->check(app->stage_scene->stage==0&&app->stage_scene->ticks==0&&!app->run_pause_menu&&app->stage_entry_release);
            SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);SendMessageW(hwnd,WM_KEYDOWN,'Q',0);
            app->check(!app->stage_scene&&!app->run_pause_menu&&app->playing_track==0);
            // Exercise Meira dialogue/BGM through the same host routing.
            launch_stage(*app,1);app->stage_scene->runtime.scroll.done=true;app->stage_scene->scroll.done=true;app->stage_scene->tick(0);
            for(unsigned box=0;box<24;++box){while(app->stage_scene->dialogue.phase==soew::StageDialogue::Phase::SlideIn||app->stage_scene->dialogue.phase==soew::StageDialogue::Phase::Text||app->stage_scene->dialogue.phase==soew::StageDialogue::Phase::IntroAppearance){app->stage_scene->tick(soew::Shot,true);sync_gameplay_bgm(*app,true);}InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);app->check(app->stage_scene->dialogue.current==box);for(unsigned i=0;i<4;++i)app->stage_scene->tick(0,false);for(unsigned i=0;i<2;++i)app->stage_scene->tick(soew::OK,true);}
            for(unsigned i=0;i<24;++i)app->stage_scene->tick(0);
            sync_gameplay_bgm(*app,true);app->check(app->stage_scene->meira_enabled&&app->playing_track==7);
            for(unsigned i=0;i<500;++i){app->stage_scene->life.invincibility=200;app->stage_scene->tick(0);if(i%16==0){InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);}}
            if(!app->evidence_dir.empty()){Frame proof{640,400,std::vector<std::uint32_t>(640*400)};app->stage_scene->render(proof.pixels);dump(proof,app->evidence_dir/"meira-battle.bmp");}
            SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);SendMessageW(hwnd,WM_KEYDOWN,'Q',0);
            // Also bind both FM songs through the actual stage launch path.
            app->menu.music=1;app->midi_mode=false;launch_stage(*app,0);app->check(app->audio.active()&&app->playing_track==1&&!app->midi_mode);const auto fm_stage_hash=app->audio.song_hash();
            app->stage_scene->preboss_started=true;sync_gameplay_bgm(*app,true);app->check(app->audio.active()&&app->playing_track==6&&app->audio.song_hash()!=fm_stage_hash);
            app->stage_scene->life.game_over=true;sync_gameplay_bgm(*app,true);app->check(app->audio.paused());
            app->stage_scene->life.game_over=false;sync_gameplay_bgm(*app,true);app->check(!app->audio.paused());
            app->stage_scene->rika_enabled=true;app->stage_scene->rika.done=true;sync_gameplay_bgm(*app,true);app->check(!app->audio.paused());
            SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);SendMessageW(hwnd,WM_KEYDOWN,'Q',0);app->check(!app->stage_scene&&app->playing_track==0);
            // The standalone compatibility launch is opt-in and isolated from normal launch.
            app->menu.music=1;launch_stage(*app,3,true);
            app->check(app->stage_scene->script.stage4_compatibility&&!app->stage_scene->script.complete()&&app->stage_scene->transitions_enabled);
            for(unsigned i=0;i<10000&&!app->stage_scene->dialogue.active()&&!app->stage_scene->runtime.blocked;++i){
                app->stage_scene->life.invincibility=200;app->stage_scene->tick(0);
            }
            app->check(app->stage_scene->runtime.scroll.done&&app->stage_scene->dialogue.active()&&!app->stage_scene->runtime.blocked);
            InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);
            SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);SendMessageW(hwnd,WM_KEYDOWN,'Q',0);
            app->check(!app->stage_scene&&app->loaded_track==0);
            // Silent device smoke: verify both Stage 4 tracks through each host audio mode.
            // The scene test independently verifies the line at which marisa_music is set.
            for(int mode:{1,2,0}){
                app->menu.music=mode;launch_stage(*app,3);
                app->check(app->audio.active()&&app->loaded_track==4&&app->playing_track==(mode==0?-1:4)&&app->midi_mode==(mode==2));
                const auto stage_hash=app->audio.song_hash();
                app->stage_scene->marisa_music=true;sync_gameplay_bgm(*app,true);
                app->check(app->audio.active()&&app->loaded_track==9&&app->playing_track==(mode==0?-1:9)&&app->midi_mode==(mode==2));
                if(mode)app->check(app->audio.song_hash()!=stage_hash);
                SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);SendMessageW(hwnd,WM_KEYDOWN,'Q',0);
                app->check(!app->stage_scene&&app->loaded_track==0&&app->playing_track==(mode==0?-1:0));
            }
            // Host rendering/audio check, independent of the input-driven Stage 5 scene test.
            for(unsigned used:{0u,1u}){
                app->menu.music=used?2:1;
                if(!used){
                    // Exercise the same Stage 4 settlement handoff as the mainline candidate.
                    launch_stage(*app,3,true);
                    auto &fourth=*app->stage_scene;
                    for(unsigned i=0;i<45000&&fourth.transition.phase!=soew::StageTransition::Phase::Ready;++i){
                        fourth.life.invincibility=200;
                        const auto phase=fourth.dialogue.phase;
                        const bool key=fourth.dialogue.active()?(phase==soew::StageDialogue::Phase::Text||
                            (phase==soew::StageDialogue::Phase::KeyDelay&&fourth.dialogue.key_delay.waiting_press)):
                            fourth.transition.gate.waiting_press;
                        fourth.tick(fourth.dialogue.active()&&key?soew::Shot:0,key);
                        if(fourth.runtime.blocked||fourth.weapon_blocked)break;
                    }
                    if(fourth.transition.phase!=soew::StageTransition::Phase::Ready||!fourth.marisa.cleared)
                        throw std::runtime_error("Stage 4 smoke did not reach settlement");
                    app->stage5_mainline=true;apply_next_stage(*app);app->stage5_mainline=false;
                }else{
                    app->stage5_trial=true;launch_stage(*app,4);app->stage5_trial=false;
                }
                if(!app->stage_scene||app->stage_scene->stage!=4||!app->stage_scene->stage5_preview)
                    throw std::runtime_error("Stage 5 smoke handoff failed");
                app->check(app->playing_track==5);
                auto &route=*app->stage_scene;
                if(used){
                    // Exercise the normal Continue gate with an isolated Game Over fixture.
                    for(unsigned credit=1;credit<=3;++credit){
                        route.life.game_over=true;route.tick(0);route.tick(0);route.tick(soew::OK,true);
                        app->check(route.continues_used==credit&&!route.life.game_over&&route.score_core.score==0);
                        app->check(smoke_repaint());
                        Frame expected{640,400,std::vector<std::uint32_t>(640*400)};
                        draw_glyph(expected.pixels,app->font,soew::original_hud::digit_zero+credit,70*8,6*16,0xffffffffu);
                        for(int y=96;y<112;++y)
                            for(int x=560;x<576;++x)
                                app->check((app->composed.pixels[y*640+x]&0xffffff)==(expected.pixels[y*640+x]&0xffffff));
                    }
                }
                bool saw_mima_track=false,saw_intro_mask=false,saw_winged_mask=false;
                for(unsigned i=0;i<130000&&!route.stage5_result;++i){
                    route.life.invincibility=200;
                    const auto phase=route.dialogue.phase;
                    const bool key=phase==soew::StageDialogue::Phase::Text||
                        (phase==soew::StageDialogue::Phase::KeyDelay&&route.dialogue.key_delay.waiting_press);
                    const int dx=route.mima.left+56-route.player.x;
                    const std::uint16_t move=dx>4?soew::Right:dx<-4?soew::Left:0;
                    const auto input=route.dialogue.active()?std::uint16_t(key?soew::Shot:0):
                        std::uint16_t(route.mima_enabled?(soew::Shot|move|(route.player.y>256?soew::Up:0)):0);
                    route.tick(input,key);
                    if(route.dialogue.phase==soew::StageDialogue::Phase::IntroAppearance){
                        const auto flash=route.dialogue.current==soew::StageDialogue::stage5_intro_end&&route.appearance_frame==90;
                        const auto winged=route.dialogue.current==soew::StageDialogue::stage5_winged&&route.appearance_frame==18;
                        if((flash&&!saw_intro_mask)||(winged&&!saw_winged_mask)){
                            app->check(smoke_repaint());
                            const auto &pixels=app->composed.pixels;
                            const auto black=[](std::uint32_t p){return !(p&0x00ffffffu);};
                            const auto at=[&](int x,int y){return pixels[y*640+x];};
                            app->check(black(at(31,200))&&black(at(416,200))&&black(at(447,200))&&black(at(576,200))&&black(at(639,200)));
                            app->check(black(at(100,15))&&black(at(100,384)));
                            unsigned visible_pixels=0;
                            for(int y=16;y<320;++y)for(int x=32;x<416;++x)visible_pixels+=!black(at(x,y));
                            app->check(visible_pixels>1000); // Reduced may leave the far corner black.
                            saw_intro_mask|=flash;saw_winged_mask|=winged;
                        }
                    }
                    if(route.runtime.blocked||route.weapon_blocked||route.mima.blocked_reason())break;
                    if(route.mima_music&&!saw_mima_track){sync_gameplay_bgm(*app,true);saw_mima_track=app->playing_track==10;}
                    if(i%512==0){InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);}
                }
                app->check(route.runtime.scroll.done&&saw_mima_track&&route.stage5_result.has_value());
                app->check(saw_intro_mask&&saw_winged_mask);
                if(!route.stage5_result)throw std::runtime_error("Stage 5 smoke did not reach ending");
                start_stage5_ending(*app);
                app->check(!app->stage_scene&&app->ending_player->script().branch==(used?soew::EndingBranch::Bad:soew::EndingBranch::Good));
                bool saw_story=false,saw_credits=false,saw_staff_hint=false,staff_boundary=false;
                for(unsigned i=0;i<30000&&!app->ending_player->finished();++i){
                    const bool gate=(i%16)>=8;
                    const bool was_staff=app->ending_player->staff_playing();
                    const bool boundary=app->ending_player->advance_display_frame({true,gate,std::nullopt},true,
                        [&](const auto &step){app->ending_surface->apply(step,app->ending_player->script().verdict);});
                    const bool staff_finished=was_staff&&boundary;
                    if(app->playing_track==12){
                        if((app->ending_player->staff_playing()&&!saw_staff_hint)||staff_finished)
                            app->check(app->midi_mode==(used!=0)&&app->audio.active()&&app->audio.requested_measure()==0&&app->audio.positioned_ticks()==0);
                        if(app->ending_player->staff_playing()&&!saw_staff_hint){
                            std::vector<std::uint32_t> pixels(640*400);
                            app->ending_surface->render(pixels);
                            app->check(smoke_repaint()&&app->composed.pixels!=pixels);
                            saw_staff_hint=true;
                        }
                        if(staff_finished){
                            std::vector<std::uint32_t> pixels(640*400);
                            app->ending_surface->render(pixels);
                            app->check(smoke_repaint()&&app->composed.pixels==pixels&&!staff_boundary);
                            staff_boundary=true;
                        }
                    }
                    saw_story|=app->playing_track==11;saw_credits|=app->playing_track==12;
                    if(i%512==0){InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);}
                }
                app->check(app->ending_player->finished()&&saw_story&&saw_credits&&saw_staff_hint&&staff_boundary);
                return_to_title(*app);app->check(!app->ending_player&&!app->ending_surface&&app->playing_track==0);
            }
            // A silent Story replay accelerates the ending without consuming replay ticks.
            {
                app->menu.music=0;app->stage5_trial=true;launch_stage(*app,4);app->stage5_trial=false;
                app->replay_playback.emplace();app->replay_cursor=123;
                start_stage5_ending(*app);
                bool staff_boundary=false;
                for(unsigned i=0;i<30000&&!app->ending_player->finished();++i){
                    staff_boundary|=app->ending_player->advance_replay_frame(true,std::nullopt,
                        [&](const auto &step){app->ending_surface->apply(step,app->ending_player->script().verdict);});
                }
                app->check(app->ending_player->finished()&&staff_boundary&&app->loaded_track==12&&app->playing_track==-1&&
                    !app->midi_mode&&app->audio.requested_measure()==0&&app->audio.positioned_ticks()==0&&
                    app->replay_cursor==123&&app->score_review==App::ScoreReview::None&&!app->pending_score);
                return_to_title(*app);
            }
            // The real title gate remains closed until all three legacy/native flags are present.
            {
                const auto saved_scores=app->scores;
                const auto saved_menu=app->menu;
                app->extra_candidate=true;app->scores=soew::Scores{};refresh_extra_unlock(*app);
                app->menu.selected=1;app->menu.update(0);SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);
                app->check(!app->stage_scene&&!app->menu.shot_screen);
                app->scores->at(0).cleared=318;app->scores->at(1).cleared=118;app->scores->at(2).cleared=218;
                refresh_extra_unlock(*app);
                app->menu.selected=1;app->menu.update(0);SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);
                app->check(app->menu.shot_screen&&app->menu.extra_mode);
                app->menu.update(0);SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);
                app->check(app->stage_scene&&app->stage_scene->stage==5&&app->stage_scene->extra_road_enabled);
                return_to_title(*app);app->extra_candidate=false;app->menu=saved_menu;app->scores=saved_scores;
            }
            for(int mode:{1,2,0,-1}){
                const bool win=mode>=0;
                app->menu.music=win?mode:2;app->extra_trial=true;app->extra_shot=1;launch_stage(*app,5);
                auto &route=*app->stage_scene;
                app->check(route.rank==4&&route.life.lives==2&&route.life.bombs==1&&app->loaded_track==13&&app->playing_track==(mode==0?-1:13));
                bool cue=false;
                if(!win){route.life.lives=0;route.life.register_hit();}
                for(unsigned i=0;i<60000&&!route.extra_settlement.terminal();++i){
                    if(win)route.life.invincibility=200;
                    const auto phase=route.dialogue.phase;
                    const bool key=route.extra_settlement.showing_bonus()||!win?route.extra_settlement.gate.waiting_press:
                        phase==soew::StageDialogue::Phase::Text||(phase==soew::StageDialogue::Phase::KeyDelay&&route.dialogue.key_delay.waiting_press);
                    std::uint16_t input=route.dialogue.active()&&key?soew::Shot:0;
                    if(win&&route.sigma_enabled&&!route.dialogue.active()&&!route.extra_settlement.showing_bonus()){
                        const int dx=route.sigma.left[route.runtime.page^1]+44-route.player.x;
                        input=soew::Shot|(dx>4?soew::Right:dx<-4?soew::Left:0)|(route.player.y>230?soew::Up:0);
                    }
                    route.tick(input,key);
                    if(route.runtime.blocked||route.weapon_blocked||route.sigma.blocked)break;
                    if(route.sigma_music&&!cue){sync_gameplay_bgm(*app,true);cue=app->loaded_track==14&&app->playing_track==(mode==0?-1:14);}
                    if(i%512==0){InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);}
                }
                if(!route.extra_settlement.terminal())throw std::runtime_error("EX smoke did not reach its result");
                app->check(route.extra_settlement.phase==(win?soew::ExtraSettlement::Phase::Clear:soew::ExtraSettlement::Phase::Lost));
                app->check(!route.continue_prompt()&&!route.continues_used&&(!win||(cue&&route.extra_midboss.finished&&route.sigma.done)));
                start_stage5_ending(*app);
                bool extra_card=false;
                for(unsigned i=0;i<3000&&!app->ending_player->finished();++i){
                    app->ending_player->tick({true,i%16>=8,std::nullopt},[&](const auto &step){
                        extra_card|=step.event.asset=="EXTRA.PI";
                        app->ending_surface->apply(step,app->ending_player->script().verdict);
                    });
                    if(i%32==0){InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);}
                }
                app->check(app->ending_player->finished()&&extra_card==win&&app->score_review==App::ScoreReview::Terminal&&app->review_rank==4&&!app->pending_score);
                app->check(!app->native_scores&&!app->settings_enabled&&!app->practice_store);
                InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);
                app->score_review_armed=true;SendMessageW(hwnd,WM_KEYDOWN,win?VK_RETURN:VK_ESCAPE,0);
                app->check(!app->ending_player&&!app->pending_score&&app->score_review==App::ScoreReview::None&&app->loaded_track==0&&app->playing_track==(mode==0?-1:0));
                app->extra_trial=false;
            }
            app->menu.music=1;
            app->menu.shot_screen=false;app->menu.music_room=true;app->menu.options=false;
            for(unsigned i=0;i<40;++i){app->menu.update(0);SendMessageW(hwnd,WM_KEYDOWN,i%2?VK_UP:VK_DOWN,0);UpdateWindow(hwnd);app->check(app->composed.pixels.size()==640*400);SendMessageW(hwnd,WM_KEYUP,i%2?VK_UP:VK_DOWN,0);}
            app->menu.music_room=false;app->menu.options=false;app->menu.selected=Menu::practice_entry;app->menu.allowed=true;
            SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);app->check(app->menu.practice_shot_select()&&!app->practice_visible);
            SendMessageW(hwnd,WM_KEYUP,VK_RETURN,0);SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);
            app->check(app->practice_visible&&!app->menu.shot_screen&&!app->stage_scene);
            InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);
            if(!app->evidence_dir.empty())dump(practice_frame(*app),app->evidence_dir/"practice-menu.bmp");
            app->practice_menu.spec=soew::PracticeSpec{};app->practice_menu.spec.dynamic_rank=-6;begin_practice(*app,app->practice_menu.spec);for(unsigned step=0;step<250&&app->practice_builder;++step)advance_practice(*app);app->check(app->stage_scene&&app->practice_session&&app->stage_scene->meira_enabled&&app->playing_track==7);InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);
            app->check(app->stage_scene->life.playperf==app->practice_session->recipe.dynamic_rank&&app->stage_scene->bullet_core.playperf==app->practice_session->recipe.dynamic_rank);
            app->check(app->stage_scene->ticks==0);
            const auto dump_practice_info=[&](bool details,const char* filename){
                if(app->evidence_dir.empty())return;
                Frame proof{640,400,std::vector<std::uint32_t>(640*400)};
                app->stage_scene->render(proof.pixels);
                draw_debug_info(proof,*app->stage_scene,app->practice_session,details,app->menu.language);
                dump(proof,app->evidence_dir/filename);
            };
            app->menu.show_more_info=true;InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);app->check(app->composed.w==640);dump_practice_info(true,"hud-more-info.bmp");
            app->menu.show_more_info=false;InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);app->check(app->composed.w==640);dump_practice_info(false,"hud-practice-boss-only.bmp");
            const auto practice_tick=app->stage_scene->ticks;SendMessageW(hwnd,WM_KEYDOWN,'R',0);app->check(app->practice_builder.has_value());for(unsigned step=0;step<250&&app->practice_builder;++step)advance_practice(*app);app->check(app->stage_scene->ticks==practice_tick);
            SendMessageW(hwnd,WM_KEYUP,'R',0);SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);app->check(app->practice_escape&&app->stage_scene->paused);SendMessageW(hwnd,WM_KEYUP,VK_ESCAPE,0);SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);app->check(!app->practice_escape&&!app->stage_scene->paused);
            app->stage_scene->meira.done=true;app->practice_session->tick(*app->stage_scene,0);app->check(app->practice_session->result()==soew::PracticeSession::Result::Success&&!app->stage_scene->dialogue.postboss);leave_practice(*app,false);app->check(app->practice_visible&&!app->stage_scene);
            auto random_recipe=app->practice_menu.spec;random_recipe.seed_mode=soew::PracticeSeedMode::Random;
            begin_practice(*app,random_recipe);for(unsigned step=0;step<250&&app->practice_builder;++step)advance_practice(*app);
            if(!app->practice_session)throw std::runtime_error("Random Practice failed to launch");
            const auto random_seed=app->practice_session->seed();
            SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);SendMessageW(hwnd,WM_KEYUP,VK_ESCAPE,0);
            SendMessageW(hwnd,WM_KEYDOWN,'R',0);SendMessageW(hwnd,WM_KEYUP,'R',0);
            for(unsigned step=0;step<250&&app->practice_builder;++step)advance_practice(*app);
            app->check(app->practice_session&&app->practice_session->recipe==random_recipe&&((app->practice_session->seed()^random_seed)&0x00ffffffu)!=0);
            leave_practice(*app,false);
            begin_practice(*app,app->practice_menu.spec);SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);app->check(!app->practice_builder&&!app->stage_scene&&!app->practice_session&&app->practice_visible);
            app->practice_menu.allowed=false;SendMessageW(hwnd,WM_KEYDOWN,'A',0);app->check(!app->practice_menu.allowed);
            app->practice_menu.allowed=true;SendMessageW(hwnd,WM_KILLFOCUS,0,0);app->check(!app->practice_menu.allowed);SendMessageW(hwnd,WM_SETFOCUS,0,0);app->check(!app->practice_menu.allowed);
            auto bad=app->practice_menu.spec;bad.stage=8;begin_practice(*app,bad);advance_practice(*app);app->check(app->practice_visible&&!app->stage_scene&&!app->practice_session&&!app->practice_menu.warning.empty());app->practice_visible=false;
            if(!app->evidence_dir.empty()){
                const auto replay_dir=app->evidence_dir/"rep";
                app->replay_dir=replay_dir;launch_stage(*app,0);
                for(unsigned i=0;i<36;++i){const std::uint16_t input=i<18?soew::Left:soew::Right;
                    const auto step=app->replay_session->tick(*app->stage_scene,soew::normalize_replay_tick(input));
                    if(!step.consumed_tick||!app->recorder->record(step.event))throw std::runtime_error("Replay fixture input was not recorded");
                }
                const auto expected=soew::replay_state_digest(*app->stage_scene);
                const auto tap=[&](WPARAM key){SendMessageW(hwnd,WM_KEYDOWN,key,0);SendMessageW(hwnd,WM_KEYUP,key,0);};
                tap(VK_ESCAPE);tap(VK_DOWN);tap(VK_DOWN);
                app->check(app->run_pause_menu&&app->pause_choice==2);
                tap(VK_RETURN);
                if(app->replay_menu.screen()!=soew::ReplayMenuScreen::Name)throw std::runtime_error("Replay name screen did not open");
                compose_replay_menu(*app);dump(app->composed,app->evidence_dir/"replay-name.bmp");
                tap(VK_LEFT);tap(VK_UP);tap(VK_RETURN); // END on the character grid
                if(app->replay_menu.screen()!=soew::ReplayMenuScreen::SaveSlots)throw std::runtime_error("Replay slot screen did not open");
                tap(VK_RETURN);app->check(!app->stage_scene&&!app->recorder);
                const auto file=soew::ReplaySlotStore(replay_dir).path(0);
                if(!fs::is_regular_file(file))throw std::runtime_error("Replay was not saved");
                const auto title_song=app->audio.song_hash(),title_pcm=app->audio.pcm_hash();
                const auto title_samples=app->audio.submitted();
                const auto check_replay_audio=[&]{
                    const auto before=app->audio.submitted();
                    const auto begin=host_ms();
                    app->timed_test=true; // Exercise the real timer without depending on window activation.
                    while(app->audio.active()&&app->audio.submitted()==before&&host_ms()-begin<1000){
                        if(WaitForSingleObject(app->audio.event(),20)==WAIT_FAILED)break;
                        SendMessageW(hwnd,WM_TIMER,2,0);
                    }
                    app->timed_test=false;
                    app->check(app->audio.active()&&!app->audio.paused()&&app->playing_track==0&&
                        app->audio.song_hash()==title_song&&app->audio.submitted()>before);
                };
                open_replay_browser(*app);app->replay_menu.update(0,app->replay_catalog);
                app->check(app->audio.submitted()==title_samples&&app->audio.pcm_hash()==title_pcm);
                check_replay_audio();
                compose_replay_menu(*app);dump(app->composed,app->evidence_dir/"replay-browser.bmp");
                const auto browse_samples=app->audio.submitted();
                tap(VK_RETURN);app->check(app->replay_menu.screen()==soew::ReplayMenuScreen::Details);
                app->check(app->audio.submitted()==browse_samples);
                check_replay_audio();
                compose_replay_menu(*app);dump(app->composed,app->evidence_dir/"replay-details.bmp");
                tap(VK_RETURN);app->check(app->stage_scene&&app->replay_playback&&!app->recorder);
                if(!app->stage_scene||!app->replay_playback)throw std::runtime_error("Replay did not start");
                soew::ReplayStep step;
                for(unsigned i=0;i<40&&step.status==soew::ReplayStepStatus::Running;++i)
                    step=app->replay_session->step_playback(*app->stage_scene,*app->replay_playback,app->replay_cursor);
                app->check(step.status==soew::ReplayStepStatus::Finished&&app->stage_scene->ticks==36&&soew::replay_state_digest(*app->stage_scene)==expected);
                exit_replay_playback(*app,app->tr(L"リプレイが終了しました",L"Replay finished"));app->check(app->replay_menu.active());
                check_replay_audio();
                const auto return_samples=app->audio.submitted();
                app->replay_menu.update(0,app->replay_catalog);
                tap(VK_ESCAPE);app->check(!app->replay_menu.active()&&app->audio.submitted()==return_samples);
            }
            DestroyWindow(hwnd);
        }
#endif
