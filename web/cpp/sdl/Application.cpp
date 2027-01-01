#include "Application.hpp"

#include "../game/ScancodeMap.hpp"
#include "../game/TitleScene.hpp"
#include <eagler/input/BrowserGamepad.hpp>
#if TH16_MULTIPLAYER
#include <eagler/netplay/RoomRestartVote.hpp>
#include <eagler/netplay/FrameBudget.hpp>
#endif

#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <new>

#if defined(__EMSCRIPTEN__) || defined(TH16_HAS_SDL)
#include <SDL3/SDL.h>
#endif

namespace th16::sdl {

namespace {
bool read_file(const char* path, std::vector<u8>& out) {
    FILE* f = std::fopen(path, "rb");
    if (!f) return false;
    std::fseek(f, 0, SEEK_END);
    const long size = std::ftell(f);
    std::fseek(f, 0, SEEK_SET);
    out.resize(size_t(size));
    const size_t got = std::fread(out.data(), 1, out.size(), f);
    std::fclose(f);
    return got == out.size();
}

std::uint64_t monotonic_us() {
    return std::chrono::duration_cast<std::chrono::microseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count();
}
constexpr u32 movement_keys = InputState::kLeft | InputState::kRight | InputState::kUp | InputState::kDown;

}  // namespace

Application::~Application() {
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
    int n = 0;
    if (const bool* physical = SDL_GetKeyboardState(&n)) {
        for (int i = 0; i < n && i < SDL_SCANCODE_COUNT; ++i) {
            if (!physical[i]) continue;
            const i16 di = sdl_to_di(SDL_Scancode(i));
            if (di >= 0) keys[di] = 0x80;
        }
    }
#endif
    if (gamepad == nullptr) {
        int count = 0;
        if (SDL_JoystickID* ids = SDL_GetGamepads(&count)) {
            if (count > 0) gamepad = SDL_OpenGamepad(ids[0]);
            SDL_free(ids);
        }
    } else if (!SDL_GamepadConnected(gamepad)) {
        SDL_CloseGamepad(gamepad);
        gamepad = nullptr;
    }
    const bool accepts_gamepad =
#if TH_ENABLE_THPRAC
        practice.accepts_gamepad();
#else
        true;
#endif
    const int mapped_pad = accepts_gamepad ? eagler::input::BrowserGamepadState() : -1;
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
    const auto touch = touch_controls.sample(state, monotonic_us() / 1000,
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
        practice.key_monitor.record(16, held | keyboard_input_bits(keys));
    }
#endif
    std::memcpy(session.keyboard_state, keys, sizeof(keys));
    session.host_input = held | keyboard_input_bits(keys);
    session.host_touch = target;
    session.pad_buttons = buttons;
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
    if (session.ending_live) {
        state.context = 2;
        return state;
    }
    const auto& game = session.game;
    if (session.supervisor.current != SceneId::Game || (game.flags & GameManager::kMenuOpen)) return state;
    if (game.mode == 1) {
        state.context = 3;
        return state;
    }
#if TH16_MULTIPLAYER
    const Player* local = session.globals.pilots[room.local()];
    if (!local || session.globals.stock(room.local()).eliminated) return state;
    const auto& player = *local;
#else
    const auto& player = game.player;
#endif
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
    touch_controls.pointer(type, id, x, y, monotonic_us() / 1000, touch_state(), slow);
}

bool Application::initialize(const char* archive_path, u32 render_scale) {
    if (initialized) return true;
    if (!read_file(archive_path, archive_bytes)) { failure = std::string("cannot read ") + archive_path; return false; }
    // 0x44af80 demo 路径相对游戏目录：demo/demoN.rpy（与 th16.dat 同级）
    if (const char* slash = std::strrchr(archive_path, '/')) {
        session.demo_directory.assign(archive_path, slash);
    } else if (const char* slash = std::strrchr(archive_path, '\\')) {
        session.demo_directory.assign(archive_path, slash);
    } else {
        session.demo_directory = ".";
    }
    return start_session(render_scale);
}

bool Application::start_session(u32 render_scale) {
    if (!session.open(archive_bytes.data(), u32(archive_bytes.size()))) { failure = session.failure; return false; }
    session.localization.load();
    session.measure_dialogue = [this](std::string_view text, i32 font, i32 width, i32 height) {
        return fonts.measure_dialogue(text, font, width, height);
    };
    // 0x4497e0：scoreth16.dat 在游戏目录（0x479a65 切到该目录后相对路径读写）；0x43c050：th16.cfg 同目录
#if !TH16_MULTIPLAYER
    session.score_path = session.replay_directory() + "/scoreth16.dat";
#endif
    session.config_path = session.replay_directory() + "/th16.cfg";
    session.load_config();
    if (!graphics) graphics = std::make_unique<GraphicsDevice>();
    graphics->animations = &session.animations;
    if (!graphics->initialize(render_scale)) { failure = graphics->error; return false; }
    // 进房时先打开字库并准备编码表，避免在第一句对话里同步建字体。缺字体仍由绘字路径回退。
    fonts.initialize();
#if TH_ENABLE_THPRAC
    if (!practice.initialize(*this)) return false;
#endif

    session.attach_device(graphics.get());
#if defined(__EMSCRIPTEN__) || defined(TH16_HAS_SDL)
    // 0x401c30 手柄：无手柄或子系统不可用时不致命，按钮位图保持 0
    if (!SDL_WasInit(SDL_INIT_GAMEPAD) && !SDL_InitSubSystem(SDL_INIT_GAMEPAD))
        std::fprintf(stderr, "th16: gamepad disabled: %s\n", SDL_GetError());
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
        graphics->unload(res);
        if (!graphics->preload(res)) { failure = graphics->error; session.failure = graphics->error; return false; }
        return true;
    };
    session.on_before_draw = [this]() {
        fonts.flush(*graphics, session.animations, session.text_into_texture);
    };

#if TH16_MULTIPLAYER
    if (room.configured()) {
        session.game.gui.viewer = room.viewer();
        if (room.live_player() && !room.begin_recording(session)) { failure = room.error; return false; }
        if (room.live_player()) session.request_restart = [] { Netplay::RequestRoomRestart(); };
    }
    const bool started = room.configured() ? session.start_coop(room.start, render_scale == 2, room.live_player())
                                           : session.begin_boot(render_scale == 2);
#else
    const bool started = session.begin_boot(render_scale == 2);
#endif
    if (!started) { failure = session.failure; return false; }
    initialized = true;
    return true;
}

