"""Add the web port's native option rows and PODD.CFG values."""
from pathlib import Path
from shutil import copyfile


def apply_native_options(root, replace):
    replace('include/th03/app/classic/classic_runner.hpp',
            '\t[[nodiscard]] ClassicRunnerStatus status() const noexcept;',
            '\tvoid set_reduced_flash(bool enabled) noexcept;\n\t[[nodiscard]] ClassicRunnerStatus status() const noexcept;')
    replace('src/app/classic/classic_runner.cpp',
            'ClassicRunnerStatus ClassicRunner::status() const noexcept',
            'void ClassicRunner::set_reduced_flash(bool enabled) noexcept { impl_->reduced_flash = enabled; }\n\nClassicRunnerStatus ClassicRunner::status() const noexcept')
    header = '#include "th03/eagler_options.hpp"'
    copyfile(Path(__file__).with_name('eagler-options.hpp'), root / 'include/th03/eagler_options.hpp')
    title = 'src/app/classic/op/classic_op_scene.cpp'
    replace(title, 'if(!arrange_rules(resident_) && title_wait_frame_ > demo_wait_frames)',
            'if(!eagler_options::room_preview && !arrange_rules(resident_) && title_wait_frame_ > demo_wait_frames)')
    replace(title, '\t\tif(!selected_route || *selected_route == ClassicOpRoute::options ||',
            '\t\tif(eagler_options::room_preview && selected_route != ClassicOpRoute::options) selected_route.reset();\n'
            '\t\tif(!selected_route || *selected_route == ClassicOpRoute::options ||')
    replace('include/th03/app/classic/persistence/classic_config.hpp',
            'struct ClassicConfigOptions final {',
            '''enum class ClassicMusicSource : std::uint8_t { frontend, original, akyu };

struct ClassicConfigOptions final {''')
    replace('include/th03/app/classic/persistence/classic_config.hpp',
            '\tbool reduced_flash = false;',
            '\tbool reduced_flash = false;\n\tbool rapid_fire = true;\n'
            '\tbool focus_movement = true;\n\tbool smooth_motion = true;'
            '\n\tClassicMusicSource music_source = ClassicMusicSource::frontend;')
    codec = 'src/app/new_classic/persistence/new_classic_settings.cpp'
    replace(codec, 'constexpr auto story_settings_version',
            '''constexpr std::array<std::byte, 8U> magic_v11{
	std::byte{'T'}, std::byte{'3'}, std::byte{'N'}, std::byte{'S'},
	std::byte{'E'}, std::byte{'T'}, std::byte{'1'}, std::byte{'1'},
};
constexpr std::array<std::byte, 8U> magic_v10{
	std::byte{'T'}, std::byte{'3'}, std::byte{'N'}, std::byte{'S'},
	std::byte{'E'}, std::byte{'T'}, std::byte{'1'}, std::byte{'0'},
};
constexpr auto story_settings_version''')
    replace(codec, '\tconst auto &expected_magic = story_version ? magic_v9 : legacy_v1 ? magic_v1 :',
            '''	const bool music_options = bytes.size() == new_classic_settings_file_bytes &&
		std::equal(magic_v11.begin(), magic_v11.end(), bytes.begin());
	const bool native_options = music_options || (bytes.size() == new_classic_settings_file_bytes &&
		std::equal(magic_v10.begin(), magic_v10.end(), bytes.begin()));
	const auto &expected_magic = music_options ? magic_v11 : native_options ? magic_v10 :
		story_version ? magic_v9 : legacy_v1 ? magic_v1 :''')
    replace(codec, '(story_version ? story_settings_version : new_classic_settings_format_version)',
            '(music_options ? 11U : native_options ? 10U : (story_version ? story_settings_version : new_classic_settings_format_version))')
    replace(codec, 'if(!legacy_v1 && byte(bytes[22U]) > (legacy_v2 ? 0U : 1U))',
            '''// v11 uses the next two bits beside the mute-when-unfocused flag.
	const auto music_source = music_options ? byte(bytes[22U]) >> 1U : 0U;
	if(music_source > static_cast<unsigned>(ClassicMusicSource::akyu) ||
		(!music_options && !legacy_v1 && byte(bytes[22U]) > (legacy_v2 ? 0U : 1U)))''')
    replace(codec, 'byte(bytes[22U]) != 0U,', '(byte(bytes[22U]) & 1U) != 0U,')
    replace(codec, 'bytes[22U] = static_cast<std::byte>(settings.mute_when_unfocused ? 1U : 0U);',
            '''bytes[22U] = static_cast<std::byte>((settings.mute_when_unfocused ? 1U : 0U) |
		(static_cast<unsigned>(settings.options.music_source) << 1U));''')
    replace(codec, 'if((flags & static_cast<std::uint8_t>(~allowed_flags)) != 0U)',
            'if((flags & static_cast<std::uint8_t>(~(allowed_flags | (native_options ? 0x80U : 0U)))) != 0U)')
    replace(codec, '''	const auto story_locale = static_cast<unsigned>(byte(bytes[19U])) >> 4U;
	if(story_version ? (story_locale < 1U || story_locale > 2U) : story_locale != 0U) {''',
            '''	const auto option_bits = static_cast<unsigned>(byte(bytes[19U])) >> 4U;
	const auto story_locale = option_bits & 3U;
	if(native_options ? story_locale > 2U :
		(story_version ? (option_bits < 1U || option_bits > 2U) : option_bits != 0U)) {''')
    replace(codec, '.language = story_version ?', '.language = story_locale != 0U ?')
    replace(codec, '\t\t\t.reduced_flash = (flags & 0x08U) != 0U,',
            '''			.reduced_flash = (flags & 0x08U) != 0U,
			.rapid_fire = !native_options || (option_bits & 4U) == 0U,
			.focus_movement = !native_options || (option_bits & 8U) == 0U,
			.smooth_motion = !native_options || (flags & 0x80U) == 0U,
			.music_source = static_cast<ClassicMusicSource>(music_source),''')
    replace(codec, '\tconst auto &magic = story_locale ? magic_v9 : magic_v8;',
            '''	const bool music_options = settings.options.music_source != ClassicMusicSource::frontend;
	const bool native_options = !settings.options.rapid_fire ||
		!settings.options.focus_movement || !settings.options.smooth_motion;
	const auto &magic = music_options ? magic_v11 : native_options ? magic_v10 : story_locale ? magic_v9 : magic_v8;''')
    replace(codec, 'put_u16(bytes, 8U, story_locale ? story_settings_version : new_classic_settings_format_version);',
            'put_u16(bytes, 8U, music_options ? 11U : native_options ? 10U : story_locale ? story_settings_version : new_classic_settings_format_version);')
    replace(codec, '(settings.options.language == ClassicLanguage::spanish_test ? 0x40U : 0U)',
            '(settings.options.language == ClassicLanguage::spanish_test ? 0x40U : 0U) |\n'
            '\t\t(settings.options.smooth_motion ? 0U : 0x80U)')
    replace(codec, '(story_locale << 4U)', '''(story_locale << 4U) |
		(settings.options.rapid_fire ? 0U : 0x40U) |
		(settings.options.focus_movement ? 0U : 0x80U)''')

    backend = 'src/app/classic/op/classic_op_session_backend.cpp'
    replace(backend, '#include "th03/app/new_classic/new_classic_pause.hpp"',
            header + '\n#include "th03/app/new_classic/new_classic_pause.hpp"')
    replace(backend, '\t\tconfig = options_completion->config();',
            '\t\tconfig = options_completion->config();\n\t\tconfig.reduced_flash = eagler_options::reduced_flash;\n\t\teagler_options::apply(config);')
    scene = 'src/app/classic/op/classic_op_options_scene.cpp'
    replace(scene, '#include "th03/assets/decode.hpp"', header + '\n#include "th03/assets/decode.hpp"')
    replace('src/app/classic/op/classic_op_options_scene_internal.hpp', '\tphotosensitivity,',
            '\tphotosensitivity,\n\trapid_fire,\n\tfocus_movement,\n\tsmooth_motion,')
    replace('src/app/classic/op/classic_op_options_scene_internal.hpp', '\tmusic_driver,',
            '\tmusic_driver,\n\tmusic_source,')
    replace(scene, 'ClassicOpOptionsChoice, 6U> audio_choices', 'ClassicOpOptionsChoice, 7U> audio_choices')
    replace(scene, '\tClassicOpOptionsChoice::music_driver,', '\tClassicOpOptionsChoice::music_driver,\n\tClassicOpOptionsChoice::music_source,')
    replace(scene, '''constexpr std::array<ClassicOpOptionsChoice, 3U> gameplay_choices{{
	ClassicOpOptionsChoice::rank,
	ClassicOpOptionsChoice::arrange,''',
            '''constexpr std::array<ClassicOpOptionsChoice, 5U> gameplay_choices{{
	ClassicOpOptionsChoice::rank,
	ClassicOpOptionsChoice::arrange,
	ClassicOpOptionsChoice::rapid_fire,
	ClassicOpOptionsChoice::focus_movement,''')
    replace(scene, 'ClassicOpOptionsChoice, 6U> video_choices', 'ClassicOpOptionsChoice, 7U> video_choices')
    replace(scene, '\tClassicOpOptionsChoice::photosensitivity,',
            '\tClassicOpOptionsChoice::photosensitivity,\n\tClassicOpOptionsChoice::smooth_motion,')
    replace(scene, '\tconst auto label = messages.text(message);\n\tif(message == NewClassicMessageId::count || label.empty()) {',
            '''	const auto translate = [this](std::string_view ja, std::string_view en,
		std::string_view zh, std::string_view tw) {
		switch(config_.language) {
		case ClassicLanguage::japanese: return ja;
		case ClassicLanguage::chinese_simplified: return zh;
		case ClassicLanguage::chinese_traditional: return tw;
		default: return en;
		}
	};
	const auto label = [&]() -> std::string_view {
		switch(choice) {
		case ClassicOpOptionsChoice::music_source: return translate("音楽のバージョン", "Soundtrack", "音乐版本", "音樂版本");
		case ClassicOpOptionsChoice::rapid_fire: return translate("連射", "Rapid fire", "连射", "連射");
		case ClassicOpOptionsChoice::focus_movement: return translate("低速移動", "Slow movement", "低速移动", "低速移動");
		case ClassicOpOptionsChoice::smooth_motion: return translate("動きの補間", "Smooth motion", "画面平滑", "畫面平滑");
		default: return message == NewClassicMessageId::count ? std::string_view{} : messages.text(message);
		}
	}();
	if(label.empty()) {''')
    replace(scene, '\tcase ClassicOpOptionsChoice::music_driver:\n\t\treturn NewClassicMessageId::option_music_driver;',
            '''	case ClassicOpOptionsChoice::music_source:
		return NewClassicMessageId::count;
	case ClassicOpOptionsChoice::music_driver:
		return NewClassicMessageId::option_music_driver;''')
    replace(scene, '\tcase ClassicOpOptionsChoice::music_driver:\n\t\tvalue =',
            '''	case ClassicOpOptionsChoice::music_source:
		switch(config_.music_source) {
		case ClassicMusicSource::frontend: value = translate("連動設定", "Frontend", "跟随前端", "跟隨前端"); break;
		case ClassicMusicSource::original: value = translate("オリジナル", "Original", "原版", "原版"); break;
		case ClassicMusicSource::akyu: value = translate("幺樂団の歴史", "Akyu", "幺乐团", "幺樂團"); break;
		}
		break;
	case ClassicOpOptionsChoice::music_driver:
		value =''')
    replace(scene, '\tcase ClassicOpOptionsChoice::music_driver:\n\tcase ClassicOpOptionsChoice::sfx:',
            '\tcase ClassicOpOptionsChoice::music_source:\n\tcase ClassicOpOptionsChoice::music_driver:\n\tcase ClassicOpOptionsChoice::sfx:')
    replace(scene, '\tcase ClassicOpOptionsChoice::music_driver: {',
            '''	case ClassicOpOptionsChoice::music_source:
		config_.music_source = static_cast<ClassicMusicSource>(ring_step(
			static_cast<std::uint8_t>(config_.music_source), direction, 2U));
		eagler_options::music_source = config_.music_source;
		config_changed = true;
		break;
	case ClassicOpOptionsChoice::music_driver: {''')
    replace(scene, '\t\t\t\t\tselected_ == ClassicOpOptionsChoice::photosensitivity ||',
            '\t\t\t\t\tselected_ == ClassicOpOptionsChoice::music_source ||\n'
            '\t\t\t\t\tselected_ == ClassicOpOptionsChoice::photosensitivity ||')
    switch_label = '\tcase ClassicOpOptionsChoice::photosensitivity:'
    for field in ('rapid_fire', 'focus_movement', 'smooth_motion'):
        label = f'\tcase ClassicOpOptionsChoice::{field}:\n'
        for following, body in (
            (' return NewClassicMessageId::option_flash_fx;', '\t\treturn NewClassicMessageId::count;\n'),
            ('\n\t\tvalue = config_.reduced_flash', f'''		value = messages.text(config_.{field} ? NewClassicMessageId::value_on : NewClassicMessageId::value_off);
		break;
'''),
            ('\n\tcase ClassicOpOptionsChoice::category_gameplay:', ''),
            ('\n\t\tif(patch_assets_) {', f'''		config_.{field} = !config_.{field};
		config_changed = true;
		break;
'''),
        ):
            replace(scene, switch_label + following, label + body + switch_label + following)
        confirm = '\t\t\t\t\tselected_ == ClassicOpOptionsChoice::photosensitivity ||'
        replace(scene, confirm, f'\t\t\t\t\tselected_ == ClassicOpOptionsChoice::{field} ||\n' + confirm)
