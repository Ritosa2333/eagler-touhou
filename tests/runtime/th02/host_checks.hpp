inline unsigned test_menu() {
    unsigned checks=0;
    const auto check=[&](bool v) {++checks;if(!v)throw std::runtime_error("Menu contract test failed");};
    Menu m;
    check(m.update(Menu::down)==-1 && m.selected==0);
    m.update(0);m.update(Menu::down);check(m.selected==6);
    m.update(Menu::down);check(m.selected==6);
    m.update(0);m.update(Menu::up);check(m.selected==0);
    m.update(0);m.update(Menu::up);check(m.selected==5);
    m.update(0);m.update(Menu::down);check(m.selected==0);
    for(bool unlocked:{false,true}) {
        m=Menu{};m.unlocked=unlocked;
        for(int i=0;i<30;++i) {m.update(0);m.update(Menu::down);check(m.selected>=0 && m.selected<=Menu::about_entry && (unlocked||m.selected!=1));}
    }
    m=Menu{};m.update(0);check(m.update(Menu::confirm)==-1 && m.shot_screen && m.shot==1);
    check(m.update(Menu::confirm)==-1);
    m.update(0);check(m.update(Menu::cancel)==-1 && !m.shot_screen);
    m.update(0);check(m.update(Menu::cancel)==5);
    check(glyph_code('M')==0xb7 && glyph_code('N')==0xb6 && glyph_code(' ')==0xcf);
    m=Menu{};m.update(0);m.update(Menu::up|Menu::down);check(m.selected==0);
    m=Menu{};m.update(0);check(m.update(Menu::down|Menu::confirm)==6&&m.selected==6);
    th03::assets::BfntSheet font{};font.header.first_code=0;font.header.last_code=0;
    th03::assets::MonochromeBitmap1 mono{};mono.bits.resize(32);mono.bits[0]=0x80;
    font.glyphs.push_back({0,mono});std::vector<std::uint32_t> image(640*400,0x123456);
    draw_glyph(image,font,0,0,0,0xffffff);check(image[0]==0xffffff && image[1]==0x123456 && image[640]==0x123456);
    draw_glyph(image,font,0,-16,-16,0);check(image[0]==0xffffff);
    font.header.last_code=255;
    font.glyphs.resize(256,{0,mono});
    std::get<th03::assets::MonochromeBitmap1>(font.glyphs[0xcf].pixels).bits[0]=0;
    m=Menu{};m.language=soew::Language::English;
    const auto render_title=[&]{
        std::vector<std::uint32_t> pixels(640*400,0x123456);
        draw_menu(pixels,font,m);
        return pixels;
    };
    for(bool unlocked:{false,true})for(int selected:Menu::order){
        m.unlocked=unlocked;m.selected=selected;m.language=soew::Language::English;
        const auto reference=render_title();
        check(reference[240*640+208]==(selected==6?0xffffffu:0xffff00u)); // Practice Start
        check(reference[256*640+272]==(selected==7?0xffffffu:0xffff00u)); // Replay
        check(reference[320*640+280]==(selected==Menu::about_entry?0xffffffu:0xffff00u));
        check(reference[224*640+232]==(!unlocked?0x0000ffu:selected==1?0xffffffu:0xffff00u));
        check(reference[368*640+208]==0x00ff00u); // Rank
        check(reference[380*640+544]==0xffff00u); // Copyright
        for(const auto language:{soew::Language::Japanese,soew::Language::ChineseSimplified,soew::Language::ChineseTraditional}){
            m.language=language;check(render_title()==reference);
        }
    }
    using O=Menu::Option;
    m=Menu{};m.selected=3;
    const auto key=[&](unsigned input){m.update(0);m.update(input);};
    key(Menu::confirm);check(m.options&&m.selected==3&&m.option()==O::Rank);
    m.update(Menu::right);check(m.option()==O::Rank&&m.rank==1);
    key(Menu::up);check(m.option()==O::Back);
    key(Menu::down);check(m.option()==O::Rank);
    key(Menu::tab);check(m.option()==O::Effects);
    key(Menu::tab);check(m.option()==O::Rank);
    for(std::size_t column=0;column<Menu::option_rows.front().size();++column){
        for(const auto &row:Menu::option_rows){
            const auto item=row[column];
            if(item==O::Empty)continue;
            check(m.option()==item);
            const int value=m.option_value(item),count=Menu::option_count(item);
            if(count){
                key(Menu::confirm);check(m.option()==item&&m.option_value(item)==value);
                const bool volume=item==O::MusicVolume||item==O::EffectVolume;
                for(int step=1;step<=count;++step){key(Menu::right);check(m.option()==item&&m.option_value(item)==(volume?std::min(value+step,count-1):Menu::ring(value,step,count)));}
                key(Menu::left);check(m.option_value(item)==(volume?count-2:Menu::ring(value,-1,count)));
            }else{
                key(Menu::left);key(Menu::right);check(m.options&&m.option()==item);
            }
            key(Menu::down);
        }
    }
    check(m.option()==O::Rank);
    key(Menu::up);check(m.option()==O::Back);
    key(Menu::tab);check(m.option()==O::Reset);
    key(Menu::confirm);check(m.options&&m.option()==O::Reset);
    for(const auto &row:Menu::option_rows)for(const auto item:row)check(m.option_value(item)==Menu{}.option_value(item));
    key(Menu::tab);check(m.option()==O::Back);key(Menu::confirm);check(!m.options&&m.selected==3);
    key(Menu::confirm);check(m.option()==O::Rank);
    key(Menu::right);key(Menu::cancel);check(!m.options&&m.selected==3&&m.rank==2);
    m=Menu{};m.update(0);m.update(Menu::confirm);check(m.shot_screen && m.shot==1);
    for(int i=0;i<30;++i) {m.update(0);m.update(Menu::right);check(m.shot>=0&&m.shot<3);}
    check(m.shot==1);m.update(0);m.update(Menu::left);check(m.shot==0);
    m.update(0);m.update(Menu::left);check(m.shot==2);
    m.update(0);m.update(Menu::confirm);check(m.shot_confirmed);
    m.update(0);m.update(Menu::cancel);check(!m.shot_screen&&!m.shot_confirmed&&m.selected==0);
    m=Menu{};m.selected=1;m.update(0);m.update(Menu::confirm);check(!m.shot_screen&&!m.extra_mode);
    m.unlocked=true;m.rank=3;m.lives=4;m.bombs=3;m.update(0);m.update(Menu::confirm);
    check(m.shot_screen&&m.extra_mode&&m.shot==1);const auto extra_rules=m.rules();
    check(extra_rules.rank==4&&extra_rules.stage==5&&extra_rules.lives==2&&extra_rules.bombs==1&&extra_rules.shot==1);
    check(m.rank==3&&m.lives==4&&m.bombs==3);
    m.update(0);m.update(Menu::cancel);check(!m.shot_screen&&!m.extra_mode&&m.selected==1);
    m.selected=0;m.update(0);m.update(Menu::confirm);const auto normal_rules=m.rules();
    check(!m.extra_mode&&normal_rules.rank==3&&normal_rules.stage==0&&normal_rules.lives==4&&normal_rules.bombs==3);
    m=Menu{};m.selected=4;m.update(0);m.update(Menu::confirm);check(m.music_room&&m.music_selected==0);
    m.update(0);m.update(Menu::up);check(m.music_selected==16);
    m.update(0);m.update(Menu::up);check(m.music_selected==14);
    m.update(0);m.update(Menu::down);check(m.music_selected==16);
    m.update(0);m.update(Menu::down);check(m.music_selected==0);
    m.update(0);m.update(Menu::down);check(m.music_selected==1&&m.music_comment==0);
    m.update(0);m.update(Menu::confirm);check(m.music_comment==1);
    m.update(0);m.update(Menu::cancel);check(!m.music_room&&m.selected==4);
    return checks;
}