bool Application::step() {
    if (!initialized) return false;
    sample_input();
    if (!session.logic_step()) { failure = session.failure; return false; }
    audio.pump();
#if TH_ENABLE_THPRAC
    practice.render(*this);
#endif
    graphics->present();
#if TH_ENABLE_THPRAC
    practice.presented();
#endif
    ++frames;
    if (!graphics->error.empty()) failure = graphics->error;
    return failure.empty();
}

#if TH16_MULTIPLAYER
bool Application::rewind_spectator() {
    auto saves = std::move(session.save_directory);
    auto directory = std::move(session.demo_directory);
    auto saved = std::move(session.on_saved);
    audio.music_output().stop(true);
    for (i32 i = 0; i < kSoundVoiceCount; ++i) audio.sfx_output().stop(i);
    // 绘制回调捕获 this，不能从临时 GameSession 移入。
    session.~GameSession();
    new (&session) GameSession();
    session.demo_directory = std::move(directory);
    session.save_directory = std::move(saves);
    session.on_saved = std::move(saved);
    return start_session(graphics->render_scale());
}

bool Application::step_spectator(double wall_seconds, u64 now_us) {
    auto& playback = room.playback;
    const bool fast = playback.FastForwarding();
    const bool silent = !playback.Ready() || playback.Paused() || fast;
    if (silent) clock.started = false;
    else if (!clock.started) audio.sync_replay_music();
    audio.suspend(silent);
    const u32 steps = fast ? 120 : silent ? 0 : clock.begin_frame(wall_seconds);
    u32 ticks = 0;
    bool present = false;
    const bool ok = playback.Step([&](const auto& entry) {
        if (playback.Initialized() && !rewind_spectator()) return false;
        if (playback.Target() == entry.frame) {
            session.draw_frame();
            present = true;
        }
        return true;
    }, [&](const auto& packet, bool seeking) {
        const auto limit = seeking ? playback.Target() : playback.Edge();
        present = ++ticks == steps || packet.frame + 1 >= limit ||
                  (monotonic_us() - now_us) * 1000 >= Netplay::FrameBudget::CatchupBudgetNs;
        if (!room.play_frame(session, packet.inputs, packet.frame, !present)) return false;
        audio.replay_step();
        return true;
    }, [&] { return present || session.ending_live || session.quit_requested; }, steps);
    if (!ok) {
        if (failure.empty()) failure = room.error.empty() ? "Spectator restore failed" : room.error;
        return false;
    }
    if (present) graphics->present();
    room.after_step(session, now_us / 1000);
    if (session.supervisor.current == SceneId::Title) session.quit_requested = true;
    ++frames;
    if (!graphics->error.empty()) failure = graphics->error;
    return failure.empty();
}
#endif

