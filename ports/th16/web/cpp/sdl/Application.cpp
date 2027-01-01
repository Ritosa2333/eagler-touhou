#include "Application.hpp"
#include "RuntimePaths.hpp"

#include "../game/ScancodeMap.hpp"
#include "../game/TitleScene.hpp"
#include <eagler/input/BrowserGamepad.hpp>
#include <eagler/io/SdlReadFile.hpp>
#ifndef __EMSCRIPTEN__
#include <eagler/audio/LauncherVolume.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#endif

#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#ifndef __EMSCRIPTEN__
// 只有原生拖入回放的导入读写文件系统；浏览器不把这两组声明带进 Web 单元
#include <filesystem>
#include <fstream>
#endif

#if defined(__EMSCRIPTEN__) || defined(TH16_HAS_SDL)
#include <SDL3/SDL.h>
#endif

namespace th16::sdl {

namespace {
std::uint64_t touch_time_ms() {
    return std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count();
}
constexpr u32 movement_keys = InputState::kLeft | InputState::kRight | InputState::kUp | InputState::kDown;

// 分段耗时用的单调时钟（纳秒）；浏览器不采集，恒为 0
u64 host_now_ns() {
#ifndef __EMSCRIPTEN__
    return SDL_GetTicksNS();
#else
    return 0;
#endif
}

#ifndef __EMSCRIPTEN__
// 0x451560 的 FindFirstFileA("th16_ud*.rpy")：'?' 在扩展名前匹配 0..1 个字符，目录枚举再放宽到 4 个
bool user_replay_name(const std::string& name) {
    return name.size() >= 11 && name.size() <= 15 && name.compare(0, 7, "th16_ud") == 0 &&
           name.compare(name.size() - 4, 4, ".rpy") == 0;
}
#endif

void present_frame(Application& app) {
#if TH_ENABLE_THPRAC
    app.practice.render(app);
    const auto before = app.graphics.backend.stats.presentations;
#endif
    app.graphics.present();
#if TH_ENABLE_THPRAC
    if (app.graphics.backend.stats.presentations != before) app.practice.presented();
#endif
}
}  // namespace

Application::~Application() {
#ifndef __EMSCRIPTEN__
    if (gamepad) SDL_CloseGamepad(gamepad);
    eagler::input::CloseGamepads();
#ifdef EAGLER_NATIVE_TOUCH
    eagler::touch::Shutdown();
#endif
#endif
#if TH_ENABLE_THPRAC
    practice.shutdown();
#endif
}

// 0x401d50 / 0x402130：物理键盘（SDL）与启动器托管键（DOM code）先折成 DIK 快照，再按 DirectInput 分支合成输入位；
// 手柄：0x401c30 按钮快照交给 GameSession（0x4018e0 按表合成），左摇杆按原版“中心 ± 1/4 量程”阈值出方向位；
// 原版不读 POV 帽，这里把 SDL 标准布局的十字键一并映射到方向（现代手柄十字键多报为帽）
void Application::sample_input() {
    u8 keys[256];
    std::memcpy(keys, hosted_keys, sizeof(keys));
    u32 held = 0;
    u32 buttons = 0;
#if defined(__EMSCRIPTEN__) || defined(TH16_HAS_SDL)
#ifndef __EMSCRIPTEN__
    // Browser keys have one owner: the DOM/launcher bridge. SDL may retain a
    // pre-launch keydown whose keyup the bridge consumes, masking later edges.
#ifdef EAGLER_NATIVE_TOUCH
    if (eagler::touch::SetGameState(session.game.mode == 1, false, false)) touch_controls.cancel();
    // While the settings panel owns input, a temporarily disabled firing
    // toggle must not become a Z edge on the title or in dialogue.
    if (eagler::touch::CapturesInput()) {
        touch_controls.cancel();
        eagler::input::Keyboard().Clear();
        eagler::input::Gamepads().Sample(0, false);
        std::memset(session.keyboard_state, 0, sizeof(session.keyboard_state));
        session.host_input = session.pad_buttons = 0;
        session.host_touch = {};
        return;
    }
    eagler::touch::SyncControls(touch_controls);
    if (eagler::touch::KeyDown('C')) keys[0x2e] = 0x80;
    if (eagler::touch::KeyDown('R')) keys[0x13] = 0x80;
#endif
    if (const bool* physical = eagler::input::GameplayKeys(false)) {
        for (int i = 0; i < SDL_SCANCODE_COUNT; ++i) {
            if (!physical[i]) continue;
            const i16 di = sdl_to_di(SDL_Scancode(i));
            if (di >= 0) keys[di] = 0x80;
        }
    }
#endif
    if (gamepad == nullptr
#ifndef __EMSCRIPTEN__
        && !eagler::input::Gamepads().Enabled()
#endif
    ) {
        int count = 0;
        if (SDL_JoystickID* ids = SDL_GetGamepads(&count)) {
            if (count > 0) gamepad = SDL_OpenGamepad(ids[0]);
            SDL_free(ids);
        }
    } else if (gamepad && !SDL_GamepadConnected(gamepad)) {
        SDL_CloseGamepad(gamepad);
        gamepad = nullptr;
    }
    const bool accepts_gamepad =
#if TH_ENABLE_THPRAC
        practice.accepts_gamepad();
#else
        true;
#endif
#ifdef __EMSCRIPTEN__
    const int mapped_pad = accepts_gamepad ? eagler::input::BrowserGamepadState() : -1;
#else
    const int mapped_pad = eagler::input::GameplayPad(-1);
#endif
    if (mapped_pad >= 0) {
        eagler::input::ApplyGamepadScanKeys(keys, mapped_pad);
    } else if (accepts_gamepad && gamepad != nullptr) {
        for (int i = 0; i < SDL_GAMEPAD_BUTTON_COUNT && i < 32; ++i) {
            if (SDL_GetGamepadButton(gamepad, SDL_GamepadButton(i))) buttons |= 1u << i;
        }
        const i32 x = SDL_GetGamepadAxis(gamepad, SDL_GAMEPAD_AXIS_LEFTX);
        const i32 y = SDL_GetGamepadAxis(gamepad, SDL_GAMEPAD_AXIS_LEFTY);
        if (x < -16384) held |= InputState::kLeft;
        if (x > 16384) held |= InputState::kRight;
        if (y < -16384) held |= InputState::kUp;
        if (y > 16384) held |= InputState::kDown;
        if (SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_DPAD_UP)) held |= InputState::kUp;
        if (SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_DPAD_DOWN)) held |= InputState::kDown;
        if (SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_DPAD_LEFT)) held |= InputState::kLeft;
        if (SDL_GetGamepadButton(gamepad, SDL_GAMEPAD_BUTTON_DPAD_RIGHT)) held |= InputState::kRight;
    }