inline unsigned test_opening(){
    unsigned checks=0;
    const auto check=[&](bool ok){++checks;if(!ok)throw std::runtime_error("Opening state failed");};
    Opening o;check(o.active&&o.frame==0);
    for(unsigned i=0;i<Opening::end;++i){check(o.frame==i);check(o.exposed_columns()>=8&&o.exposed_columns()<=320);check(o.white()<=100);o.tick();}
    check(!o.active&&o.frame==Opening::end&&o.white()==0);o.tick();check(o.frame==Opening::end);
    for(unsigned f=Opening::hold_end;f<Opening::flash_end;++f){
        o.frame=f;check(o.strip()==(f<73?0u:f<78?1u:2u));
    }
    check(o.white()==26);
    o.frame=Opening::flash_end;check(o.white()==Opening::flash_peak&&opening_tone(0x123456,o.white(),true)!=0xffffff);
    o.frame+=5;check(o.white()==Opening::flash_peak);++o.frame;check(o.white()==39);
    for(unsigned previous=o.white();o.frame<Opening::end;){++o.frame;check(o.white()<=previous);previous=o.white();}
    o.frame=Opening::end;check(opening_tone(0x123456,o.white(),true)==0x123456);
    check(opening_page_pair(0xff0001,0x01ff03)==0x807f02);
    o.restart();check(o.active&&o.frame==0);o.skip();check(!o.active);
    PageTransition entry;entry.start(PageTransition::ConfirmDelay);
    for(unsigned i=0;i<20;++i){check(entry.phase==PageTransition::ConfirmDelay&&entry.darkness()==0);entry.tick();}
    for(unsigned i=0;i<17;++i){check(entry.phase==PageTransition::FadeOut&&entry.darkness()==6*i);entry.tick();}
    check(entry.phase==PageTransition::Black&&entry.darkness()==100);
    entry.tick();check(!entry.active());
    entry.start(PageTransition::FadeIn);
    for(unsigned i=0;i<34;++i){check(entry.phase==PageTransition::FadeIn&&entry.darkness()==100-6*(i/2));entry.tick();}
    check(!entry.active()&&entry.darkness()==0);
    PresentationClock clock;check(clock.advance(0,true)==0);check(clock.advance(17,true)==0);check(clock.advance(18,true)==1);
    check(clock.advance(500,false)==0);check(clock.advance(10000,true)==0);check(clock.advance(10018,true)==1);
    check(clock.advance(12000,true)==0);check(clock.advance(12018,true)==1);
    check(clock.advance(1,true)==0);check(clock.advance(19,true)==1);
    clock.reset(100);check(clock.advance(100,true,3)==0);
    check(clock.advance(153,true,3)==0);check(clock.advance(154,true,3)==1);
    clock.defer_batch(200);check(clock.advance(217,true)==0);check(clock.advance(218,true)==1);
    for(const unsigned pace:{1u,2u,3u})for(const unsigned speed:{1u,2u}){
        constexpr std::uint64_t duration=1'000'000;
        unsigned steps=0;
        clock.defer_batch(0);
        for(std::uint64_t now=0;now<duration;){
            now=std::min(duration,now+7+now%19);
            steps+=clock.advance(now,true,pace,nullptr,speed,1);
        }
        check(steps==duration*soew::pc98_refresh_num*speed/(soew::pc98_ms_phase*pace));
    }
    clock.defer_batch(0);
    check(clock.advance(200,true)==8&&clock.advance(212,true)==0&&clock.advance(213,true)==1);
    for(unsigned i=0;i<100;++i){check(clock.advance(1000+i*1000,false)==0);check(clock.advance(1500+i*1000,true)==0);}
    PresentationClock observed,baseline;
    RecordedHostTiming timing;
    auto measure=[&](std::uint64_t now,bool active,unsigned pace){
        HostTimingSample sample;
        check(observed.advance(now,active,pace,&sample)==baseline.advance(now,active,pace));
        timing.observe(active,sample);
    };
    measure(0,true,1);measure(12,true,1);measure(34,true,1);
    check(timing.total.active_ms==34&&timing.total.lost_ms==0);
    measure(204,true,1); // 10 due, 8 consumed.
    check(timing.total.active_ms==204&&timing.total.lost_ms==35);
    measure(504,true,1);
    check(timing.total.active_ms==504&&timing.total.lost_ms==335);
    timing.boundary();measure(804,true,2); // Focus edge even without an inactive timer.
    measure(872,true,2);measure(974,true,3);
    check(timing.total.active_ms==674&&timing.total.lost_ms==335);
    measure(1500,false,1);measure(1900,true,1);measure(1918,true,1);
    check(timing.total.active_ms==692&&timing.total.lost_ms==335);
    return checks;
}

