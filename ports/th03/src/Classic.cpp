#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <memory>
#include <span>
#include <utility>
#include <vector>
#include "Classic.hpp"
#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif
#include <chrono>

#include "th03/app/classic/classic_audio_session.hpp"
#include "th03/app/classic/classic_runner.hpp"
#include "th03/eagler_story_text.hpp"
#include "th03/eagler_runtime_font.hpp"
#include "th03/eagler_match_ui.hpp"
#include "th03/eagler_options.hpp"
#include "th03/eagler_visual.hpp"
#include "th03/app/new_classic/persistence/new_classic_settings_store.hpp"
#include "th03/formats/v14.hpp"
extern "C" const th03::formats::ReplayDocument* th03_semantic_match_recording();

extern "C" { extern int th03_assist_focus, th03_assist_focus_p2, th03_assist_x, th03_assist_y, th03_assist_x2, th03_assist_y2, th03_netplay_paused; extern unsigned th03_assist_seen; }
extern "C" { extern int th03_touch_active[2], th03_touch_unlimited[2], th03_touch_x[2], th03_touch_y[2]; }
extern "C" { extern int th03_surrender_request, th03_surrender_allowed; }
extern "C" { extern int th03_semantic_speculative, th03_semantic_boundary, th03_match_winner, th03_assist_charge, th03_room_replay; extern unsigned th03_match_serial; }
extern "C" { int th03_room_rank = -1; }
static std::uint32_t th03_room_seed = 0;
extern "C" { int th03_semantic_capture(int); int th03_semantic_restore(int, const th03::eagler_visual::Checkpoint *); }
extern "C" { extern int th03_charge_enabled, th03_charge_mode[2], th03_charge_input[2][4], th03_charge_output[2][4], th03_charge_reset[2], th03_charge_overflow; }
extern "C" { extern int th03_capture_shot_owner, th03_shot_owner; }

#ifdef __EMSCRIPTEN__
EM_JS(int, has_browser_text, (), {
    return typeof OffscreenCanvas === 'function' || typeof document === 'object';
});
EM_JS(void, browser_cell, (unsigned code, bool unicode, std::uint8_t* cell), {
    if (!Module.th03Text) {
        const canvas = typeof OffscreenCanvas === 'function'
            ? new OffscreenCanvas(16, 16) : document.createElement('canvas');
        canvas.width = canvas.height = 16;
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        ctx.font = '16px "MS Gothic", "Eagler Unicode", monospace';
        Module.th03Text = {ctx, decoder: new TextDecoder('shift_jis')};
    }
    const {ctx, decoder} = Module.th03Text;
    const bytes = code < 256 ? [code] : [code >> 8, code & 255];
    ctx.clearRect(0, 0, 16, 16);
    ctx.fillText(unicode ? String.fromCodePoint(code) : decoder.decode(new Uint8Array(bytes)), 0, 14);
    const rgba = ctx.getImageData(0, 0, 16, 16).data;
    for (let y = 0; y < 16; ++y) {
        for (let x = 0; x < (unicode ? 16 : bytes.length * 8); ++x) {
            if (rgba[(y * 16 + x) * 4 + 3] >= 96)
                HEAPU8[cell + (x >> 3) * 16 + y] |= 128 >> (x & 7);
        }
    }
});
#endif