#endif
    const u32 physical = keyboard_input_bits(keys);
    const u32 pad = session.globals.pad_input_bits(buttons);
    const u32 other_input = physical | pad | held;
    const auto state = touch_state();
    const auto touch = touch_controls.sample(state, touch_time_ms(),
                                             (other_input & InputState::kSlow) != 0,
                                             (other_input & movement_keys) != 0);
    if (touch.keys[90]) held |= InputState::kShot;
    if (touch.keys[88]) held |= InputState::kBomb;
    if (touch.keys[16]) held |= InputState::kSlow;
    if (touch.keys[17]) held |= InputState::kSkip;
    if (touch.keys[27]) held |= InputState::kEscape;
    if (touch.keys[37]) held |= InputState::kLeft;
    if (touch.keys[38]) held |= InputState::kUp;
    if (touch.keys[39]) held |= InputState::kRight;
    if (touch.keys[40]) held |= InputState::kDown;
    PlayerTouch target;
    if (touch.motion && ((other_input | held | session.injected_input) & movement_keys) == 0 &&
        std::isfinite(touch.x) && std::isfinite(touch.y)) {
        target = {touch.motion == 2 ? PlayerTouch::Unlimited : PlayerTouch::Limited,
                  i32(std::clamp(touch.x, state.min_x, state.max_x) * 128.f),
                  i32(std::clamp(touch.y, state.min_y, state.max_y) * 128.f)};
    }