namespace soew {
inline unsigned test_zunsoft_opening(){
    unsigned checks=0;
    const auto check=[&](bool ok){++checks;if(!ok)throw std::runtime_error("ZUN Soft opening state failed");};
    ZunSoftOpening opening;
    check(!opening.active());opening.restart();
    check(opening.active()&&opening.light()==0&&opening.particles[0].age==1&&opening.particles[0].cel()==0);
    for(unsigned frame=1;frame<ZunSoftOpening::end;++frame){
        bool cue=false;
        for(const auto &burst:ZunSoftOpening::bursts)cue|=frame==2*(burst.frame+15);
        check(opening.tick()==cue);
        if(frame==30){const auto &p=opening.particles[0];check(p.age==16&&p.cel()==4&&p.offset()!=std::array{0,0});}
        if(frame==32)check(opening.light()==2&&opening.particles[20].cel()==10);
        if(frame==62)check(opening.particles[0].cel()==8);
        if(frame==ZunSoftOpening::fade_start)check(opening.light()==100);
    }
    check(opening.active()&&opening.light()==4&&!opening.tick()&&!opening.active());
    opening.restart();opening.skip();check(!opening.active());
    return checks;
}
}

unsigned test_english_dialogue(){
    auto scene=std::make_unique<soew::EncounterScene>();
    auto &d=scene->dialogue;
    d.phase=soew::StageDialogue::Phase::KeyDelay;
    d.reveal.cursor=72;
    const auto blank=[] {return Frame{640,400,std::vector<std::uint32_t>(640*400)};};
    unsigned checks=0;
    const auto sample=[&](std::wstring_view first,std::wstring_view second){
        auto actual=blank(),expected=blank();
        compose_dialogue_text(actual,*scene,soew::Language::English,nullptr,true);
        jp_text(expected,first,112,336,0xffffff);
        if(!second.empty())jp_text(expected,second,112,352,0xffffff);
        if(actual.pixels!=expected.pixels)throw std::runtime_error("English Wiki dialogue render failed");
        ++checks;
    };
    sample(L"Reimu: That... was a LOT of ghosts.",L"");
    d.stage_id=3;d.current=42;d.continues_used=12;
    sample(L"Marisa: You've continued",L"12 times already!!");
    d.reveal.cursor=6;sample(L"Marisa",L"");
    return checks;
}

