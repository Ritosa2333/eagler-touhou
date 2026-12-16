// th16 应用：SDL/GLES 宿主——打开 th16.dat，把 GraphicsDevice 挂为 GameSession 的 RenderDevice，
// 每个逻辑帧由绘制链（0x45a8a0 帧序）直接向设备出图，最后 Present。
// 浏览器由 web/sdl-runtime/shell.mjs 经 BrowserRuntime.cpp 驱动（rAF 节拍、托管键盘、触屏）；
// 原生由 desktop/Main.cpp 驱动（60 Hz 软件节拍或不限帧回放验收、物理键盘、拖入回放、帧时分段耗时）。
#pragma once
#include "AudioDevice.hpp"
#include "FontPainter.hpp"
#include "GraphicsDevice.hpp"
#ifdef THPRAC_PORTABLE
#include "portable/sdl.hpp"
#endif
#include "../game/FrameClock.hpp"
#include "../game/GameSession.hpp"
#include "../../../portable/input/TouchController.hpp"

#include <string>
#include <vector>

#if defined(__EMSCRIPTEN__) || defined(TH16_HAS_SDL)
#include <SDL3/SDL.h>
#endif

namespace th16::sdl {

class Application {
public:
    ~Application();
#ifdef THPRAC_PORTABLE
    int practice_pointer = -1;
#endif
    GraphicsDevice graphics;
    AudioDevice audio;
    FontPainter fonts;
    GameSession session;
    FrameClock clock;
    std::string failure;
    unsigned frames = 0;
    bool initialized = false;
    // 启动器把 OGG 乐曲挂在 /bgm-ogg（而非 th16.dat 同目录 /music）：非空则覆盖 AudioDevice::music_directory
    std::string music_directory;

    // 便捷访问（BrowserRuntime 导出用）
    Supervisor& supervisor() { return session.supervisor; }
    TitleScene& title() { return session.title; }

    // 一个宿主帧的分段耗时（纳秒）：逻辑步与绘制链 / Present / 音频
    struct FrameTiming {
        u64 update_draw = 0, present = 0, audio = 0;
    };

    // 打开 th16.dat / 建图形与音频设备 / 装载启动幕。无音频设备（无 SDL 或打不开）不致命：仅静音。
    // 原生传入 replay 时不进启动幕与标题：装入该回放直接开局（--replay 验收），物理键盘与手柄不再采样
    bool initialize(const char* archive_path, u32 render_scale, const char* replay = nullptr);
    // 固定一个逻辑步（含绘制链）+ Present（测试/步进/不限帧回放用）。返回 false = 致命错误。
    bool step(FrameTiming* timing = nullptr);
    // 按墙钟推进（rAF 时间戳秒），可能执行 0..kMaxSteps 个逻辑步（每步都跑绘制链——0x409f90 等链带逻辑），
    // 只 Present 最后一帧
    bool step_at(double wall_seconds, FrameTiming* timing = nullptr);

#ifndef __EMSCRIPTEN__
    // 原生事件：关窗与退出返回 false（宿主结束循环）；失焦清键盘；拖入的回放导入存档目录的 replay/
    bool handle_event(const SDL_Event& event);
    // 回放验收观测（GameSession::ReplayStatus）
    GameSession::ReplayStatus replay_status() const { return session.replay_status(); }
    // 对局进行中：场景 7、自机存活、不在装载 / 暂停菜单 / 过场（帧时统计的 active_gameplay 列）
    bool gameplay_active() const;
    // 回放验收期间只读录像里的输入
    bool replay_benchmark = false;
#endif

    // 启动器托管输入（eagler-touhou/1 keyboard / touch-controls 命令）：与 SDL 物理键盘 OR 后进 0x402130 快照
    void set_hosted_key(const char* dom_code, bool down);
    void clear_hosted_keys();
    void touch_pointer(unsigned type, int id, float x, float y);
    touhou::input::TouchController touch_controls;

private:
    std::vector<u8> archive_bytes;
    u8 hosted_keys[256] = {};
#if defined(__EMSCRIPTEN__) || defined(TH16_HAS_SDL)
    SDL_Gamepad* gamepad = nullptr;   // 0x401c30 / 0x4018e0：首个手柄（joyGetPosEx(0)）；按钮号取 SDL 标准布局序
#endif

    void sample_input();
    touhou::input::TouchState touch_state() const;
#ifndef __EMSCRIPTEN__
    void import_replay(const char* path);
#endif
};

}  // namespace th16::sdl