#if TH_ENABLE_THPRAC
    practice.poll(*this, keys, held | pad | physical);
    if (practice.captures_input()) {
        std::memset(keys, 0, sizeof(keys));
        held = buttons = 0;
        target = {};
    } else if (session.globals.practice_tools && session.supervisor.current == SceneId::Game &&
               (session.game.flags & GameManager::kMenuOpen) == 0) {
        u8 vk[256]{};
        vk['A'] = keys[0x1e];
        vk['Z'] = (physical | held | pad) & InputState::kShot ? 0x80 : 0;
        vk['X'] = (physical | held | pad) & InputState::kBomb ? 0x80 : 0;
        vk['C'] = (physical | held | pad) & InputState::kRelease ? 0x80 : 0;
        vk['D'] = keys[0x20]; vk['Q'] = keys[0x10]; vk['R'] = keys[0x13];
        vk[27] = keys[0x01];
        vk[160] = (physical | held | pad) & InputState::kSlow ? 0x80 : 0;
        practice.input.apply(vk);
        keys[0x2c] = keys[0x2d] = keys[0x2e] = keys[0x2a] = keys[0x36] = 0;
        held = (held | pad) & ~(InputState::kShot | InputState::kBomb | InputState::kRelease | InputState::kSlow);
        buttons = 0;
        if (vk['Z']) held |= InputState::kShot;
        if (vk['X']) held |= InputState::kBomb;
        if (vk['C']) held |= InputState::kRelease | InputState::kSkip;
        if (vk[160] || vk[161]) held |= InputState::kSlow;
        practice.key_monitor.record({0x8, 0x200, 0xa00}, held | keyboard_input_bits(keys));
    }
#endif
    std::memcpy(session.keyboard_state, keys, sizeof(keys));
    session.host_input = held | keyboard_input_bits(keys);
    session.host_touch = target;
    session.pad_buttons = buttons;
#ifndef __EMSCRIPTEN__
    if (replay_benchmark) {
        // 回放只读录像里的输入：物理键盘、手柄与触屏采样都不进快照
        std::memset(session.keyboard_state, 0, sizeof(session.keyboard_state));
        session.host_input = 0;
        session.pad_buttons = 0;
        session.host_touch = {};
    }
#endif
}

void Application::set_hosted_key(const char* dom_code, bool down) {
    const i16 di = dom_code_to_di(dom_code);
    if (di >= 0) hosted_keys[di] = down ? 0x80 : 0;
#if TH_ENABLE_THPRAC
    practice.key(di, down);
#endif
}

void Application::clear_hosted_keys() {
    std::memset(hosted_keys, 0, sizeof(hosted_keys));
    touch_controls.cancel();
#if TH_ENABLE_THPRAC
    practice.clear();
#endif
}

touhou::input::TouchState Application::touch_state() const {
    touhou::input::TouchState state;
    const auto& game = session.game;
    if (session.supervisor.current != SceneId::Game || (game.flags & GameManager::kMenuOpen)) return state;
    if (game.mode == 1) {
        state.context = 3;
        return state;
    }
    const auto& player = game.player;
    state.context = game.gui.dialogue ? 2 : 1;
    state.instance = session.globals.stage;
    state.ready = session.game_live && game.player_live && !(game.flags & GameManager::kLoading) &&
                  player.state == Player::kNormal;
    state.x = player.pos.x;
    state.y = player.pos.y;
    state.min_x = PlayerTouch::kMinX / 128.f;
    state.max_x = PlayerTouch::kMaxX / 128.f;
    state.min_y = PlayerTouch::kMinY / 128.f;
    state.max_y = PlayerTouch::kMaxY / 128.f;
    state.fast = float(player.speed) / 128.f;
    state.slow = float(player.speed_focus) / 128.f;
    return state;
}

void Application::touch_pointer(unsigned type, int id, float x, float y) {
#if TH_ENABLE_THPRAC
    if (practice.touch(type, id, x * 640.f, y * 480.f) || practice.captures_input()) return;
#endif
    const bool slow = (keyboard_input_bits(hosted_keys) & InputState::kSlow) != 0;
    touch_controls.pointer(type, id, x, y, touch_time_ms(), touch_state(), slow);
}