unsigned test_chinese_ascii(){
    using soew::Language;
    constexpr auto hant=Language::ChineseTraditional,hans=Language::ChineseSimplified;
    constexpr std::uint32_t ink=0xffffff;
    unsigned checks=0;
    const auto check=[&](bool ok){++checks;if(!ok)throw std::runtime_error("Chinese ASCII rendering test failed");};
    const auto render=[&](std::wstring_view text,Language lang,int width=640){
        Frame sample{640,16,std::vector<std::uint32_t>(640*16,0)};
        display_text(sample,text,0,0,ink,lang,width);
        return sample.pixels;
    };
    for(wchar_t c=L' ';c<=L'~';++c){
        const std::wstring_view text(&c,1);
        check(chinese_font(hant).supports(text)&&chinese_font(hans).supports(text));
        const auto glyph=render(text,hant);
        check(glyph==render(text,hans));
        check((std::find(glyph.begin(),glyph.end(),ink)!=glyph.end())==(c!=L' '));
    }
    for(const std::wstring_view label:{L"FM",L"MIDI",L"NO.10",L"Magic"}){
        const int width=int(label.size())*8;
        check(display_text_width(label,hant)==width);
        check(render(label,hant,width)==render(label,hant));
        check(render(label,hant,width-1)==render(label.substr(0,label.size()-1),hant));
    }
    check(render(L"NO.10",hant)!=render(L"NC.10",hant));
    check(render(L"NO.10",hant)!=render(L"N0.10",hant));
    check(soew::stage_label(hans,0)==L"Stage 1"&&soew::stage_label(hant,4)==L"Stage 5");
    check(soew::stage_label(hans,5)==L"Extra Stage"&&soew::stage_label(hant,5)==L"Extra Stage");
    constexpr std::wstring_view mixed=L"NO.10 ＜戀色 Magic＞";
    check(display_text_width(mixed,hant)==160);
    check(fit_display_text(mixed,143,hant)==L"NO.10 ＜戀色 Magi");
    return checks;
}
unsigned test_chinese_ending(){
    using namespace soew;
    using K=EndingEventKind;
    using D=EndingDrawStep::Kind;
    unsigned checks=0;
    for(const auto lang:{Language::Japanese,Language::English,Language::ChineseSimplified,Language::ChineseTraditional}){
        const std::string_view zh=lang==Language::ChineseTraditional?"結局":"结局";
        const std::string_view label=lang==Language::English?english_story::bad.front():zh;
        for(const bool with_story:{false,true}){
            EndingSurfaceHooks hooks;
            hooks.read_asset=[](std::string_view asset){
                const int rows=asset=="END1.TXT"?51:12;
                std::vector<std::byte> bytes(rows*46,std::byte{' '});
                for(int i=0;i<rows;++i){bytes[i*46+44]=std::byte{'\r'};bytes[i*46+45]=std::byte{'\n'};}
                bytes[0]=std::byte{'A'};
                return bytes;
            };
            hooks.translated_line=[=](std::string_view asset,std::size_t)->std::optional<std::string_view>{
                if(with_story&&asset=="END1.TXT")return label;
                return std::nullopt;
            };
            bool translated=false;
            std::string_view visible=label;
            hooks.draw_text=[&](EndingSurface&,EndingSurfaceText encoding,std::string_view line,int,int,std::uint8_t){
                ++checks;
                if((encoding==EndingSurfaceText::Utf8)!=translated||
                   line!=(translated?chinese_text_prefix(visible,16):"A "))
                    throw std::runtime_error("Ending language/fallback test failed");
            };
            EndingSurface surface(std::move(hooks),lang);
            for(const std::string_view asset:{"END1.TXT","END3.TXT"}){
                translated=lang!=Language::Japanese&&(asset=="END3.TXT"||with_story);
                visible=asset=="END3.TXT"?ending_skill_text(lang,0):label;
                surface.apply({D::Event,{K::LoadText,asset}},{});
                surface.apply({D::RevealText,{K::TypeLine,asset},2},{});
            }
        }
    }
    if(checks!=16)throw std::runtime_error("Ending language reveal did not reach the renderer");
    return checks;
}