bool Application::step_at(double wall_seconds) {
    if (!initialized) return false;
#if TH16_MULTIPLAYER
    // rAF 的显示时间可能早于入房或上次收包。网络超时始终按单调时钟计算。
    const u64 now_us = monotonic_us();
    const u64 now = now_us / 1000;
    const bool live = room.live_player();
    u32 steps = live ? clock.begin_network_frame(wall_seconds) : 0;
    const auto timing = live ? clock.input_timing() : InputTiming::Regular;
    const bool early = timing == InputTiming::Idle && clock.now >= clock.logical;
    const bool capture = (steps || early) && room.needs_input(session, now_us, timing);
    if (room.configured() && !room.pump(now, capture)) { failure = room.error; return false; }
    if (room.watching()) return step_spectator(wall_seconds, now_us);
    if (!live) steps = clock.begin_frame(wall_seconds);
    // 每个联机帧只消耗一次触控脉冲。高刷屏可先送出已按下的滑动，不提前推进模拟。
    const auto sample = [&]() {
        do {
            if (!room.needs_input(session, now_us, timing)) break;
            sample_input();
            if (!room.send_input(session, now_us)) { failure = room.error; return false; }
        } while (room.pipeline_dialogue(session));
        return true;
    };
    if (early && !sample()) return false;
#elif TH_ENABLE_THPRAC
    const u32 steps = clock.begin_frame(wall_seconds, practice.frames_per_second(session.game.mode == 1, session.host_input));
#else
    const u32 steps = clock.begin_frame(wall_seconds);
#endif
    audio.suspend(false);
    session.wall_clock_seconds = wall_seconds;
    bool present = false;
    for (u32 i = 0; i < steps; ++i) {
#if TH16_MULTIPLAYER
        // 不在一次昂贵的回调里连续画多帧，未消费的时间交还下次刷新。
        if (live && i && !Netplay::FrameBudget::CanStartTick(i, (monotonic_us() - now_us) * 1000)) {
            clock.logical -= (steps - i) * FrameClock::kStep;
            break;
        }
        if (!sample()) return false;
        if (!room.step(session, live && i >= clock.prediction_steps())) {
            if (!room.error.empty()) { failure = room.error; return false; }
            // 对话和暂停菜单只接受确认输入。等包时归还尚未推进的逻辑步，收包后可立即重试。
            if (room.waiting_for_input()) clock.logical -= (steps - i) * FrameClock::kStep;
            break;
        }
        present = true;
        if (room.configured()) {
            // 仅按已推进的帧微调下一次刷新时刻。同步策略按各端最近的进度差取平滑值。
            clock.logical += (room.interval_scale() - 1.0) * FrameClock::kStep;
            room.after_step(session, now);
            if (session.supervisor.current == SceneId::Title) session.quit_requested = true;
        }
        if (session.quit_requested) break;
#else
        sample_input();
        // 合成链 0x38 每步完整清除后备缓冲色彩，本次回调只呈现最后一步。
        const bool skip_backbuffer_color = i + 1 < steps && session.game_live &&
            session.supervisor.current == SceneId::Game &&
            session.supervisor.requested == SceneId::Game && session.globals.scene_request < 0 &&
            (session.game.flags & (GameManager::kLoading | GameManager::kMenuOpen | GameManager::kStageTransition)) == 0;
        graphics->set_skip_backbuffer_color(skip_backbuffer_color);
        const bool advanced = session.logic_step();
        graphics->set_skip_backbuffer_color(false);
        if (!advanced) { failure = session.failure; return false; }
        present = !skip_backbuffer_color;
#endif
    }
    audio.pump();
    if (present) {
#if TH_ENABLE_THPRAC
        practice.render(*this);
#endif
        graphics->present();
#if TH_ENABLE_THPRAC
        practice.presented();
#endif
    }
    ++frames;
    if (!graphics->error.empty()) failure = graphics->error;
    return failure.empty();
}

}  // namespace th16::sdl
