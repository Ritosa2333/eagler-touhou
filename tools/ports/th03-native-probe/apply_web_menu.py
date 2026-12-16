# Adapt the pinned Classic OP menu to the browser settings pages.
def apply_menu(replace):
    op = 'src/app/classic/op/classic_op_'
    title = op + 'scene.cpp'
    menu = op + 'options_scene.cpp'
    config = 'include/th03/app/classic/persistence/classic_config.hpp'
    codec = 'src/app/new_classic/persistence/new_classic_settings.cpp'

    # Preserve the on-disk layout and use the next free bits in the music byte.
    replace(config, 'ClassicMusicSource music_source = ClassicMusicSource::frontend;',
            '''ClassicMusicSource music_source = ClassicMusicSource::frontend;
    bool fireball_clock = true;
    std::uint8_t hit_point = 0U;''')
    replace(codec, 'byte(bytes[22U]) >> 1U : 0U;', '(byte(bytes[22U]) >> 1U) & 3U : 0U;')
    replace(codec, 'if(music_source > static_cast<unsigned>(ClassicMusicSource::akyu) ||',
            '''const unsigned display = music_options ? byte(bytes[22U]) >> 3U : 0U;
    if(display > 7U || music_source > static_cast<unsigned>(ClassicMusicSource::akyu) ||''')
    replace(codec, '.music_source = static_cast<ClassicMusicSource>(music_source),',
            '''.music_source = static_cast<ClassicMusicSource>(music_source),
            .fireball_clock = !(display & 1U),
            .hit_point = static_cast<std::uint8_t>(display >> 1U),''')
    replace(codec, 'const bool music_options = settings.options.music_source != ClassicMusicSource::frontend;',
            '''const bool music_options = settings.options.music_source != ClassicMusicSource::frontend ||
        !settings.options.fireball_clock || settings.options.hit_point != 0U;''')
    replace(codec, '(static_cast<unsigned>(settings.options.music_source) << 1U));',
            '''(static_cast<unsigned>(settings.options.music_source) << 1U) |
        (settings.options.fireball_clock ? 0U : 8U) | (settings.options.hit_point << 4U));''')

    # About uses the existing credits scene and its normal return animation.
    replace(op+'scene_internal.hpp', 'replay,\n\tquit,\n};', 'replay,\n\tabout,\n\tquit,\n};')
    replace(title, 'case ClassicOpMenuChoice::options: return ClassicOpRoute::options;',
            'case ClassicOpMenuChoice::about:\n\tcase ClassicOpMenuChoice::options: return ClassicOpRoute::options;')
    replace(title, 'selected_route = route_for_choice(selected_);',
            '''eagler_options::about = selected_ == ClassicOpMenuChoice::about;
                selected_route = route_for_choice(selected_);''')
    replace(title, 'selected_(ClassicOpMenuChoice::options),',
            'selected_(eagler_options::about ? ClassicOpMenuChoice::about : ClassicOpMenuChoice::options),')
    for file, prefix in [(title, 'replay_patch_menu'), (menu, 'patch_main')]:
        replace(file, 'ClassicOpMenuChoice, 7U> '+prefix, 'ClassicOpMenuChoice, 8U> '+prefix)
        replace(file, 'NewClassicMessageId, 7U> '+prefix, 'NewClassicMessageId, 8U> '+prefix)
        replace(file, 'ClassicOpMenuChoice::replay,\n\tClassicOpMenuChoice::options,',
                'ClassicOpMenuChoice::replay,\n\tClassicOpMenuChoice::options,\n\tClassicOpMenuChoice::about,')
        replace(file, 'NewClassicMessageId::title_option,', 'NewClassicMessageId::title_option,\n\tNewClassicMessageId::option_credits,')
    replace(title, 'const auto top = ((replay_patch_box_top / present::gaiji_height) + 1 +\n\t\t\tstatic_cast<std::int32_t>(row)) * present::gaiji_height;',
            '''const auto top = replay_patch_box_top + 4 + static_cast<int>(row) * 15;
        const auto text = choice == ClassicOpMenuChoice::about ? std::string_view{"About"} :
            patch_assets_->messages().text(replay_patch_menu_labels[row]);''')
    replace(title, 'patch_assets_->messages().text(replay_patch_menu_labels[row]),', 'text,', count=2)
    replace(title, 'box_main_width),\n\t\t\tpresent::gaiji_height,', 'box_main_width),\n\t\t\t15U,')
    replace(title, 'box_main_width - 4),\n\t\t\tpresent::gaiji_height,', 'box_main_width - 4),\n\t\t\t15U,')
    replace(menu, 'patch_assets_->messages().text(patch_main_labels[index]),\n\t\t\t\tpatch_main_choices[index] == ClassicOpMenuChoice::options ?\n\t\t\t\t\t15U : 0U',
            '''patch_main_choices[index] == ClassicOpMenuChoice::about ? std::string_view{"About"} :
                    patch_assets_->messages().text(patch_main_labels[index]),
                patch_main_choices[index] == (eagler_options::about ?
                    ClassicOpMenuChoice::about : ClassicOpMenuChoice::options) ? 15U : 0U, true''')
    replace(menu, 'return ((box_top / present::gaiji_height) + 1 + line) *\n\t\tpresent::gaiji_height;',
            '''if(box_top == replay_patch_box_top) return box_top + 4 + line * 15;
    return ((box_top / present::gaiji_height) + 1 + line) * present::gaiji_height;''')
    replace(menu, '0U, 7U, box_left +', '0U, 8U, box_left +', count=13)
    replace(menu, 'count > 7U)', 'count > 8U)')
    replace(menu, 'static_cast<std::int32_t>(count) *\n\t\tpresent::gaiji_height;', 'static_cast<std::int32_t>(count) * 15;')

    header = op + 'options_scene_internal.hpp'
    replace(header, '\tphotosensitivity,', '\tpage_title,\n\treset_page,\n\tfireball_clock,\n\thit_point,\n\tphotosensitivity,')
    for field in ('page_title','reset_page','fireball_clock','hit_point'):
        replace(menu, 'case ClassicOpOptionsChoice::photosensitivity: return NewClassicMessageId::option_flash_fx;',
                'case ClassicOpOptionsChoice::'+field+': return NewClassicMessageId::count;\n\tcase ClassicOpOptionsChoice::photosensitivity: return NewClassicMessageId::option_flash_fx;')
    replace(menu, 'selected_ = ClassicOpOptionsChoice::category_gameplay;\n\t}\n}',
            '''page_ = eagler_options::about ? ClassicOpOptionsPage::credits : ClassicOpOptionsPage::gameplay;
        selected_ = eagler_options::about ? ClassicOpOptionsChoice::quit : active_choices()[1];
    }
}''')
    def choices(name, old, new):
        def rows(fields):
            return 'constexpr std::array<ClassicOpOptionsChoice, '+str(len(fields))+'U> '+name+'_choices{{\n'+''.join(
                '\tClassicOpOptionsChoice::'+field+',\n' for field in fields)+'}};'
        replace(menu, rows(old.split()), rows(new.split()))
    choices('gameplay','rank arrange rapid_fire focus_movement return_page',
            'page_title rank arrange rapid_fire focus_movement language reset_page quit')
    choices('video','window_mode window_scale aspect_ratio filtering photosensitivity smooth_motion return_page',
            'page_title smooth_motion hit_point fireball_clock aspect_ratio reset_page quit')
    choices('audio','master_volume bgm music_driver music_source sfx mute_when_unfocused return_page',
            'page_title music_source master_volume bgm sfx mute_when_unfocused reset_page quit')
    choices('credits','return_page','quit')
    replace(menu, 'case ClassicOpOptionsPhase::enter_options:\n\t\tif(!draw_all_option_choices())',
            '''case ClassicOpOptionsPhase::enter_options:
        if(!restore_patch_rows(0U, 8U, box_left + box_option_width) ||
           (page_ == ClassicOpOptionsPage::credits && !draw_patch_credits()) ||
           !draw_all_option_choices())''')
    replace(menu, 'if(input.cancel && patch_assets_ &&\n\t\t\t\tpage_ != ClassicOpOptionsPage::categories)',
            'if(input.cancel && patch_assets_ && page_ == ClassicOpOptionsPage::switch_confirmation)')
    replace(menu, 'case ClassicOpOptionsChoice::music_source: return translate("音楽のバージョン", "Soundtrack", "音乐版本", "音樂版本");',
            '''case ClassicOpOptionsChoice::page_title:
            if(page_ == ClassicOpOptionsPage::gameplay) return translate("<  一般  >", "<  General  >", "<  常规  >", "<  一般  >");
            if(page_ == ClassicOpOptionsPage::video) return translate("<  画面  >", "<  Display  >", "<  画面  >", "<  畫面  >");
            return translate("<  サウンド  >", "<  Audio  >", "<  声音  >", "<  聲音  >");
        case ClassicOpOptionsChoice::reset_page: return translate("初期設定に戻す", "Restore defaults", "恢复默认", "恢復預設");
        case ClassicOpOptionsChoice::hit_point: return translate("判定点", "Hit point", "判定点显示", "判定點顯示");
        case ClassicOpOptionsChoice::fireball_clock: return translate("火球タイミング", "Fireball timing", "火球阶段显示", "火球階段顯示");
        case ClassicOpOptionsChoice::music_source: return translate("音楽音源", "Soundtrack", "音乐音源", "音樂音源");''')
    replace(menu, 'if(choice == ClassicOpOptionsChoice::quit ||',
            '''if(choice == ClassicOpOptionsChoice::page_title ||
        choice == ClassicOpOptionsChoice::reset_page ||
        choice == ClassicOpOptionsChoice::quit ||''')
    replace(menu, 'switch(config_.music_source) {',
            '''if(config_.bgm_mode == ClassicBgmMode::off) {
            value = messages.text(NewClassicMessageId::value_off);
            break;
        }
        switch(config_.music_source) {''')
    replace(menu, 'case ClassicOpOptionsChoice::rapid_fire:\n\t\tvalue =',
            '''case ClassicOpOptionsChoice::page_title:
    case ClassicOpOptionsChoice::reset_page: return false;
    case ClassicOpOptionsChoice::hit_point:
        switch(config_.hit_point) {
        case 0: value = translate("連動設定", "Frontend", "跟随网页", "跟隨網頁"); break;
        case 1: value = messages.text(NewClassicMessageId::value_off); break;
        case 2: value = translate("低速時", "Focused", "低速时", "低速時"); break;
        case 3: value = translate("常時", "Always", "始终", "始終"); break;
        }
        break;
    case ClassicOpOptionsChoice::fireball_clock:
        value = messages.text(config_.fireball_clock ? NewClassicMessageId::value_on : NewClassicMessageId::value_off);
        break;
    case ClassicOpOptionsChoice::rapid_fire:
        value =''')

    replace(menu, 'case ClassicOpOptionsChoice::rapid_fire:\n\tcase ClassicOpOptionsChoice::focus_movement:',
            '''case ClassicOpOptionsChoice::page_title:
    case ClassicOpOptionsChoice::reset_page:
    case ClassicOpOptionsChoice::hit_point:
    case ClassicOpOptionsChoice::fireball_clock:
    case ClassicOpOptionsChoice::rapid_fire:
    case ClassicOpOptionsChoice::focus_movement:''')
    replace(menu, 'case ClassicOpOptionsChoice::rapid_fire:\n\t\tconfig_.rapid_fire',
            '''case ClassicOpOptionsChoice::page_title: {
        constexpr std::array pages{ClassicOpOptionsPage::gameplay, ClassicOpOptionsPage::video, ClassicOpOptionsPage::audio};
        const auto index = std::find(pages.begin(), pages.end(), page_) - pages.begin();
        return open_patch_page(pages[ring_step(static_cast<std::uint8_t>(index), direction, 2U)]);
    }
    case ClassicOpOptionsChoice::hit_point:
        config_.hit_point = ring_step(config_.hit_point, direction, 3U);
        config_changed = true;
        break;
    case ClassicOpOptionsChoice::fireball_clock:
        config_.fireball_clock = !config_.fireball_clock;
        config_changed = true;
        break;
    case ClassicOpOptionsChoice::reset_page: {
        if(!input.ok) break;
        if(page_ == ClassicOpOptionsPage::gameplay) {
            config_.rank = ClassicRank::normal;
            resident_.rank = static_cast<std::uint8_t>(config_.rank);
            resident_.gameplay_ruleset = stock_gameplay_ruleset;
            config_.focus_movement = true;
            config_.rapid_fire = true;
            config_.language = eagler_options::initial_language;
        } else if(page_ == ClassicOpOptionsPage::video) {
            config_.smooth_motion = true;
            config_.fireball_clock = true;
            config_.hit_point = 0U;
            window_presentation_.aspect = NewClassicAspectRatio::pixels_8_5;
        } else {
            const bool resume = config_.bgm_mode == ClassicBgmMode::off || !music_volume_percent_;
            master_volume_percent_ = music_volume_percent_ = effect_volume_percent_ = 100U;
            mute_when_unfocused_ = false;
            config_.sfx_enabled = true;
            config_.music_source = ClassicMusicSource::frontend;
            eagler_options::music_source = config_.music_source;
            config_.bgm_mode = ClassicBgmMode::fm;
            if(!push_audio_command({.type=ClassicAudioCommandType::set_music_volume,.parameter=100U}) ||
               !push_audio_command({.type=ClassicAudioCommandType::set_effect_volume,.parameter=100U}) ||
               !push_audio_command({.type=ClassicAudioCommandType::set_effects_active,.parameter=1U}) ||
               !push_audio_command({.type=ClassicAudioCommandType::set_bgm_active,.parameter=static_cast<std::uint16_t>(config_.bgm_mode)}) ||
               (resume && !push_audio_command({.type=ClassicAudioCommandType::play_song,.cue=ClassicMusicCue::menu_main}))) return false;
        }
        config_changed = true;
        return draw_all_option_choices();
    }
    case ClassicOpOptionsChoice::rapid_fire:
        config_.rapid_fire''')
    replace(menu, '''case ClassicOpOptionsChoice::music_source:
		config_.music_source = static_cast<ClassicMusicSource>(ring_step(
			static_cast<std::uint8_t>(config_.music_source), direction, 2U));
		eagler_options::music_source = config_.music_source;
		config_changed = true;
		break;''',
            '''case ClassicOpOptionsChoice::music_source: {
        const bool off = config_.bgm_mode == ClassicBgmMode::off;
        const auto next = ring_step(off ? 3U : static_cast<std::uint8_t>(config_.music_source), direction, 3U);
        if(next != 3U) {
            config_.music_source = static_cast<ClassicMusicSource>(next);
            eagler_options::music_source = config_.music_source;
        }
        config_changed = true;
        if(off == (next == 3U)) break;
        [[fallthrough]];
    }''')
    replace(menu, 'selected_ == ClassicOpOptionsChoice::language ||',
            '''selected_ == ClassicOpOptionsChoice::page_title ||
                    selected_ == ClassicOpOptionsChoice::reset_page ||
                    selected_ == ClassicOpOptionsChoice::hit_point ||
                    selected_ == ClassicOpOptionsChoice::fireball_clock ||
                    selected_ == ClassicOpOptionsChoice::mute_when_unfocused ||
                    selected_ == ClassicOpOptionsChoice::language ||''')
    replace(menu, 'horizontal.right = true;\n\t\t\t\t\tif(!update_horizontal(',
            'horizontal.right = true;\n\t\t\t\t\thorizontal.ok = true;\n\t\t\t\t\tif(!update_horizontal(')

    replace(menu, 'const auto y = choice_top(replay_patch_box_top, *line);',
            '''const auto y = choice_top(replay_patch_box_top, *line);
    if(color == 15U) {
        for(int row = y; row < y + 15; ++row) {
            for(int x = box_left + 2; x < box_left + box_option_width - 2; ++x) {
                if(!raster_.plot({x, row}, 1U)) return false;
            }
        }
    }''')
    # Clip the 16px font to each 15px line, including when a single value changes.
    replace(menu, 'return font.put_centered(raster, center_x, top, text, color);',
            '''return font.put_centered_clipped(raster, center_x, top, text, color,
            {box_left + 2, top, static_cast<std::uint16_t>(box_option_width - 4), 15U});''')
    replace(menu, '''			present::gaiji_height,
		}
	) && font.put_centered(raster, center_x, top, text, color);''',
            '''            15U,
        }
    ) && font.put_centered_clipped(raster, center_x, top, text, color,
        {box_left + 2, top, static_cast<std::uint16_t>(box_option_width - 4), 15U});''')
    replace(menu, '''if(!raster_.plot({x, y}, bare[offset])) {
				return false;
			}
			if(((x + (y - replay_patch_box_top)) & 1) == 0 &&
				!raster_.plot({x, y}, 3U))''',
            '''const bool options = box_right == box_left + box_option_width;
            const bool shade = ((x + y) & 1) == 0;
            const auto background = options ? 4U : (shade ? 3U : bare[offset]);
            if(!raster_.plot({x, y}, static_cast<present::Index4>(background)))''')
    replace(menu, 'return prepared_->japanese && present::graphics_text_put_8x16(\n\t\t\t\traster_, {box_option_value_center_x - 24, y},\n\t\t\t\t*prepared_->japanese, {.color = color}\n\t\t\t);',
            'value = "日本語"; break;')
    replace(menu, 'case ClassicOpOptionsChoice::hit_point: return translate',
            'case ClassicOpOptionsChoice::mute_when_unfocused: return translate("非アクティブ消音", "Mute on blur", "失焦静音", "失焦靜音");\n        case ClassicOpOptionsChoice::hit_point: return translate')
    replace(menu, '"IxinorTyan优化与补充", 0U', '''config_.language == ClassicLanguage::english ? "Port: IxinorTyan" :
            config_.language == ClassicLanguage::japanese ? "移植調整: IxinorTyan" :
            config_.language == ClassicLanguage::chinese_traditional ? "IxinorTyan優化與補充" : "IxinorTyan优化与补充", 0U''')