void test_opening_composition(){
    auto app=std::make_unique<App>();
    app->frames[0]={640,400,std::vector<std::uint32_t>(640*400,0x102040)};
    app->frames[1]={640,400,std::vector<std::uint32_t>(640*400,0x123456)};
    app->opening_title_page={640,400,std::vector<std::uint32_t>(640*400,0x224466)};
    for(unsigned i=0;i<app->opening_strips.size();++i)
        app->opening_strips[i]={640,171,std::vector<std::uint32_t>(640*171,0x102030+i)};
    for(unsigned f=Opening::hold_end-1;f<Opening::flash_end;++f){
        app->opening.frame=f;
        const auto page=opening_frame(*app);
        const auto blend=[&](std::uint32_t effect){
            return f<Opening::hold_end?effect:opening_tone(opening_page_pair(effect,0x224466),app->opening.white(),true);
        };
        const auto strip=f<Opening::hold_end?0x123456:0x102030+app->opening.strip();
        if(page.w!=640||page.h!=400||page.pixels.size()!=640*400||
           page.pixels[0]!=blend(strip)||page.pixels[640*171-1]!=blend(strip)||
           page.pixels[640*171]!=blend(0x123456)||page.pixels.back()!=blend(0x123456))
            throw std::runtime_error("Opening strip must stay on the full-size opening page");
    }
    app->font.header.last_code=255;
    th03::assets::MonochromeBitmap1 mono{};mono.bits.resize(32);mono.bits[0]=0x80;
    app->font.glyphs.resize(256,{0,mono});
    constexpr auto start=Menu::title_top*640+280,credit=380*640+544;
    for(unsigned f=Opening::flash_end;f<=Opening::end;++f){
        app->opening.frame=f;
        const auto page=opening_frame(*app);
        const auto white=app->opening.white();
        const auto start_color=f<Opening::end?opening_tone(0x102040,white,true):0xffffff;
        if(page.pixels[start]!=start_color||page.pixels[credit]!=opening_tone(0xffff00,white,true))
            throw std::runtime_error("Opening fade must show the title before the menu labels");
    }
    app->menu.reduced=true;
    for(unsigned f=0;f<=Opening::end;++f){
        app->opening.frame=f;
        if(app->opening.white(true)!=0)throw std::runtime_error("Reduced opening retained white lighting");
        const auto page=opening_frame(*app);
        if(f>=Opening::flash_end&&page.pixels[credit]!=0xffff00)
            throw std::runtime_error("Reduced opening changed the title palette");
    }
}