bool Application::initialize(const char* archive_path, u32 render_scale, const char* replay, unsigned replay_stage) {
    if (initialized) return true;
#ifndef __EMSCRIPTEN__
    // 原生：语言包随数据目录，成绩 / 配置 / 回放写存档目录，OGG 乐曲取 --music-dir 或数据目录的 music/
    session.localization.root = paths::language_root() + "/";
    session.save_directory = paths::saves;
    if (music_directory.empty()) music_directory = paths::music_directory();
#endif
    if (!eagler::io::ReadSdlFile(archive_path, archive_bytes, UINT32_MAX)) { failure = std::string("cannot read ") + archive_path; return false; }
    if (!session.open(archive_bytes.data(), u32(archive_bytes.size()))) { failure = session.failure; return false; }
    session.localization.load();
    session.measure_dialogue = [this](std::string_view text, i32 font, i32 width, i32 height) {
        return fonts.measure_dialogue(text, font, width, height);
    };
    // 0x44af80 demo 路径相对游戏目录：demo/demoN.rpy（与 th16.dat 同级）
    if (const char* slash = std::strrchr(archive_path, '/')) {
        session.demo_directory.assign(archive_path, slash);
    } else if (const char* slash = std::strrchr(archive_path, '\\')) {
        session.demo_directory.assign(archive_path, slash);
    } else {
        session.demo_directory = ".";
    }
    // 0x4497e0：scoreth16.dat 在游戏目录（0x479a65 切到该目录后相对路径读写）；0x43c050：th16.cfg 同目录
    session.score_path = session.replay_directory() + "/scoreth16.dat";
    session.config_path = session.replay_directory() + "/th16.cfg";
    session.load_config();
#ifndef __EMSCRIPTEN__
    eagler::audio::launcherVolume.Load(session.globals.bgm_volume, session.globals.se_volume);
    session.music.volume = session.globals.bgm_volume;
    session.sound.master_volume = session.globals.se_volume;
#endif
    graphics.animations = &session.animations;
    if (!graphics.initialize(render_scale)) { failure = graphics.error; return false; }
#if TH_ENABLE_THPRAC
    if (!practice.initialize(*this)) return false;
#endif

    session.attach_device(&graphics);
#if defined(__EMSCRIPTEN__) || defined(TH16_HAS_SDL)
    // 0x401c30 手柄：无手柄或子系统不可用时不致命，按钮位图保持 0
    if (!SDL_InitSubSystem(SDL_INIT_GAMEPAD)) std::fprintf(stderr, "th16: gamepad disabled: %s\n", SDL_GetError());
#endif
    // 原版 SoundManager（DAT_004d9e10）的 DirectSound 侧：thbgm.dat 与 th16.dat 同目录（0x43adc0 以 "thbgm.dat" 打开）
    audio.thbgm_path = session.demo_directory + "/thbgm.dat";
    audio.music_directory = music_directory.empty() ? session.demo_directory + "/music" : music_directory;
    audio.music = &session.music;
    // 打不开音频时逻辑（命令队列 / 音效队列）照常推进，只是无输出——与 harness 同口径，逐帧行为不变
    if (audio.initialize(session.archive())) {
        session.sound.output = &audio.sfx_output();
        session.music.output = &audio.music_output();
    } else {
        std::fprintf(stderr, "th16: audio disabled: %s\n", audio.error.c_str());
    }
    session.on_loaded = [this](AnmResource& res) -> bool {
        graphics.unload(res);
        if (!graphics.preload(res)) { failure = graphics.error; session.failure = graphics.error; return false; }
        return true;
    };
    session.on_before_draw = [this]() {
        fonts.flush(graphics, session.animations, session.text_into_texture);
    };

#ifndef __EMSCRIPTEN__
    if (replay != nullptr) {
        // 回放验收：不进启动幕与标题，按录像开局关卡直接进场景 7
        replay_benchmark = true;
        if (!session.start_replay_file(replay, replay_stage)) { failure = std::string("cannot start replay ") + replay + ": " + session.failure; return false; }
        initialized = true;
        return true;
    }
#endif
    if (!session.begin_boot(render_scale == 2)) { failure = session.failure; return false; }
    initialized = true;
    return true;
}

bool Application::step(FrameTiming* timing) {
    if (!initialized) return false;
    u64 began = host_now_ns();
    sample_input();
    if (!session.logic_step()) { failure = session.failure; return false; }
    if (timing != nullptr) {
        timing->update_draw = host_now_ns() - began;
        began = host_now_ns();
    }
    audio.pump();
    if (timing != nullptr) {
        timing->audio = host_now_ns() - began;
        began = host_now_ns();
    }
    present_frame(*this);
    if (timing != nullptr) timing->present = host_now_ns() - began;
    ++frames;
    if (!graphics.error.empty()) failure = graphics.error;
    return failure.empty();
}

