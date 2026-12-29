        if(w==3&&app->async_practice_test){
            const auto now=host_ms();
            auto fail=[&](const char *reason){std::cerr<<"async_practice_failure="<<reason<<" step="<<app->async_practice_step<<" elapsed_ms="<<now-app->async_practice_started<<'\n';app->failed=true;DestroyWindow(hwnd);};
            if(now-app->async_practice_started>120000){fail("timeout");return 0;}
            if(app->retry_probe.mode>=0){app->retry_probe.step(hwnd,*app);return 0;}
            auto start=[&](int music){app->menu.music=music;app->practice_visible=true;app->practice_panel.open(app->practice_menu,soew::PracticePanel::Page::Setup);app->practice_menu.allowed=true;app->async_practice_phase_started=now;SendMessageW(hwnd,WM_KEYDOWN,VK_RETURN,0);SendMessageW(hwnd,WM_KEYUP,VK_RETURN,0);};
            auto log=[&](const char *label){std::cout<<"async_practice="<<label<<" elapsed_ms="<<now-app->async_practice_phase_started<<" total_ms="<<now-app->async_practice_started<<'\n';};
            switch(app->async_practice_step){
            case 0:
                app->menu.reduced=true;
                app->practice_menu.spec=soew::PracticeSpec{};app->practice_menu.spec.stage=1;app->practice_menu.spec.section=soew::PracticeSection::Chapter;app->practice_menu.spec.chapter_id=50;
                if(!soew::validate_practice(app->practice_menu.spec,app->practice_menu.capabilities).empty()){fail("invalid chapter 50");break;}
                start(1);if(!app->practice_load){fail("scene future not started");break;}SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);if(!app->practice_load_cancelled){fail("scene cancellation not recorded");break;}log("scene_cancel_requested");app->async_practice_step=1;break;
            case 1:
                if(app->practice_load||app->practice_audio_load)break;
                if(app->stage_scene||app->practice_session||app->practice_builder||app->practice_load_cancelled){fail("cancelled scene published");break;}
                log("scene_cancel_drained");start(1);if(!app->practice_load){fail("restart scene future missing");break;}app->async_practice_step=2;break;
            case 2:
                if(app->practice_audio_load&&app->async_exit_test){std::cout<<"async_exit=destroy_during_audio\n";DestroyWindow(hwnd);break;}
                if(app->practice_audio_load){SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);if(!app->practice_load_cancelled){fail("audio cancellation not recorded");break;}log("audio_cancel_requested");app->async_practice_step=3;}
                else if(app->stage_scene||(!app->practice_load&&!app->practice_builder)){fail("audio future not reached");}
                break;
            case 3:
                if(app->practice_load||app->practice_audio_load)break;
                if(app->stage_scene||app->practice_session||app->practice_builder||app->practice_load_cancelled){fail("cancelled audio published");break;}
                log("audio_cancel_drained");start(1);if(!app->practice_load){fail("FM scene future missing");break;}app->async_practice_step=4;break;
            case 4: case 5:
                if(app->stage_scene&&app->practice_session){
                    const int music=app->async_practice_step==4?1:2;
                    const auto measure=soew::practice_music_measure(app->practice_session->recipe);
                    if(app->practice_session->recipe.stage!=1||app->practice_session->recipe.chapter_id!=50||!app->stage_scene->reduced_effects||!app->audio.active()||app->midi_mode!=(music==2)||app->audio.requested_measure()!=measure||app->audio.positioned_measure()!=measure){fail("published scene or audio mismatch");break;}
                    log(music==1?"fm_measure_90":"midi_measure_90");
                    if(music==1){leave_practice(*app,false);start(2);if(!app->practice_load){fail("MIDI scene future missing");break;}app->async_practice_step=5;}
                    else {app->stage_scene->meira_appearance=false;app->stage_scene->meira_enabled=false;app->stage_scene->preboss_started=false;app->stage_scene->rika_enabled=false;app->gameplay_audio_attempted=-1;sync_gameplay_bgm(*app,true);if(!app->gameplay_audio_load){fail("gameplay audio future missing");break;}app->async_practice_step=6;}
                }else if(!app->practice_load&&!app->practice_builder&&!app->practice_audio_load){fail("practice preparation failed");}break;
            case 6:
                sync_gameplay_bgm(*app,false);
                if(app->gameplay_audio_load)break;
                if(app->playing_track!=soew::gameplay_music_track(1,false,false)||!app->audio.paused()){fail("gameplay audio publication mismatch");break;}
                app->stage_scene->meira_appearance=true;sync_gameplay_bgm(*app,false);if(!app->gameplay_audio_load){fail("boss audio future missing");break;}app->async_practice_step=7;break;
            case 7:
                sync_gameplay_bgm(*app,false);if(app->gameplay_audio_load)break;
                if(app->playing_track!=7||!app->audio.paused()){fail("boss audio publication mismatch");break;}
                log("gameplay_stage_to_boss");leave_practice(*app,false);app->practice_menu.spec.chapter_id=0;app->practice_menu.spec.seed_mode=soew::PracticeSeedMode::Fixed;start(0);app->async_practice_step=8;break;
            case 8: case 11:{
                if(!app->practice_session)break;
                const bool random=app->async_practice_step==11;
                if(!app->recorder){fail("recording not created");break;}
                app->retry_start_hash=app->recorder->replay().practice->start_hash;app->retry_prior_seed=app->practice_session->seed();
                app->retry_prior_starts=app->gameplay_audio_starts;
                SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);
                const auto pause_pixels=app->composed.pixels;const auto ticks=app->practice_session->samples();
                SendMessageW(hwnd,WM_KEYDOWN,'R',0);SendMessageW(hwnd,WM_KEYDOWN,'R',1LL<<30);SendMessageW(hwnd,WM_KEYDOWN,'R',0);
                InvalidateRect(hwnd,nullptr,FALSE);UpdateWindow(hwnd);
                if(!app->practice_retry||app->practice_visible||!app->practice_load||app->recorder||app->composed.pixels!=pause_pixels||app->practice_session->samples()!=ticks){fail("retry did not hold previous frame and recording boundary");break;}
                SendMessageW(hwnd,WM_KILLFOCUS,0,0);app->async_practice_step=random?12:9;break;
            }
            case 9: case 12:
                // Hold publication until the asynchronous result is ready while unfocused.
                if(!app->practice_audio_load||app->practice_audio_load->wait_for(std::chrono::seconds(0))!=std::future_status::ready)break;
                advance_practice(*app);if(!app->practice_retry||app->gameplay_audio_starts!=app->retry_prior_starts){fail("published while unfocused");break;}
                SendMessageW(hwnd,WM_SETFOCUS,0,0);app->async_practice_step++;break;
            case 10: case 13:{
                if(app->practice_retry)break;
                const bool random=app->async_practice_step==13;
                if(!app->recorder||!app->practice_session||!app->recorder->replay().events.empty()||app->practice_session->samples()||app->gameplay_audio_starts!=app->retry_prior_starts+1||app->practice_escape||app->practice_visible){fail("retry published with samples or wrong count");break;}
                if(random?(((app->practice_session->seed()^app->retry_prior_seed)&0xffffffu)==0):(app->recorder->replay().practice->start_hash!=app->retry_start_hash||app->practice_session->seed()!=app->retry_prior_seed)){fail("retry seed or starting digest mismatch");break;}
                if(!random){leave_practice(*app,false);app->practice_menu.spec.seed_mode=soew::PracticeSeedMode::Random;start(0);app->async_practice_step=11;}
                else{SendMessageW(hwnd,WM_KEYDOWN,'R',0);SendMessageW(hwnd,WM_KEYDOWN,VK_ESCAPE,0);app->async_practice_step=14;}
                break;
            }
            case 14:
                if(app->practice_load||app->practice_audio_load)break;
                if(!app->practice_visible||app->practice_retry||app->recorder||app->stage_scene||app->practice_session){fail("cancelled retry published");break;}
                log("retry_pause_pixels_focus_fixed_random_cancel");DestroyWindow(hwnd);break;
            }
            return 0;
        }