void test_continue_replay_host(){
    auto host=std::make_unique<App>();
    auto &app=*host;
    app.stage_scene.emplace();
    auto &scene=*app.stage_scene;
    app.recorder.emplace();
    if(!app.recorder->tick(0,false)||!can_save_replay(app))
        throw std::runtime_error("A no-continue run must allow Replay saving");
    scene.life.game_over=true;
    scene.update_continue(0,false);scene.update_continue(0,false);
    if(!can_save_replay(app))throw std::runtime_error("The Continue prompt must not discard Replay");
    scene.update_continue(soew::Cancel,false);
    finalize_replay(app);
    if(!can_save_replay(app))throw std::runtime_error("Declining Continue must retain Replay");
    scene.continue_choice=soew::EncounterScene::ContinueChoice::Inactive;
    for(unsigned credit=1;credit<=3;++credit){
        scene.life.game_over=true;
        scene.update_continue(0,false);scene.update_continue(0,false);scene.update_continue(soew::OK,true);
        if(scene.continues_used!=credit||scene.life.game_over||can_save_replay(app))
            throw std::runtime_error("Accepting Continue must disable Replay saving");
        for(const auto origin:{soew::ReplaySaveOrigin::Pause,soew::ReplaySaveOrigin::GameOver,soew::ReplaySaveOrigin::Clear,soew::ReplaySaveOrigin::PracticeResult})
            if(begin_replay_save(app,origin)||app.replay_pending||app.replay_menu.active())
                throw std::runtime_error("A continued run opened the Replay save flow");
        finalize_replay(app);
        if(app.recorder)throw std::runtime_error("A continued run retained its Replay recording");
    }
    scene.continues_used=0;
    app.recorder.emplace();
    if(!app.recorder->tick(0,false)||!can_save_replay(app))
        throw std::runtime_error("A fresh run must restore Replay saving");
}

void test_live_assist_host(){
    auto host=std::make_unique<App>();
    auto &app=*host;
    const auto check=[](bool pass){if(!pass)throw std::runtime_error("Live assist host test failed");};
    check(!live_assist_controls(app)&&!practice_tools_available(app));
    app.opening.skip();
    check(!live_assist_controls(app)&&practice_tools_available(app)&&practice_tools_mode(app)==soew::PracticeToolsPanel::Mode::Setup);
    app.menu.begin_practice_shot_select(1);
    check(practice_tools_available(app)&&practice_tools_mode(app)==soew::PracticeToolsPanel::Mode::Setup);
    app.menu.shot_screen=false;
    app.practice_visible=true;
    check(practice_tools_available(app));
    app.practice_load.emplace();
    check(!practice_tools_available(app));
    app.practice_load.reset();
    app.practice_visible=false;
    app.stage_scene.emplace();
    check(live_assist_controls(app)&&practice_tools_available(app)&&practice_tools_mode(app)==soew::PracticeToolsPanel::Mode::Live);
    using P=soew::PracticeToolsPanel;
    app.practice_session.emplace(soew::PracticeSpec{});
    check(practice_tools_mode(app)==P::Mode::Practice);
    app.practice_session.reset();
    check(app.practice_tools.toggle(true,false,P::Mode::Practice));
    app.menu.language=soew::Language::English;
    constexpr std::uint32_t backdrop=0xc0a080;
    Frame overlay{640,400,std::vector<std::uint32_t>(640*400,backdrop)};
    const auto pixel=[&](int x,int y){return overlay.pixels[y*overlay.w+x];};
    const int speed_knob=P::speed_track.position(4,1,12);
    draw_practice_tools(overlay,app);
    check(pixel(P::base.left-1,P::base.top)==backdrop);
    check(pixel(P::base.left,P::base.top)==0x302820);
    check(pixel(speed_knob,P::rows_y+8)==app.unselected_color);
    app.practice_tools.focus=P::speed_row;
    check(app.practice_tools.adjust(1));
    std::fill(overlay.pixels.begin(),overlay.pixels.end(),backdrop);
    draw_practice_tools(overlay,app);
    check(pixel(speed_knob,P::rows_y+8)==0x797180);
    check(pixel(P::speed_track.position(5,1,12),P::rows_y+8)==app.selected_color);
    check(app.practice_tools.toggle(true,false,P::Mode::Practice));
    check(!app.practice_tools.open&&app.practice_tools.options.speed==5);
    app.practice_tools.options={};
    app.stage_scene->paused=true;
    check(!live_assist_controls(app)&&!practice_tools_available(app));
    app.stage_scene->paused=false;
    app.replay_playback.emplace();
    check(!live_assist_controls(app)&&!practice_tools_available(app)&&app.stage_scene->practice_assist.tools==0);
    app.replay_playback.reset();
    app.recorder.emplace();
    check(app.recorder->tick(0,false));
    app.practice_assist.open=true;
    app.practice_assist.toggle_row(soew::PracticeAssist::tool_rows);
    apply_live_assists(app);
    check(!app.run_assisted&&app.recorder->can_save());
    app.native_scores.emplace(fs::current_path());
    const soew::NativeScoreEntry score{"",1,0,0,100000,false,1};
    open_terminal_score_review(app,score);
    check(app.pending_score.has_value()&&!live_assist_controls(app)&&!practice_tools_available(app));
    app.score_review=App::ScoreReview::None;
    app.practice_assist.toggle(soew::PracticeTool::Invincible);
    apply_live_assists(app);
    check(app.run_assisted&&!app.recorder&&app.stage_scene->practice_assist.enabled(soew::PracticeTool::Invincible));
    app.stage_scene.emplace(); // The next stage has a new scene.
    apply_live_assists(app);
    check(app.stage_scene->practice_assist.enabled(soew::PracticeTool::Invincible));
    app.practice_assist.toggle(soew::PracticeTool::Invincible);
    apply_live_assists(app);
    check(app.run_assisted&&app.stage_scene->practice_assist.tools==0);
    open_terminal_score_review(app,score);
    check(!app.pending_score&&app.score_review==App::ScoreReview::Terminal);
}