bool Application::step_at(double wall_seconds, FrameTiming* timing) {
    if (!initialized) return false;
    u64 began = host_now_ns();
#if TH_ENABLE_THPRAC
    const u32 steps = clock.begin_frame(wall_seconds, practice.frames_per_second(session.game.mode == 1, session.host_input));
#else
    const u32 steps = clock.begin_frame(wall_seconds);
#endif
#ifndef __EMSCRIPTEN__
    // 回放验收不接墙钟：与 oracle / WASI harness 同一口径（无 FPS 文字、无实时计时），各平台走同一条代码路径
    if (replay_benchmark) session.wall_clock_seconds = -1.0;
    else
#endif
        session.wall_clock_seconds = wall_seconds;
    for (u32 i = 0; i < steps; ++i) {
        sample_input();
        // 合成链 0x38 每步完整清除后备缓冲色彩，本次回调只呈现最后一步。
        // 练习加速时保留绘制链的状态更新、场地纹理合成，以及共享深度缓冲写入。
        const bool skip_backbuffer_color = i + 1 < steps && session.game_live &&
            session.supervisor.current == SceneId::Game &&
            session.supervisor.requested == SceneId::Game && session.globals.scene_request < 0 &&
            (session.game.flags & (GameManager::kLoading | GameManager::kMenuOpen | GameManager::kStageTransition)) == 0;
        graphics.set_skip_backbuffer_color(skip_backbuffer_color);
        const bool advanced = session.logic_step();
        graphics.set_skip_backbuffer_color(false);
        if (!advanced) { failure = session.failure; return false; }
    }
    if (timing != nullptr) {
        timing->update_draw = host_now_ns() - began;
        began = host_now_ns();
    }
    audio.pump();
    if (timing != nullptr) {
        timing->audio = host_now_ns() - began;
        began = host_now_ns();
    }
    if (steps != 0) {
        present_frame(*this);
    }
    if (timing != nullptr) timing->present = host_now_ns() - began;
    ++frames;
    if (!graphics.error.empty()) failure = graphics.error;
    return failure.empty();
}

#ifndef __EMSCRIPTEN__
bool Application::handle_event(const SDL_Event& event) {
    if (event.type == SDL_EVENT_QUIT || event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED) return false;
    switch (event.type) {
    case SDL_EVENT_WINDOW_FOCUS_LOST:
        // 失焦：物理键盘复位、托管键与触屏清空；Option 的失焦自动暂停仍由游戏按键盘快照自己判断
        SDL_ResetKeyboard();
        clear_hosted_keys();
        break;
    case SDL_EVENT_DROP_FILE:
        if (event.drop.data != nullptr) import_replay(event.drop.data);
        break;
    default:
        break;
    }
    return true;
}

bool Application::gameplay_active() const {
    const GameManager& game = session.game;
    return session.game_live && session.supervisor.current == SceneId::Game &&
           session.supervisor.requested == SceneId::Game && game.player_live &&
           (game.flags & (GameManager::kLoading | GameManager::kMenuOpen | GameManager::kStageTransition)) == 0;
}

// 拖入的回放进存档目录的 replay/：标题 Replay 画面每次打开都按 0x451560 重新扫描该目录
void Application::import_replay(const char* path) {
    namespace fs = std::filesystem;
    const fs::path source = fs::u8path(path);
    std::string name = source.filename().u8string();
    if (!user_replay_name(name)) {
        // 不合命名规则的文件按内容起名：同一文件重复拖入落在同一个槽
        std::ifstream file(source, std::ios::binary);
        u32 hash = 2166136261u;
        for (char byte; file.get(byte);) { hash ^= u8(byte); hash *= 16777619u; }
        if (!file.eof()) { std::fprintf(stderr, "th16: cannot read replay %s\n", path); return; }
        char derived[32];
        std::snprintf(derived, sizeof derived, "th16_ud%04x.rpy", hash);
        name = derived;
    }
    const fs::path target = fs::u8path(paths::save("replay")) / name;
    std::error_code error;
    const bool already_there = fs::equivalent(source, target, error);
    error.clear();
    if (!already_there) {
        fs::create_directories(target.parent_path(), error);
        if (!error) fs::copy_file(source, target, fs::copy_options::overwrite_existing, error);
        if (error) { std::fprintf(stderr, "th16: cannot import replay %s: %s\n", path, error.message().c_str()); return; }
    }
    std::printf("TH16_REPLAY_IMPORT %s\n", target.u8string().c_str());
}
#endif
}  // namespace th16::sdl
