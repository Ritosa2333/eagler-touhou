            if(app->score_timed_test){
                if(!app->scores_visible){app->check(app->score_animation.frame==2001);app->check(app->menu.selected==2);std::cout<<"score_auto_return_ms="<<now-app->test_started<<'\n';DestroyWindow(hwnd);}
                else if(now-app->test_started>5000){app->check(false);DestroyWindow(hwnd);}
            }
            if(app->timed_test){
                const auto elapsed=now-app->test_started;
                if(app->test_phase==0&&elapsed>=300){app->pause_frame=app->opening.frame;SendMessageW(hwnd,WM_ENTERSIZEMOVE,0,0);app->test_phase=1;}
                if(app->test_phase==1&&elapsed>=600){app->check(app->opening.frame==app->pause_frame);SendMessageW(hwnd,WM_EXITSIZEMOVE,0,0);app->test_phase=2;}
                if(!app->opening.active){app->check(app->opening.frame==Opening::end);app->check(app->timer_callbacks>10);std::cout<<"timed_opening_ms="<<now-app->test_started<<" callbacks="<<app->timer_callbacks<<'\n';DestroyWindow(hwnd);}
                else if(now-app->test_started>10000){app->check(false);std::cout<<"timed_test_timeout foreground="<<enabled<<'\n';DestroyWindow(hwnd);}
            }