int self_test(){
    unsigned checks = 0;
    for(int w : {0, 1, 3, 320, 640, 800, 1024, 1920, 3840}) for(int h : {0, 1, 7, 200, 400, 600, 1080, 2160}) for(bool crt : {false, true}) {
        auto v = fit(w, h, crt); ++checks;
        if(v.x < 0 || v.y < 0 || v.w < 0 || v.h < 0 || v.x + v.w > w || v.y + v.h > h) throw std::runtime_error("Viewport test failed");
    }
    auto v = fit(800, 600, false); if(v.w != 800 || v.h != 500 || v.y != 50) throw std::runtime_error("8:5 test failed");
    v = fit(800, 600, true); if(v.w != 800 || v.h != 600) throw std::runtime_error("4:3 test failed");
    unsigned jp_checks=0;
    for(const auto& descriptions:{jp::descriptions,jp::descriptions_en}) for(const auto& desc:descriptions)for(auto line:desc){++jp_checks;if(jp::cell_width(line)>176)throw std::runtime_error("Description exceeds source box");}
    for(const auto header:{jp::choose,jp::choose_en}){++jp_checks;if(jp::cell_width(header)>368)throw std::runtime_error("Header exceeds source box");}
    for(const auto& notes:{jp::extra_note,jp::extra_note_en})for(auto line:notes){++jp_checks;if(jp::cell_width(line)>592)throw std::runtime_error("Extra note exceeds box");}
    ++jp_checks;if(jp::cell_width(jp::cleared)>208)throw std::runtime_error("Clear marker exceeds source column spacing");
    Frame sample{640,400,std::vector<std::uint32_t>(640*400,0)};
    jp_text(sample,L"演出",10,10,0xffffff);++jp_checks;
    if(std::count_if(sample.pixels.begin(),sample.pixels.end(),[](auto p){return p!=0;})<10)throw std::runtime_error("Japanese glyph rendering failed");
    test_live_assist_host();
    test_continue_replay_host();
    test_opening_composition();
    std::cout << "viewport_checks=" << checks + 2 << " menu_checks=" << test_menu() << " japanese_checks=" << jp_checks << " chinese_ascii_checks=" << test_chinese_ascii() << " chinese_ending_checks=" << test_chinese_ending() << " english_dialogue_checks=" << test_english_dialogue() << " opening_checks=" << test_opening() << " zunsoft_checks=" << soew::test_zunsoft_opening() << " failures=0\n"; return 0;
}