namespace {
std::filesystem::path content_root = "/content";
std::filesystem::path save_root = "/user";
double now_ms() {
    using namespace std::chrono;
    return duration<double, std::milli>(steady_clock::now().time_since_epoch()).count();
}
std::unique_ptr<th03::app::ClassicRunner> runner;
std::unique_ptr<th03::app::ClassicAudioSession> audio;
std::vector<th03::present::ComposedPixel> pixels(th03::present::graphics_page_pixels);
std::array<std::uint32_t, th03::present::graphics_page_pixels> rgba{};
std::vector<th03::audio::PmdCanonicalStereoSample> samples;
std::vector<th03::audio::PmdCanonicalStereoSample> shot_samples;
std::vector<std::byte> replay_bytes;
std::vector<std::byte> match_header;
unsigned replay_serial = 0;
std::array<th03::app::ClassicAudioCommand,64> frame_commands{};
static_assert(sizeof(th03::app::ClassicAudioCommand) == 4);
std::size_t frame_command_count = 0;
bool deferred_audio = false;
bool silent_audio = false;
int music_external = 0;
int story_language = 0;
unsigned master_volume = 100, music_volume = 100, effect_volume = 100;
// ClassicRunner validates a strictly increasing host sample index, including
// replayed samples. Gameplay uses the restored process and room frame instead.
std::uint64_t tick = 0;
double visual_time = 0;
bool replaying_visual = false;
unsigned point_age = 99;
int scene = 0;
th03::host::SoloControls solo;
th03::host::MatchControls match;
struct HostSnapshot {
    th03::host::MatchControls controls;
    int scene, paused;
	int focus[2],x[2],y[2],touch_active[2],touch_unlimited[2],touch_x[2],touch_y[2];
	int surrender_request,surrender_allowed;unsigned seen,age;
	th03::eagler_visual::Checkpoint compositor;
};
std::array<HostSnapshot,16> hosts{};

constexpr std::uint32_t rgba_word(unsigned r, unsigned g, unsigned b) noexcept {
	return 0xff000000U | (b << 16) | (g << 8) | r;
}

// The Wasm canvas has one fixed RGBA layout. The runner has already composed
// the source surface; resolve its graphics and fixed TRAM colors in one pass.
void canvas_rgba(const th03::present::SourceSurface &surface) noexcept {
	constexpr auto text = [] {
		std::array<std::uint32_t, 8> colors{};
		for(unsigned i = 0; i < colors.size(); ++i)
			colors[i] = rgba_word(i & 2 ? 255 : 0, i & 4 ? 255 : 0, i & 1 ? 255 : 0);
		return colors;
	}();
	std::array<std::uint32_t, 16> graphics{};
	for(std::size_t i = 0; i < graphics.size(); ++i) {
		const auto color = surface.graphics_palette.colors[i];
		graphics[i] = rgba_word(color.r * 17U, color.g * 17U, color.b * 17U);
	}
	for(std::size_t i = 0; i < rgba.size(); ++i) {
		const auto pixel = surface.pixels[i];
		rgba[i] = pixel.layer == th03::present::ComposedPixelLayer::graphics ?
			graphics[pixel.value] : text[pixel.value];
	}
}

bool apply_audio(th03::app::ClassicAudioCommand command) {
	using enum th03::app::ClassicAudioCommandType;
	if(command.type == dispatch_effect) command.cue = th03::app::ClassicMusicCue::none;
	if(command.type == set_effect_volume) effect_volume = command.parameter;
	if(!audio->apply(command)) return false;
	return !music_external || audio->set_user_volumes(0, static_cast<std::uint8_t>(effect_volume)).has_value();
}
int drain() {
	while(auto command = runner->take_audio_command()) {
		if(frame_command_count == frame_commands.size()) return -30;
		frame_commands[frame_command_count++] = *command;
		if(!deferred_audio) {
			if(command->type == th03::app::ClassicAudioCommandType::set_music_volume) music_volume = command->parameter;
			if(!apply_audio(*command)) return -30;
		}
	}
	return 0;
}
}
th03::host::SoloControls& th03::host::Solo() { return solo; }
th03::host::MatchControls& th03::host::Match() { return match; }
void th03::host::SetVolumes(int music, int effects) {
    if (!::audio) return;
    music_volume = std::clamp(music, 0, 100);
    effect_volume = std::clamp(effects, 0, 100);
    (void)::audio->set_user_volumes(music_external ? 0 : music_volume, effect_volume);
}
void th03::host::SetPaths(const std::filesystem::path& content, const std::filesystem::path& save) {
    content_root = content;
    save_root = save;
}
extern "C" {
#ifdef __EMSCRIPTEN__
// Only the converted arguments cross back to JS. The controller history
// belongs to the same checkpoint as the native game and compositor.
EMSCRIPTEN_KEEPALIVE const int* th03_classic_prepare_solo(unsigned bits, int currentScene, unsigned options) {
    static std::array<int, 4> values;
    const bool transition = solo.playing != (currentScene == 9);
    const auto input = solo.Prepare(bits, currentScene, options);
    values = {input.first, input.system, input.charge, transition};
    return values.data();
}
EMSCRIPTEN_KEEPALIVE const int* th03_classic_menu() {
    static std::array<int, 3> values;
    values = {match.pause.owner, static_cast<int>(match.pause.choice), match.pause.allowed};
    return values.data();
}
EMSCRIPTEN_KEEPALIVE const int* th03_classic_prepare_pair(
    unsigned first, unsigned second, unsigned frame, int currentScene, int canSurrender, int restartVote
) {
    static std::array<int, 7> values;
    const auto [input, menu] = match.Prepare({first, second}, frame, currentScene, canSurrender, restartVote);
    values = {input.first, input.second, input.system, input.charge, menu.seat,
              static_cast<int>(menu.action), menu.restartRequested};
    return values.data();
}
#endif
EMSCRIPTEN_KEEPALIVE void th03_classic_reduced_flash(int enabled) {
    th03::eagler_options::reduced_flash = enabled != 0;
    if(runner) runner->set_reduced_flash(enabled != 0);
}
EMSCRIPTEN_KEEPALIVE unsigned th03_classic_options() {
	using namespace th03::eagler_options;
	return (rapid_fire ? 1U : 0U) | (focus_movement ? 2U : 0U) | (smooth_motion ? 4U : 0U) | (reduced_flash ? 8U : 0U);
}
EMSCRIPTEN_KEEPALIVE unsigned th03_classic_music_source() {
	return static_cast<unsigned>(th03::eagler_options::music_source);
}
EMSCRIPTEN_KEEPALIVE int th03_classic_present_phase() {
	if(scene != 9 || !th03::eagler_options::smooth_motion || th03_netplay_paused) return 256;
	constexpr double tick_ms = 1000.0 * 9328.0 / 526315.0;
	return static_cast<int>(std::clamp((now_ms() - visual_time) / tick_ms, 0.0, 1.0) * 256);
}
unsigned th03_classic_master_volume() { return master_volume; }
unsigned th03_classic_music_volume() { return music_volume; }
void th03_classic_external_music(int enabled) { music_external = enabled != 0; }
void th03_classic_story_language(int language) { story_language = language; }
EMSCRIPTEN_KEEPALIVE void th03_classic_room_preview(int enabled) { th03::eagler_options::room_preview = enabled != 0; }
int th03_classic_create_mode(bool versus,const th03::GameInit* checkpoint=nullptr) {
	#ifdef __EMSCRIPTEN__
    th03::runtime_font::Install(has_browser_text() ? browser_cell : nullptr);
#endif
    if(versus) th03::eagler_options::room_preview = false;
	th03::peer_poses::select(-1);
	hosts = {};
	solo = {};
	match = {};
	th03::eagler_visual::reset();
	replaying_visual = false;
	silent_audio = false;
	th03_capture_shot_owner = 0;
	shot_samples.clear();
	th03_room_replay = versus;
	runner.reset(); audio.reset(); if(!versus) th03_room_rank = -1; master_volume = music_volume = effect_volume = 100; th03_charge_enabled = 0; th03_charge_mode[0] = th03_charge_mode[1] = 0; th03_match_winner = -1; th03_match_serial = 0; tick = 0; samples.clear(); replay_bytes.clear(); replay_serial = 0; deferred_audio = false; frame_command_count = 0; point_age = 99; scene = 0; th03_netplay_paused = 0; th03_assist_focus = th03_assist_focus_p2 = 0; th03_assist_x = th03_assist_x2 = -1; th03_assist_y = th03_assist_y2 = -1;
	for(int seat = 0; seat < 2; ++seat) th03_touch_active[seat] = th03_touch_unlimited[seat] = th03_touch_x[seat] = th03_touch_y[seat] = 0;
	th03_surrender_request = th03_surrender_allowed = 0;
	th03::app::ClassicRunnerRequest request{};
	request.th03_direct_versus = versus;
    if(checkpoint)request.th03_initial_match=*checkpoint;
	if(versus) request.seed = th03_room_seed;
	request.content.data_root = content_root;
	request.content.main_executable = content_root / "MAIN.EXE";
	request.content.mainl_executable = content_root / "MAINL.EXE";
	request.content.op_executable = content_root / "OP.EXE";
	request.content.font_rom = content_root / "FONT.ROM";
	if(std::filesystem::exists(content_root / "TH3EN.DAT")) {
		request.content.language_overlay = content_root / "TH3EN.DAT";
	}
	th03::eagler_story::prepare(!versus || story_language == 3 || story_language == 4, content_root);
	request.content.new_classic_menu_assets = content_root / "PODDUI";
	request.content.replay_root = save_root / "REPLAY";
	request.content.config = save_root / "YUME.CFG";
	request.content.new_classic_settings = save_root / "PODD.CFG";
	request.content.score = save_root / "YUME.NEM";
	request.fm_available = true;
	// Packages without the New Classic font and selection bundle use the
    // upstream Classic profile. Never retry a rejected asset as a different version.
    const bool classic = !std::filesystem::exists(request.content.font_rom) &&
        !std::filesystem::exists(request.content.new_classic_menu_assets / "T3UFN001.BIN");
    request.experience = classic ? th03::app::ExperienceProfile::classic :
        th03::app::ExperienceProfile::new_classic;
	auto defaults = th03::app::new_classic_settings_defaults();
	defaults.options.reduced_flash = true;
	using th03::app::ClassicLanguage;
	th03::match_ui::font = nullptr;
	const auto language =
		story_language == 2 ? ClassicLanguage::english :
		story_language == 3 ? ClassicLanguage::chinese_simplified :
		story_language == 4 ? ClassicLanguage::chinese_traditional :
		ClassicLanguage::japanese;
	if(versus) request.th03_room_language = language;
	if(!versus) {
		if((language == ClassicLanguage::english && !request.content.language_overlay.empty()) ||
			th03::eagler_story::available(language)) {
			defaults.options.language = language;
		}
	}
	auto saved_settings = th03::app::load_new_classic_settings_store(
		request.content.new_classic_settings, request.content.config, defaults
	);
	if(!saved_settings) return -300 - static_cast<int>(saved_settings.error().code);
	th03::eagler_options::apply(saved_settings->settings.options);
	request.reduced_flash = !classic && saved_settings->settings.options.reduced_flash;
	master_volume = saved_settings->settings.master_volume_percent;
	music_volume = saved_settings->settings.music_volume_percent;
	effect_volume = saved_settings->settings.effect_volume_percent;
	auto created = th03::app::ClassicRunner::load(std::move(request));
	if(!created) {
        const auto& error = created.error();
        const auto detail = error.replay_patch_assets_error
            ? static_cast<int>(error.replay_patch_assets_error->code) : static_cast<int>(error.detail_code);
        return -1000 - static_cast<int>(error.code) * 100 - detail;
    }
	runner = std::move(*created);
    if(classic) runner->set_reduced_flash(saved_settings->settings.options.reduced_flash);
    if(checkpoint)scene=9;
	auto sound = th03::app::ClassicAudioSession::create({.data_root = content_root, .tick_rate = th03::app::pc98_24khz_nominal_tick_rate, .effects_follow_bgm = false, .music_volume_percent = static_cast<std::uint8_t>(music_external ? 0 : 100)});
	if(!sound) { runner.reset(); return -200 - static_cast<int>(sound.error().code); }
	audio = std::move(*sound);
	if(music_external && !audio->set_user_volumes(0,static_cast<std::uint8_t>(effect_volume))) return -30;
	return drain() == 0 ? 1 : -30;
}
int th03_classic_create() { return th03_classic_create_mode(false); }
int th03_classic_create_versus() { return th03_classic_create_mode(true); }
void th03_classic_room_seed(unsigned seed) { th03_room_seed = seed; }
int th03_classic_room_rank(int rank) { if(rank < 0 || rank > 3) return 0; th03_room_rank = rank; return 1; }
int th03_classic_step_pair(std::uint16_t input, std::uint16_t second, std::uint16_t system, std::uint8_t charge) {
	if(!runner || !audio) return -1;
	frame_command_count = 0;
	th03_shot_owner = 0;
	th03_semantic_boundary = 0;
	th03_charge_overflow = 0;
	for(int seat=0;seat<2;++seat) { th03_charge_reset[seat]=0; th03_charge_output[seat][0]=0; th03_charge_output[seat][1]=0; th03_charge_output[seat][2]=-1; th03_charge_output[seat][3]=0; }
	th03::app::LogicalTickInput sample{};
	sample.tick_index = tick++;
	sample.deadline_ns = tick * 17723000U;
	sample.input = {.p1 = input, .p2 = second, .system = system, .charge_mask = static_cast<std::uint8_t>(charge & 3U)};
	th03_assist_charge = charge & 3U;
	const auto previous_seen = th03_assist_seen;
	const auto previous_publication = th03::eagler_visual::publication;
	auto result = runner->consume(sample, audio->status());
	if(th03_charge_overflow) return -32;
	if(!result) return -100 - static_cast<int>(result.error().code);
	scene = static_cast<int>(result->pixel_oracle_identity.scene);
	// Historical draws rebuild compositing data, but only a new live tick
	// restarts the interpolation clock. A rejected prediction never does.
	if(!replaying_visual && previous_publication != th03::eagler_visual::publication &&
		(!th03_semantic_speculative || (result->status == th03::app::ClassicRunnerStatus::running &&
			!th03_semantic_boundary && scene == 9 && !th03_netplay_paused)))
		visual_time = now_ms();
	if(auto volume = runner->take_new_classic_master_volume_update()) master_volume = *volume;
	if(!th03_semantic_speculative) if(auto replay = runner->take_completed_replay()) {
		auto encoded = th03::formats::write_v14_replay(*replay);
		if(encoded) { replay_bytes = std::move(*encoded); ++replay_serial; }
		else if(!th03_room_replay) return -31;
	}
	point_age = th03_assist_seen != previous_seen ? 0 : (point_age < 99 ? point_age + 1 : 99);
	if(drain() != 0) return -30;
	if(deferred_audio) return static_cast<int>(result->status);
	auto rendered = audio->advance_tick(!silent_audio);
	if(!rendered) return -200 - static_cast<int>(rendered.error().code);
	samples.assign(rendered->canonical_frames.begin(), rendered->canonical_frames.end());
	return static_cast<int>(result->status);
}
void th03_classic_charge_enable(int enabled) { th03_charge_enabled = enabled != 0; th03_charge_mode[0]=th03_charge_mode[1]=0; }
void th03_classic_charge_set(int seat, int mode, int charge, int ready, int released, int flags) {
	if(seat<0 || seat>1) return;
	th03_charge_mode[seat] = mode;
	th03_charge_input[seat][0]=charge; th03_charge_input[seat][1]=ready; th03_charge_input[seat][2]=released; th03_charge_input[seat][3]=flags;
}
int th03_classic_charge_get(int seat,int field) { return seat>=0 && seat<2 && field>=0 && field<4 ? th03_charge_output[seat][field] : -1; }
int th03_classic_step(std::uint16_t input, std::uint16_t system, std::uint8_t charge) { return th03_classic_step_pair(input, 0, system, charge); }
EMSCRIPTEN_KEEPALIVE void th03_classic_peer_seat(int seat) {
	th03::peer_poses::select(seat);
}
EMSCRIPTEN_KEEPALIVE void th03_classic_peer_frame(int frame, int cursor) {
	th03::peer_poses::frame = frame;
	th03::peer_poses::cursor = cursor;
}
EMSCRIPTEN_KEEPALIVE int th03_classic_peer_shown() {
	return scene == 9 && th03_surrender_allowed ? th03::peer_poses::shown : -1;
}
EMSCRIPTEN_KEEPALIVE const std::byte* th03_classic_present(int phase) {
	if(!runner) return nullptr;
	auto surface = runner->compose_shown_surface(std::span<th03::present::ComposedPixel, th03::present::graphics_page_pixels>(pixels.data(), pixels.size()));
	if(!surface) return nullptr;
	canvas_rgba(*surface);
	const auto bytes = std::as_writable_bytes(std::span{rgba});
	th03::eagler_visual::render(*surface, bytes, std::clamp(phase, 0, 256));
	return bytes.data();
}
const std::byte* th03_classic_pixels() { return th03_classic_present(256); }
unsigned th03_classic_match_serial() { return th03_match_serial; }
int th03_classic_match_winner() { return th03_match_winner; }
unsigned th03_classic_replay_serial() { return replay_serial; }
const std::byte* th03_classic_replay_data() { return replay_bytes.data(); }
unsigned th03_classic_replay_size() { return static_cast<unsigned>(replay_bytes.size()); }
EMSCRIPTEN_KEEPALIVE unsigned th03_classic_match_header(){
    match_header.clear();const auto* source=th03_semantic_match_recording();
    if(!source||!source->metadata||!source->session.sample_count||source->checkpoints.empty())return 0;
    auto document=*source;document.checkpoints.resize(1);document.expected_round_splits.clear();
    std::erase_if(document.session.records,[](const auto& record){
        const auto* input=std::get_if<th03::replay::InputSample>(&record);return !input||input->frame_index!=0;
    });
    document.session.sample_count=1;document.metadata->sample_count=1;document.metadata->final_frame_count=1;
    auto bytes=th03::formats::write_v14_replay(document);
    if(!bytes||!th03::formats::parse_v14_replay(*bytes))return 0;
    match_header=std::move(*bytes);return static_cast<unsigned>(match_header.size());
}
EMSCRIPTEN_KEEPALIVE const std::byte* th03_classic_match_header_data(){return match_header.data();}
EMSCRIPTEN_KEEPALIVE int th03_classic_open_match_header(const std::byte* bytes,unsigned size){
    if(!bytes||!size||size>16384)return 0;
    auto document=th03::formats::parse_v14_replay(std::span<const std::byte>(bytes,size));
    if(!document||!document->metadata||document->metadata->game_mode!=th03::game_mode::vs_1p_2p||document->checkpoints.empty())return 0;
    return th03_classic_create_mode(true,&document->checkpoints[0].init);
}
const void* th03_classic_audio() { return samples.data(); }
int th03_classic_audio_frames() { return static_cast<int>(samples.size()); }
void th03_classic_defer_audio() { deferred_audio = true; }
EMSCRIPTEN_KEEPALIVE void th03_classic_silent_audio(int value) { silent_audio = value != 0; }
EMSCRIPTEN_KEEPALIVE int th03_classic_prepare_shot() {
	using namespace th03::app;
	auto preview = ClassicAudioSession::create({.data_root = content_root,
		.tick_rate = pc98_24khz_nominal_tick_rate, .bgm_active = false, .effects_follow_bgm = false,
		.music_volume_percent = 0, .effect_volume_percent = static_cast<std::uint8_t>(effect_volume)});
	if(!preview) return 0;
	auto &voice = **preview;
	if(!voice.apply({.type = ClassicAudioCommandType::load_song, .cue = ClassicMusicCue::character_select}) ||
		!voice.apply({.type = ClassicAudioCommandType::play_song, .cue = ClassicMusicCue::character_select}) ||
		!voice.apply({.type = ClassicAudioCommandType::dispatch_effect, .parameter = 1})) return 0;
	shot_samples.clear();
	do {
		auto rendered = voice.advance_tick();
		if(!rendered) return 0;
		shot_samples.insert(shot_samples.end(), rendered->canonical_frames.begin(), rendered->canonical_frames.end());
	} while(voice.effect_active());
	th03_capture_shot_owner = 1;
	return static_cast<int>(shot_samples.size());
}
EMSCRIPTEN_KEEPALIVE const void* th03_classic_shot_audio() { return shot_samples.data(); }
void th03_classic_speculative(int value, int replaying) {
	th03_semantic_speculative = value != 0;
	replaying_visual = replaying != 0;
}
int th03_classic_boundary() { return th03_semantic_boundary; }
void* th03_classic_audio_commands() { return frame_commands.data(); }
int th03_classic_audio_command_count() { return static_cast<int>(frame_command_count); }
int th03_classic_audio_commit(int count) {
	if(!audio || count < 0 || count > static_cast<int>(frame_commands.size())) return -1;
	for(int i=0;i<count;i++) if(!apply_audio(frame_commands[static_cast<std::size_t>(i)])) return -30;
	auto rendered=audio->advance_tick(); if(!rendered) return -200-static_cast<int>(rendered.error().code);
	samples.assign(rendered->canonical_frames.begin(),rendered->canonical_frames.end());return 0;
}
void th03_classic_assist(int focus) { th03_assist_focus = focus != 0; }
void th03_classic_assist_pair(int p1, int p2) { th03_assist_focus = p1 != 0; th03_assist_focus_p2 = p2 != 0; }
int th03_classic_capture(int slot) {
	if(slot<0||slot>=16||!th03_semantic_capture(slot))return 0;
	auto &s=hosts[static_cast<std::size_t>(slot)];
	th03::eagler_visual::capture(s.compositor);
	s.controls = match; s.scene = scene; s.paused = th03_netplay_paused;
	s.focus[0]=th03_assist_focus;s.focus[1]=th03_assist_focus_p2;s.x[0]=th03_assist_x;s.y[0]=th03_assist_y;s.x[1]=th03_assist_x2;s.y[1]=th03_assist_y2;
	for(int i=0;i<2;i++){s.touch_active[i]=th03_touch_active[i];s.touch_unlimited[i]=th03_touch_unlimited[i];s.touch_x[i]=th03_touch_x[i];s.touch_y[i]=th03_touch_y[i];}
	s.surrender_request=th03_surrender_request;s.surrender_allowed=th03_surrender_allowed;s.seen=th03_assist_seen;s.age=point_age;return 1;
}
int th03_classic_restore(int slot) {
	if(slot<0||slot>=16)return 0;
	const auto &s=hosts[static_cast<std::size_t>(slot)];
	if(!th03_semantic_restore(slot, &s.compositor))return 0;
	match = s.controls; scene = s.scene; th03_netplay_paused = s.paused;
	th03_assist_focus=s.focus[0];th03_assist_focus_p2=s.focus[1];th03_assist_x=s.x[0];th03_assist_y=s.y[0];th03_assist_x2=s.x[1];th03_assist_y2=s.y[1];
	for(int i=0;i<2;i++){th03_touch_active[i]=s.touch_active[i];th03_touch_unlimited[i]=s.touch_unlimited[i];th03_touch_x[i]=s.touch_x[i];th03_touch_y[i]=s.touch_y[i];}
	th03_surrender_request=s.surrender_request;th03_surrender_allowed=s.surrender_allowed;th03_assist_seen=s.seen;point_age=s.age;return 1;
}
EMSCRIPTEN_KEEPALIVE void th03_classic_release_visual(int slot) {
	hosts[static_cast<std::size_t>(slot)].compositor = {};
}
void th03_classic_touch(int seat, int active, int begin, int unlimited, int x, int y) {
	if(seat < 0 || seat > 1) return;
	if(!active || begin) { th03_touch_x[seat]=0; th03_touch_y[seat]=0; }
	th03_touch_active[seat]=active != 0; th03_touch_unlimited[seat]=unlimited != 0;
	if(active) { th03_touch_x[seat]=std::clamp(th03_touch_x[seat]+x,-8192,8191); th03_touch_y[seat]=std::clamp(th03_touch_y[seat]+y,-8192,8191); }
}
int th03_classic_point_x() { return point_age < 4 ? th03_assist_x : -1; }
int th03_classic_point_y() { return point_age < 4 ? th03_assist_y : -1; }
int th03_classic_point_x2() { return scene == 9 ? th03_assist_x2 : -1; }
int th03_classic_point_y2() { return scene == 9 ? th03_assist_y2 : -1; }
int th03_classic_scene() { return scene; }
void th03_classic_start_versus() { (void)th03_classic_create_versus(); }
int th03_classic_boot_state() { return 0; }
int th03_classic_paused() { return th03_netplay_paused; }
int th03_classic_surrender_allowed() { return th03_surrender_allowed; }
void th03_classic_surrender(int seat, int match) { if(seat >= 0 && seat < 2) th03_surrender_request = 1 + seat + (match ? 2 : 0); }
void th03_classic_destroy() { hosts = {}; th03::eagler_visual::reset(); runner.reset(); audio.reset(); samples.clear(); }
}
