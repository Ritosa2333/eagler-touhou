#include "desktop_host.hpp"
#include "../Game/Original/OriginalFeatures.h"

#include "audio_driver.hpp"
#include "pmd_synth.hpp"
#include "efs_beeper.hpp"

#include <SDL3/SDL.h>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#endif

#include <algorithm>
#include <chrono>
#include <climits>
#include <cstdio>
#include <cstdint>
#include <cwchar>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <mutex>
#include <map>
#include <stdexcept>
#include <string>
#include <vector>

extern "C" {
int th05_initialize();
int th05_tick(int render);
void th05_present();
void th05_post_present();
double th05_frame_seconds();
int th05_motion(double fraction,int redraw);
int th05_alive();
int th05_scene();
int th04_current_stage_frame();
void th05_key(int key, int down);
void th05_clear();
void th05_focus(int active);
void th05_mouse(double x, double y, int down);
void th05_shutdown();
void th05_read_framebuffer(unsigned char* out_rgba640x480);
int th05_draw();
void th04_set_seed(uint32_t seed);
int th04_live_init(const char* json);
void th04_live_idle();
int th04_live_frame(int frame,int key,int shift,int render);
int th04_dump_trace(const char* path);
int th05_replay_open(const char* path,int stage);
int th05_replay_save(const char* path);
int th04_launch_demo(int number,const char* rec);
int th04_trace_complete();
int th04_replay_trace(const char* path,int segment,int playperf,int turbo);
int th04_trace_frame_count();
int th04_launch_stage(int stage, int chara, int shot, int warpMode);
int th04_launch_practice(int stage, int chara, int shot, int warp, int section);
void th04_debug_status(char* out, int cap);
}

namespace {

SDL_Window* g_window = nullptr;
SDL_GLContext g_gl_ctx = nullptr;
bool g_fullscreen = false;
bool g_smoke_mode = false;
bool g_muted = false;
bool g_unpaced = false;
int g_win_rect[4] = {0,0,0,0};

th04::EfsBeeper g_beeper(th04::AudioDriver::kSampleRate);
th04::PmdSynth g_synth(th04::AudioDriver::kSampleRate);
th04::AudioDriver g_audio;
bool g_audio_ready = false;
struct AlbumPlayer {
    std::vector<std::int16_t> pcm;
    std::size_t position=0;
    float volume=1;
    bool playing=false;
    int fadeLeft=0,fadeFrames=0;

    void mix(std::int16_t* out,std::size_t frames) {
        if(!playing || pcm.empty())return;
        for(std::size_t i=0;i<frames;++i){
            const float gain=.70f*volume*(fadeFrames?float(fadeLeft)/fadeFrames:1.f);
            for(int channel=0;channel<2;++channel){
                *out=static_cast<std::int16_t>(std::clamp(int(*out)+int(pcm[position++]*gain),-32768,32767));
                ++out;
            }
            if(position==pcm.size())position=0;
            if(fadeLeft && --fadeLeft==0){playing=false;break;}
        }
    }
};
AlbumPlayer g_album;

std::filesystem::path g_asset_dir;
bool g_explicit_asset_dir = false;
std::string g_last_error;
bool g_scancode_down[SDL_SCANCODE_COUNT]{};
const auto g_start_clock = std::chrono::steady_clock::now();

#ifdef _WIN32
std::wstring utf8_to_wide(const char* s) {
    if (!s || !*s) return {};
    const int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, nullptr, 0);
    if (n <= 1) return {};
    std::wstring w(static_cast<std::size_t>(n - 1), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s, -1, w.data(), n);
    return w;
}

std::wstring decode_to_wide(const void* ptr, int size, int codepage) {
    if (!ptr || size <= 0) return {};
    if (codepage == 12000) {
        if constexpr (sizeof(wchar_t) == 2) {
            const auto* w = static_cast<const wchar_t*>(ptr);
            return std::wstring(w, static_cast<std::size_t>(size));
        }
        const auto* u32 = static_cast<const std::uint32_t*>(ptr);
        std::wstring out;
        out.reserve(static_cast<std::size_t>(size));
        for (int i = 0; i < size; ++i) {
            const std::uint32_t cp = u32[i];
            if (cp <= 0xFFFFU) {
                out.push_back(static_cast<wchar_t>(cp));
            } else {
                const std::uint32_t v = cp - 0x10000U;
                out.push_back(static_cast<wchar_t>(0xD800U + (v >> 10)));
                out.push_back(static_cast<wchar_t>(0xDC00U + (v & 0x3FFU)));
            }
        }
        return out;
    }
    UINT cp = CP_UTF8;
    if (codepage == 932) cp = 932;
    else if (codepage == 936) cp = 936;
    const auto* bytes = static_cast<const char*>(ptr);
    const int n = MultiByteToWideChar(cp, 0, bytes, size, nullptr, 0);
    if (n <= 0) return {};
    std::wstring w(static_cast<std::size_t>(n), L'\0');
    MultiByteToWideChar(cp, 0, bytes, size, w.data(), n);
    return w;
}
#endif

int sdl_scancode_to_vk(SDL_Scancode sc) noexcept {
    switch (sc) {
        case SDL_SCANCODE_UP:
        case SDL_SCANCODE_KP_8: return 38;       // VK_UP
        case SDL_SCANCODE_DOWN:
        case SDL_SCANCODE_KP_2: return 40;       // VK_DOWN
        case SDL_SCANCODE_LEFT:
        case SDL_SCANCODE_KP_4: return 37;       // VK_LEFT
        case SDL_SCANCODE_RIGHT:
        case SDL_SCANCODE_KP_6: return 39;
    case SDL_SCANCODE_KP_7: return 103;
    case SDL_SCANCODE_KP_9: return 105;
    case SDL_SCANCODE_KP_1: return 97;
    case SDL_SCANCODE_KP_3: return 99;       // VK_RIGHT
        case SDL_SCANCODE_Z:
        case SDL_SCANCODE_J: return 'Z';
        case SDL_SCANCODE_X:
        case SDL_SCANCODE_K: return 'X';
        case SDL_SCANCODE_LSHIFT: return 160;    // VK_LSHIFT
        case SDL_SCANCODE_RSHIFT: return 161;    // VK_RSHIFT
        case SDL_SCANCODE_LCTRL: return 162;     // VK_LCONTROL
        case SDL_SCANCODE_RCTRL: return 163;     // VK_RCONTROL
        case SDL_SCANCODE_ESCAPE: return 27;     // VK_ESCAPE
        case SDL_SCANCODE_RETURN:
        case SDL_SCANCODE_KP_ENTER: return 13;   // VK_RETURN
        case SDL_SCANCODE_SPACE: return 32;      // VK_SPACE
        case SDL_SCANCODE_BACKSPACE: return 8;   // VK_BACK
        case SDL_SCANCODE_TAB: return 9;         // VK_TAB
        case SDL_SCANCODE_Q: return 'Q';
        case SDL_SCANCODE_R: return 'R';
        case SDL_SCANCODE_P: return 'P';
        case SDL_SCANCODE_A: return 'A';
        case SDL_SCANCODE_C: return 'C';
        case SDL_SCANCODE_D: return 'D';
        case SDL_SCANCODE_F: return 'F';
        case SDL_SCANCODE_S: return 'S';
        case SDL_SCANCODE_U: return 'U';
        case SDL_SCANCODE_V: return 'V';
        case SDL_SCANCODE_Y: return 'Y';
        case SDL_SCANCODE_F1: return 112;
        case SDL_SCANCODE_F2: return 113;
        case SDL_SCANCODE_F3: return 114;
        case SDL_SCANCODE_F4: return 115;
        case SDL_SCANCODE_F5: return 116;
        case SDL_SCANCODE_F6: return 117;
        case SDL_SCANCODE_F7: return 118;
        case SDL_SCANCODE_F11: return 122;
        case SDL_SCANCODE_F12: return 123;
        default: return 0;
    }
}

bool is_vk_held(int vk) noexcept {
    static constexpr SDL_Scancode kMapped[] = {
        SDL_SCANCODE_UP, SDL_SCANCODE_KP_8, SDL_SCANCODE_DOWN, SDL_SCANCODE_KP_2,
        SDL_SCANCODE_LEFT, SDL_SCANCODE_KP_4, SDL_SCANCODE_RIGHT, SDL_SCANCODE_KP_6,
        SDL_SCANCODE_KP_7, SDL_SCANCODE_KP_9, SDL_SCANCODE_KP_1, SDL_SCANCODE_KP_3,
        SDL_SCANCODE_Z, SDL_SCANCODE_J, SDL_SCANCODE_X, SDL_SCANCODE_K,
        SDL_SCANCODE_LSHIFT, SDL_SCANCODE_RSHIFT, SDL_SCANCODE_LCTRL, SDL_SCANCODE_RCTRL,
        SDL_SCANCODE_ESCAPE, SDL_SCANCODE_RETURN, SDL_SCANCODE_KP_ENTER, SDL_SCANCODE_SPACE,
        SDL_SCANCODE_BACKSPACE, SDL_SCANCODE_TAB,
        SDL_SCANCODE_Q, SDL_SCANCODE_R, SDL_SCANCODE_P, SDL_SCANCODE_A, SDL_SCANCODE_C,
        SDL_SCANCODE_D, SDL_SCANCODE_F, SDL_SCANCODE_S, SDL_SCANCODE_U, SDL_SCANCODE_V, SDL_SCANCODE_Y,
        SDL_SCANCODE_F1, SDL_SCANCODE_F2, SDL_SCANCODE_F3, SDL_SCANCODE_F4,
        SDL_SCANCODE_F5, SDL_SCANCODE_F6, SDL_SCANCODE_F7, SDL_SCANCODE_F11, SDL_SCANCODE_F12,
    };
    for (SDL_Scancode s : kMapped) {
        if (g_scancode_down[s] && sdl_scancode_to_vk(s) == vk) return true;
    }
    return false;
}

bool map_window_point_to_game(float win_x, float win_y, double& out_x, double& out_y) noexcept {
    if (!g_window) return false;
    int win_w = 640, win_h = 480;
    SDL_GetWindowSize(g_window, &win_w, &win_h);
    if (win_w <= 0 || win_h <= 0) return false;
    double vp_w = static_cast<double>(win_w), vp_h = static_cast<double>(win_h);
    if (win_w * 480 > win_h * 640) vp_w = static_cast<double>(win_h) * 640.0 / 480.0;
    else vp_h = static_cast<double>(win_w) * 480.0 / 640.0;
    const double vp_x = (static_cast<double>(win_w) - vp_w) * 0.5;
    const double vp_y = (static_cast<double>(win_h) - vp_h) * 0.5;
    if (win_x < vp_x || win_x >= vp_x + vp_w || win_y < vp_y || win_y >= vp_y + vp_h) return false;
    out_x = (win_x - vp_x) * 640.0 / vp_w;
    out_y = (win_y - vp_y) * 480.0 / vp_h;
    return true;
}

std::filesystem::path resolve_asset_fs_path(const char* name) {
    if (!name || !*name) return {};
#ifdef _WIN32
    std::filesystem::path p(utf8_to_wide(name));
#else
    std::filesystem::path p(name);
#endif
    std::error_code ec;
    if (p.is_absolute()) return p;
    // WIN-04: Explicit --assets directory takes priority over CWD so a stray broken file in CWD cannot shadow it.
    if (g_explicit_asset_dir && !g_asset_dir.empty()) {
        return g_asset_dir / p;
    }
    if (std::filesystem::exists(p, ec)) return p;
    if (!g_asset_dir.empty()) {
        const auto candidate = g_asset_dir / p;
        if (std::filesystem::exists(candidate, ec)) return candidate;
    }
    return g_asset_dir.empty() ? p : (g_asset_dir / p);
}

} // namespace

namespace th04_desktop {

double NowMs() noexcept {
    const auto elapsed = std::chrono::steady_clock::now() - g_start_clock;
    return std::chrono::duration<double, std::milli>(elapsed).count();
}

bool CreateWindowAndGL(const char* title, int width, int height) {
    if (!SDL_WasInit(SDL_INIT_VIDEO)) {
        if (!SDL_Init(SDL_INIT_VIDEO)) {
            std::cerr << "[th04-port] SDL_Init failed: " << SDL_GetError() << "\n";
            return false;
        }
    }
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_COMPATIBILITY);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 2);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 1);
    SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER, 1);
    SDL_GL_SetAttribute(SDL_GL_DEPTH_SIZE, 16);

    // Scale 640x480 cleanly to 960x720 on desktop for crisp visibility
    const int win_w = g_win_rect[2]>0 ? g_win_rect[2] : (width == 640 && height == 480) ? 960 : width;
    const int win_h = g_win_rect[3]>0 ? g_win_rect[3] : (width == 640 && height == 480) ? 720 : height;

    SDL_WindowFlags win_flags = SDL_WINDOW_OPENGL | SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY;
    // Create placed windows hidden; show only after their initial position is set.
    if (g_smoke_mode) win_flags=SDL_WINDOW_OPENGL|SDL_WINDOW_HIDDEN;
    else if(g_win_rect[2]>0) win_flags |= SDL_WINDOW_HIDDEN;
    g_window = SDL_CreateWindow(
        title ? title : "Touhou 04: Lotus Land Story (th04-port)",
        win_w,
        win_h,
        win_flags
    );
    if (!g_window) {
        std::cerr << "[th04-port] SDL_CreateWindow failed: " << SDL_GetError() << "\n";
        return false;
    }
    if(g_win_rect[2]>0) SDL_SetWindowPosition(g_window,g_win_rect[0],g_win_rect[1]);
    if (!g_smoke_mode) {
        SDL_ShowWindow(g_window);
        SDL_RaiseWindow(g_window);
    }

    g_gl_ctx = SDL_GL_CreateContext(g_window);
    if (!g_gl_ctx) {
        std::cerr << "[th04-port] SDL_GL_CreateContext failed: " << SDL_GetError() << "\n";
        DestroyWindowAndGL();
        return false;
    }
    SDL_GL_SetSwapInterval((g_smoke_mode || g_unpaced) ? 0 : 1);
    if (!g_smoke_mode) {
        InitAudio();
    }
    return true;
}

void DestroyWindowAndGL() noexcept {
    ShutdownAudio();
    if (g_gl_ctx) {
        SDL_GL_DestroyContext(g_gl_ctx);
        g_gl_ctx = nullptr;
    }
    if (g_window) {
        SDL_DestroyWindow(g_window);
        g_window = nullptr;
    }
    SDL_Quit();
}

void SwapWindowBuffers() noexcept {
    if (g_window) {
        SDL_GL_SwapWindow(g_window);
    }
}

void GetDrawableSize(int* out_w, int* out_h) noexcept {
    int w = 640, h = 480;
    if (g_window) {
        SDL_GetWindowSizeInPixels(g_window, &w, &h);
    }
    if (out_w) *out_w = w;
    if (out_h) *out_h = h;
}

void* GetGLProcAddress(const char* name) noexcept {
    return reinterpret_cast<void*>(SDL_GL_GetProcAddress(name));
}

void ToggleFullscreen() noexcept {
    if (!g_window) return;
    // WIN-07: derive current state from SDL window flags and only flip on success.
    const bool currently_fs = (SDL_GetWindowFlags(g_window) & SDL_WINDOW_FULLSCREEN) != 0;
    const bool target = !currently_fs;
    if (SDL_SetWindowFullscreen(g_window, target)) {
        g_fullscreen = target;
    } else {
        g_fullscreen = currently_fs;
        std::cerr << "[th04-port] SDL_SetWindowFullscreen failed: " << SDL_GetError() << "\n";
    }
}

bool InitAudio() {
    if (g_muted) return true;
    if (g_audio_ready) return true;
    g_audio_ready = g_audio.init([](std::int16_t* out, std::size_t frames) {
        g_synth.render_stereo_i16(out, frames);
        g_beeper.mix(out, frames);
        g_album.mix(out,frames);
    });
    if (!g_audio_ready) {
        std::cerr << "[th04-port] Audio device initialization failed: " << SDL_GetError() << "\n";
    }
    return g_audio_ready;
}

void ShutdownAudio() noexcept {
    if (g_audio_ready) {
        g_audio.shutdown();
        g_audio_ready = false;
    }
}

bool LoadEfsBank(const unsigned char* data, int size) {
    std::lock_guard<std::mutex> lock(g_audio.mutex());
    return size > 0 && g_beeper.load(data, size);
}

bool LoadEfcBank(const unsigned char* data, int size) {
    th04::PmdSynth prepared(th04::AudioDriver::kSampleRate);
    std::string error;
    if (!prepared.load_efc(data, size > 0 ? static_cast<std::size_t>(size) : 0, &error)) {
        std::cerr << "[th04-port] load_efc failed (" << size << " bytes): " << error << "\n";
        return false;
    }
    {
        std::lock_guard<std::mutex> lock(g_audio.mutex());
        g_synth.adopt_efc(prepared);
    }
    return true; // prepared destroys the old bank outside the audio lock.
}

bool AkyuAvailable() {
    return std::filesystem::is_regular_file(resolve_asset_fs_path("akyu/01.pcm"));
}

bool LoadPmdSong(const unsigned char* data, int size, int album, float gain) {
    th04::PmdSynth prepared(th04::AudioDriver::kSampleRate);
    std::string error;
    if (!prepared.load_pmd(data, size > 0 ? static_cast<std::size_t>(size) : 0, &error)) {
        std::cerr << "[th04-port] load_pmd failed (" << size << " bytes): " << error << "\n";
        return false;
    }
    AlbumPlayer next;
    next.volume=gain;
    if(album){
        char file[32];
        std::snprintf(file,sizeof(file),"akyu/%02d.pcm",album);
        std::ifstream stream(resolve_asset_fs_path(file),std::ios::binary|std::ios::ate);
        const auto bytes=stream.tellg();
        if(bytes<=0 || std::streamoff(bytes)%4!=0)return false;
        next.pcm.resize(std::size_t(bytes)/sizeof(std::int16_t));
        stream.seekg(0);
        if(!stream.read(reinterpret_cast<char*>(next.pcm.data()),bytes))return false;
    }
    {
        std::lock_guard<std::mutex> lock(g_audio.mutex());
        std::swap(next,g_album);
        g_synth.adopt_bgm(prepared);
        g_synth.set_bgm_volume(album?0.f:gain);
    }
    return true;
}

void AudioPlay() noexcept {
    std::lock_guard<std::mutex> lock(g_audio.mutex());
    g_album.playing=true;
    g_synth.set_paused(false);
}

void AudioPause() noexcept {
    std::lock_guard<std::mutex> lock(g_audio.mutex());
    g_album.playing=false;
    g_synth.set_paused(true);
}

void AudioResume() noexcept {
    AudioPlay();
}

void AudioStop() noexcept {
    std::lock_guard<std::mutex> lock(g_audio.mutex());
    g_album.playing=false;
    g_album.pcm.clear();
    g_synth.stop_bgm();
}

int AudioMeasure() noexcept {
    if (!g_audio_ready) return -1;
    std::lock_guard<std::mutex> lock(g_audio.mutex());
    return g_synth.measure();
}

void AudioSetVolume(float vol_0_1) noexcept {
    std::lock_guard<std::mutex> lock(g_audio.mutex());
    g_album.volume=std::clamp(vol_0_1,0.f,1.f);
    g_synth.set_bgm_volume(g_album.pcm.empty()?g_album.volume:0.f);
}

void AudioFadeOut(int speed) noexcept {
    if (speed <= 0 || speed > 255) return;
    std::lock_guard<std::mutex> lock(g_audio.mutex());
    g_synth.start_fadeout(4.7f / static_cast<float>(speed));
    g_album.fadeFrames=g_album.fadeLeft=int(4.7f*th04::AudioDriver::kSampleRate/speed);
}

void AudioSetEffectVolume(float volume) noexcept {
    std::lock_guard<std::mutex> lock(g_audio.mutex());
    g_synth.set_se_volume(volume);
    g_beeper.volume(volume);
}

void AudioPlaySe(int id, bool beep) noexcept {
    if (id <= 0 || id > 15) return;
    std::lock_guard<std::mutex> lock(g_audio.mutex());
    if (beep) {
        g_synth.play_se_id(0);
        g_beeper.play(id);
    } else {
        g_beeper.stop();
        g_synth.play_se_id(id);
    }
}

void RasterTextRgba(const void* ptr, int size, int codepage, unsigned char* out_rgba, int width, bool chinese, bool ui, int fontSize) {
    if (!out_rgba || width <= 0) return;
    std::memset(out_rgba, 0, static_cast<std::size_t>(width) * 16U * 4U);
#ifdef _WIN32
    const std::wstring wtext = decode_to_wide(ptr, size, codepage);
    if (wtext.empty()) return;

    HDC hdc = CreateCompatibleDC(nullptr);
    if (!hdc) return;

    BITMAPINFO bmi{};
    bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    bmi.bmiHeader.biWidth = width;
    bmi.bmiHeader.biHeight = -16; // top-down DIB
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = BI_RGB;

    void* bits = nullptr;
    HBITMAP bmp = CreateDIBSection(hdc, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0);
    if (!bmp || !bits) {
        if (bmp) DeleteObject(bmp);
        DeleteDC(hdc);
        return;
    }

    HGDIOBJ old_bmp = SelectObject(hdc, bmp);
    if (ui && wtext.front() < 128) chinese = false;
    const wchar_t* face = chinese ? L"SimSun" : L"MS Gothic";
    HFONT font = CreateFontW(
        -fontSize, 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE,
        chinese ? GB2312_CHARSET : SHIFTJIS_CHARSET,
        OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, NONANTIALIASED_QUALITY,
        FIXED_PITCH | FF_DONTCARE, face
    );
    HGDIOBJ old_font = SelectObject(hdc, font);

    std::memset(bits, 0, static_cast<std::size_t>(width) * 16U * 4U);
    SetBkMode(hdc, TRANSPARENT);
    SetTextColor(hdc, RGB(255, 255, 255));

    int pen_x = 0;
    for (std::size_t i = 0; i < wtext.size() && pen_x < width; ++i) {
        const wchar_t ch = wtext[i];
        const int adv = (ch < 0x80 || (ch >= 0xff61 && ch <= 0xff9f)) ? fontSize/2 : fontSize;
        TextOutW(hdc, pen_x, (16-fontSize)/2, &ch, 1);
        pen_x += adv;
    }

    const auto* src = static_cast<const unsigned char*>(bits);
    for (int y = 0; y < 16; ++y) {
        const int dst_y = ui ? y : 15 - y;
        for (int x = 0; x < width; ++x) {
            const std::size_t si = (static_cast<std::size_t>(y) * static_cast<std::size_t>(width) + static_cast<std::size_t>(x)) * 4U;
            const std::size_t di = (static_cast<std::size_t>(dst_y) * static_cast<std::size_t>(width) + static_cast<std::size_t>(x)) * 4U;
            const unsigned char v = src[si + 1];
            if (v >= 96) {
                out_rgba[di + 0] = 255;
                out_rgba[di + 1] = 255;
                out_rgba[di + 2] = 255;
                out_rgba[di + 3] = 255;
            }
        }
    }

    SelectObject(hdc, old_font);
    SelectObject(hdc, old_bmp);
    DeleteObject(font);
    DeleteObject(bmp);
    DeleteDC(hdc);
#else
    (void)ptr; (void)size; (void)codepage;
#endif
}

void ReportError(const char* message) noexcept {
    if (message && *message) g_last_error = message;
    std::cerr << "[th04-port ERROR] " << (message ? message : "(null)") << "\n";
}

bool OpenAssetPath(const char* name, char* out_utf8_path, std::size_t out_cap) noexcept {
    if (!name || !out_utf8_path || out_cap == 0) return false;
    const auto p = resolve_asset_fs_path(name);
    const std::string s = p.u8string();
    if (s.size() + 1 > out_cap) return false;
    std::memcpy(out_utf8_path, s.c_str(), s.size() + 1);
    return true;
}

void* OpenAssetFile(const char* name, const char* mode) noexcept {
    if (!name || !mode) return nullptr;
    const auto p = resolve_asset_fs_path(name);
#ifdef _WIN32
    const std::wstring wmode = utf8_to_wide(mode);
    return _wfopen(p.c_str(), wmode.c_str());
#else
    return std::fopen(p.c_str(), mode);
#endif
}

} // namespace th04_desktop

namespace {

struct CaptureSpec {
    int frame = 0;
    std::filesystem::path path;
};

struct KeySpec {
    int start_frame = 0;
    int end_frame = 0;
    int vk = 0;
};

struct RunOptions {
    std::filesystem::path asset_dir;
    bool explicit_asset_dir = false;
    int smoke_frames = 0;
    bool smoke_render_all = false;
    bool smoke_audio = false;
    bool smoke_trace = false;
    std::filesystem::path dump_trace, replay_trace, demo_rec, replay_file, save_replay, dump_frames;
    int replay_stage=0;
    int segment=-1, demo=0, trace_playperf=-1, trace_turbo=-1;
    int launch_stage = -1;
    int launch_chara = 0;
    int launch_shot = 0;
    int launch_warp = 0;
    int launch_section = -1;
    bool launch_practice = false;
    bool live_mirror=false,watch=false,mute=false,seed_known=false;
    uint32_t seed=0;
    int win_rect[4]={0,0,0,0};
    std::vector<CaptureSpec> captures;
    std::vector<KeySpec> keys;
};

// T4FR v1: explicit little-endian words, followed by lossless RGB24 RLE.
// Buffers are allocated once on open, including the worst-case RLE payload.
class FrameDump {
    FILE* file_ = nullptr;
    std::vector<uint8_t> rgba_, payload_;
    int last_stage_frame_ = -1;

    bool bytes(const void* data, std::size_t size) {
        return std::fwrite(data, 1, size, file_) == size;
    }
    bool word(uint32_t value) {
        const uint8_t data[4] = {
            static_cast<uint8_t>(value), static_cast<uint8_t>(value >> 8),
            static_cast<uint8_t>(value >> 16), static_cast<uint8_t>(value >> 24)
        };
        return bytes(data, sizeof(data));
    }
    static bool error() {
        std::cerr << "[dump-frames] T4FR file I/O failed\n";
        return false;
    }
public:
    FrameDump() = default;
    FrameDump(const FrameDump&) = delete;
    FrameDump& operator=(const FrameDump&) = delete;
    ~FrameDump() { if (file_) std::fclose(file_); }

    bool open(const std::filesystem::path& path) {
        std::error_code ec;
        if (path.has_parent_path()) std::filesystem::create_directories(path.parent_path(), ec);
        if (ec) return error();
        rgba_.resize(640 * 480 * 4);
        payload_.resize(640 * 400 * 4);
#ifdef _WIN32
        file_ = _wfopen(path.c_str(), L"wb");
#else
        file_ = std::fopen(path.c_str(), "wb");
#endif
        if (!file_) return error();
        if (!bytes("T4FR", 4) || !word(1) || !word(640) || !word(400) || !word(1) || !word(0)) return error();
        return flush();
    }
    bool enabled() const { return file_ != nullptr; }
    bool flush() { return !file_ || std::fflush(file_) == 0 || error(); }
    bool close() {
        if (!file_) return true;
        FILE* file = file_;
        file_ = nullptr;
        return std::fclose(file) == 0 || error();
    }
    bool frame(int segment, int stage_frame, uint32_t flags) {
        th05_read_framebuffer(rgba_.data());
        // Graphics.cpp already flips glReadPixels: row 0 is TOP, just as in
        // write_rgba_png(). CGame centers the 640x400 PC-98 frame vertically
        // inside the 640x480 framebuffer (m_playArea.top = 16 + 40), so the
        // native 640x400 PC-98 area occupies rows 40..439.
        constexpr std::size_t pixels = 640 * 400;
        const uint8_t* base = rgba_.data() + 40 * 640 * 4;
        std::size_t used = 0;
        for (std::size_t i = 0; i < pixels;) {
            const uint8_t* rgb = base + i * 4;
            std::size_t count = 1;
            while (count < 255 && i + count < pixels) {
                const uint8_t* next = base + (i + count) * 4;
                if (next[0] != rgb[0] || next[1] != rgb[1] || next[2] != rgb[2]) break;
                ++count;
            }
            payload_[used++] = static_cast<uint8_t>(count);
            payload_[used++] = rgb[0];
            payload_[used++] = rgb[1];
            payload_[used++] = rgb[2];
            i += count;
        }
        if (!word(static_cast<uint32_t>(segment)) || !word(static_cast<uint32_t>(stage_frame)) ||
            !word(static_cast<uint32_t>(used)) || !word(flags) || !bytes(payload_.data(), used)) return error();
        return true;
    }
    void begin_stage() { last_stage_frame_ = th04_current_stage_frame(); }
    bool completed_stage_body(int segment) {
        const int current = th04_current_stage_frame();
        if (current < 0) {
            if (th05_scene() != 4) last_stage_frame_ = -1;
            return true;
        }
        if (current == last_stage_frame_) return true;
        if (!frame(segment, current, 0)) return false;
        last_stage_frame_ = current;
        return true;
    }
};

uint32_t png_crc32(const uint8_t* data, std::size_t len) {
    uint32_t crc = 0xFFFFFFFFu;
    for (std::size_t i = 0; i < len; ++i) {
        crc ^= data[i];
        for (int b = 0; b < 8; ++b) {
            crc = (crc & 1u) ? ((crc >> 1) ^ 0xEDB88320u) : (crc >> 1);
        }
    }
    return crc ^ 0xFFFFFFFFu;
}

void push_be32(std::vector<uint8_t>& out, uint32_t v) {
    out.push_back(static_cast<uint8_t>((v >> 24) & 0xFF));
    out.push_back(static_cast<uint8_t>((v >> 16) & 0xFF));
    out.push_back(static_cast<uint8_t>((v >> 8) & 0xFF));
    out.push_back(static_cast<uint8_t>(v & 0xFF));
}

void push_png_chunk(std::vector<uint8_t>& out, const char type[4], const uint8_t* data, std::size_t len) {
    push_be32(out, static_cast<uint32_t>(len));
    const std::size_t start = out.size();
    out.insert(out.end(), reinterpret_cast<const uint8_t*>(type), reinterpret_cast<const uint8_t*>(type) + 4);
    if (len > 0 && data) out.insert(out.end(), data, data + len);
    const uint32_t crc = png_crc32(out.data() + start, 4 + len);
    push_be32(out, crc);
}

bool write_rgba_png(const std::filesystem::path& path, const uint8_t* rgba, int w, int h) {
    if (!rgba || w <= 0 || h <= 0) return false;
    std::vector<uint8_t> raw;
    raw.reserve(static_cast<std::size_t>(h) * (1 + static_cast<std::size_t>(w) * 4));
    for (int y = 0; y < h; ++y) {
        raw.push_back(0); // filter = None
        const uint8_t* row = rgba + static_cast<std::size_t>(y) * w * 4;
        raw.insert(raw.end(), row, row + static_cast<std::size_t>(w) * 4);
    }

    uint32_t s1 = 1, s2 = 0;
    for (uint8_t b : raw) {
        s1 = (s1 + b) % 65521u;
        s2 = (s2 + s1) % 65521u;
    }
    const uint32_t adler = (s2 << 16) | s1;

    std::vector<uint8_t> zstream;
    zstream.reserve(raw.size() + 64);
    zstream.push_back(0x78);
    zstream.push_back(0x01);
    std::size_t pos = 0;
    while (pos < raw.size()) {
        const std::size_t chunk = std::min<std::size_t>(65535, raw.size() - pos);
        const bool last = (pos + chunk >= raw.size());
        zstream.push_back(last ? 0x01 : 0x00);
        const uint16_t len16 = static_cast<uint16_t>(chunk);
        const uint16_t nlen16 = static_cast<uint16_t>(~len16);
        zstream.push_back(static_cast<uint8_t>(len16 & 0xFF));
        zstream.push_back(static_cast<uint8_t>((len16 >> 8) & 0xFF));
        zstream.push_back(static_cast<uint8_t>(nlen16 & 0xFF));
        zstream.push_back(static_cast<uint8_t>((nlen16 >> 8) & 0xFF));
        zstream.insert(zstream.end(), raw.begin() + pos, raw.begin() + pos + chunk);
        pos += chunk;
    }
    push_be32(zstream, adler);

    std::vector<uint8_t> png = {137, 80, 78, 71, 13, 10, 26, 10};
    uint8_t ihdr[13] = {
        static_cast<uint8_t>((w >> 24) & 0xFF), static_cast<uint8_t>((w >> 16) & 0xFF),
        static_cast<uint8_t>((w >> 8) & 0xFF),  static_cast<uint8_t>(w & 0xFF),
        static_cast<uint8_t>((h >> 24) & 0xFF), static_cast<uint8_t>((h >> 16) & 0xFF),
        static_cast<uint8_t>((h >> 8) & 0xFF),  static_cast<uint8_t>(h & 0xFF),
        8, 6, 0, 0, 0
    };
    push_png_chunk(png, "IHDR", ihdr, 13);
    push_png_chunk(png, "IDAT", zstream.data(), zstream.size());
    push_png_chunk(png, "IEND", nullptr, 0);

    std::error_code ec;
    if (path.has_parent_path()) std::filesystem::create_directories(path.parent_path(), ec);
#ifdef _WIN32
    FILE* f = _wfopen(path.c_str(), L"wb");
#else
    FILE* f = std::fopen(path.c_str(), "wb");
#endif
    if (!f) return false;
    const bool write_ok = (std::fwrite(png.data(), 1, png.size(), f) == png.size());
    const bool close_ok = (std::fclose(f) == 0);
    return write_ok && close_ok;
}

// Flat NDJSON command decoder. Strings support JSON escapes, including UTF-16
// surrogate pairs from Python's default ensure_ascii=True serialization.
std::map<std::string,std::string> command_fields(const std::string& line) {
    std::size_t p=0;
    auto ws=[&]{while(p<line.size()&&std::strchr(" \t\r\n",line[p]))++p;};
    auto string=[&]() {
        std::string out;
        if(p>=line.size()||line[p++]!='"')throw std::runtime_error("Expected JSON string");
        auto hex=[&](){unsigned n=0;for(int i=0;i<4;++i){if(p>=line.size())throw std::runtime_error("Short JSON escape");const char c=line[p++];n<<=4;if(c>='0'&&c<='9')n+=c-'0';else if(c>='a'&&c<='f')n+=c-'a'+10;else if(c>='A'&&c<='F')n+=c-'A'+10;else throw std::runtime_error("Bad JSON escape");}return n;};
        while(p<line.size()){
            char c=line[p++];if(c=='"')return out;
            if(c!='\\'){out+=c;continue;}
            if(p==line.size())break;c=line[p++];
            if(c=='u'){
                unsigned cp=hex();
                if(cp>=0xd800&&cp<=0xdbff){if(line.substr(p,2)!="\\u")throw std::runtime_error("Missing low surrogate");p+=2;const unsigned low=hex();if(low<0xdc00||low>0xdfff)throw std::runtime_error("Bad low surrogate");cp=0x10000+((cp-0xd800)<<10)+(low-0xdc00);}
                if(cp<0x80)out+=char(cp);
                else if(cp<0x800){out+=char(0xc0|(cp>>6));out+=char(0x80|(cp&63));}
                else if(cp<0x10000){out+=char(0xe0|(cp>>12));out+=char(0x80|((cp>>6)&63));out+=char(0x80|(cp&63));}
                else {out+=char(0xf0|(cp>>18));out+=char(0x80|((cp>>12)&63));out+=char(0x80|((cp>>6)&63));out+=char(0x80|(cp&63));}
            } else if(c=='n')out+='\n';else if(c=='r')out+='\r';else if(c=='t')out+='\t';else if(c=='b')out+='\b';else if(c=='f')out+='\f';else if(c=='"'||c=='\\'||c=='/')out+=c;else throw std::runtime_error("Bad JSON escape");
        }
        throw std::runtime_error("Unterminated JSON string");
    };
    std::map<std::string,std::string> fields;ws();
    if(p>=line.size()||line[p++]!='{')throw std::runtime_error("Expected command object");ws();
    while(p<line.size()&&line[p]!='}'){
        const auto key=string();ws();if(p>=line.size()||line[p++]!=':')throw std::runtime_error("Expected colon");ws();
        std::string value;
        if(p<line.size()&&line[p]=='"')value=string();
        else {const auto begin=p;int depth=0;bool quoted=false,escape=false;
            for(;p<line.size();++p){const char c=line[p];if(quoted){if(escape)escape=false;else if(c=='\\')escape=true;else if(c=='"')quoted=false;continue;}if(c=='"')quoted=true;else if(c=='['||c=='{')++depth;else if(c==']')--depth;else if(c=='}'){if(depth==0)break;--depth;}else if(c==','&&depth==0)break;}
            value=line.substr(begin,p-begin);
        }
        fields[key]=value;ws();if(p<line.size()&&line[p]==','){++p;ws();}else break;
    }
    if(p>=line.size()||line[p++]!='}')throw std::runtime_error("Expected closing brace");ws();if(p!=line.size())throw std::runtime_error("Trailing JSON data");
    return fields;
}

int run_live_mirror(FrameDump& frames) {
#ifdef _WIN32
    HANDLE input=GetStdHandle(STD_INPUT_HANDLE);
    if(input==INVALID_HANDLE_VALUE||GetFileType(input)!=FILE_TYPE_PIPE){std::cerr<<"[mirror] stdin must be an NDJSON pipe\n";return 1;}
    bool running=true,eof=false,active=false;int next_body=0,active_segment=1;std::string pending;
    std::vector<uint8_t> rgba(640*480*4);
    th04_live_idle();th05_draw();th05_present();th04_desktop::SwapWindowBuffers();
    while(running&&th05_alive()){
        SDL_Event ev;bool repaint=false;
        while(SDL_PollEvent(&ev)){
            if(ev.type==SDL_EVENT_QUIT||(ev.type==SDL_EVENT_KEY_DOWN&&ev.key.scancode==SDL_SCANCODE_ESCAPE))running=false;
            if(ev.type==SDL_EVENT_KEY_DOWN&&!ev.key.repeat&&ev.key.scancode==SDL_SCANCODE_F11)th04_desktop::ToggleFullscreen();
            if(ev.type==SDL_EVENT_WINDOW_EXPOSED||ev.type==SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED)repaint=true;
        }
        if(!running)break;
        DWORD available=0;
        if(!eof&&!PeekNamedPipe(input,nullptr,0,nullptr,&available,nullptr)){
            if(GetLastError()==ERROR_BROKEN_PIPE)eof=true;else {std::cerr<<"[mirror] PeekNamedPipe failed\n";return 1;}
        }
        if(available){char bytes[65536];DWORD got=0;
            if(!ReadFile(input,bytes,std::min<DWORD>(available,sizeof(bytes)),&got,nullptr)||!got)eof=true;
            else pending.append(bytes,got);
        }
        if(pending.size()>4*1024*1024){std::cerr<<"[mirror] Oversized command buffer\n";return 1;}
        bool dirty=repaint,needs_draw=false;const double deadline=th04_desktop::NowMs()+8;
        while(running){
            const auto end=pending.find('\n');if(end==std::string::npos)break;
            const auto line=pending.substr(0,end);pending.erase(0,end+1);if(line.empty())continue;
            try {
                const auto fields=command_fields(line);
                const auto type=fields.at("type");
                if(type=="quit")running=false;
                else if(type=="title")SDL_SetWindowTitle(g_window,fields.at("text").c_str());
                else if(type=="idle"){
                    if(frames.enabled()&&!frames.flush())throw std::runtime_error("Frame dump flush failed");
                    th04_live_idle();active=false;th05_draw();dirty=true;
                }
                else if(type=="stage_init"){
                    if(!th04_live_init(line.c_str()))return 1;
                    if(frames.enabled())active_segment=fields.count("segment")?std::stoi(fields.at("segment")):1;
                    active=true;next_body=0;needs_draw=true;dirty=true;
                }else if(type=="frame"){
                    if(!active)throw std::runtime_error("frame without stage_init");
                    const int frame=std::stoi(fields.at("frame"));
                    if(frame<next_body||frame>65535)throw std::runtime_error("Non-monotonic/invalid body");
                    const int key=std::stoi(fields.at("key")),shift=std::stoi(fields.at("shift"));
                    if(key<0||key>65535||shift<0||shift>255)throw std::runtime_error("Invalid input");
                    if(frames.enabled()&&fields.count("segment"))active_segment=std::stoi(fields.at("segment"));
                    while(next_body<=frame){
                        const bool dumping=frames.enabled();
                        if(!th04_live_frame(next_body,next_body==frame?key:0,next_body==frame?shift:0,dumping?1:0))throw std::runtime_error("Stage body did not complete");
                        if(dumping&&!frames.frame(active_segment,next_body,1u|(next_body<frame?2u:0u)))throw std::runtime_error("Frame dump write failed");
                        ++next_body;dirty=true;needs_draw=!dumping;
                        // A large boundary gap must not starve the OS event queue.
                        while(SDL_PollEvent(&ev)){
                            if(ev.type==SDL_EVENT_QUIT||(ev.type==SDL_EVENT_KEY_DOWN&&ev.key.scancode==SDL_SCANCODE_ESCAPE))running=false;
                            if(ev.type==SDL_EVENT_KEY_DOWN&&!ev.key.repeat&&ev.key.scancode==SDL_SCANCODE_F11)th04_desktop::ToggleFullscreen();
                        }
                        if(!running)break;
                    }
                }else if(type=="capture"){
                    if(needs_draw){th05_draw();needs_draw=false;}
                    th05_read_framebuffer(rgba.data());
                    if(!write_rgba_png(std::filesystem::u8path(fields.at("path")),rgba.data(),640,480))throw std::runtime_error("Capture failed");
                }else throw std::runtime_error("Unknown command type");
            }catch(const std::exception& e){std::cerr<<"[mirror] "<<e.what()<<"\n";return 1;}
            if(th04_desktop::NowMs()>=deadline)break;
        }
        if(dirty){if(needs_draw)th05_draw();th05_present();th04_desktop::SwapWindowBuffers();}
        if(eof&&pending.find('\n')==std::string::npos){if(!pending.empty()){pending+='\n';continue;}break;}
        SDL_Delay(1);
    }
    return th05_alive()?0:1;
#else
    (void)frames;
    std::cerr<<"[mirror] Windows pipe input is required\n";return 1;
#endif
}

int run_desktop(const RunOptions& opt) {
    g_asset_dir = opt.asset_dir;
    g_explicit_asset_dir = opt.explicit_asset_dir;
    g_last_error.clear();
    std::fill_n(g_scancode_down, SDL_SCANCODE_COUNT, false);
    int smoke_frames=opt.smoke_frames;
    g_smoke_mode = !opt.live_mirror && !opt.watch && (smoke_frames > 0 || !opt.replay_trace.empty() || opt.demo>0);
    g_muted=opt.mute||(opt.live_mirror&&!opt.smoke_audio);
    g_unpaced=opt.live_mirror||opt.watch;
    std::copy(opt.win_rect,opt.win_rect+4,g_win_rect);
    if(opt.live_mirror&&(opt.demo||opt.launch_stage>=0||!opt.replay_trace.empty()||!opt.replay_file.empty()||smoke_frames)){
        std::cerr<<"[mirror] --live-mirror is an exclusive launch mode\n";return 1;
    }
    if(opt.watch&&opt.replay_trace.empty()&&!opt.demo){std::cerr<<"--watch requires --replay-trace or --demo\n";return 1;}
    if(opt.seed_known)th04_set_seed(opt.seed);
    if(!opt.replay_trace.empty() && (opt.segment<0 || opt.demo || opt.launch_stage>=0)){
        std::cerr<<"[th04-port] --replay-trace requires --segment N and cannot be combined with --demo/--stage\n";return 1;
    }
    if(!opt.replay_file.empty() && (!opt.replay_trace.empty() || opt.demo || opt.launch_stage>=0)){
        std::cerr<<"[th04-port] --replay-file cannot be combined with another launch mode\n";return 1;
    }
    FrameDump frames;
    if(!opt.dump_frames.empty()&&!frames.open(opt.dump_frames))return 1;
    const bool dump_frames=frames.enabled();
    const int dump_segment=!opt.replay_trace.empty()?opt.segment:opt.demo?opt.demo:1;
    if(!opt.dump_trace.empty()&&!th04_dump_trace(opt.dump_trace.u8string().c_str()))return 1;
    if (!th05_initialize()) {
        std::cerr << "[th04-port] th05_initialize() failed"
                  << (g_last_error.empty() ? "" : (": " + g_last_error)) << "\n";
#ifdef _WIN32
        if (!g_smoke_mode && !opt.live_mirror) {
            const bool is_asset_error = (g_last_error.find("ED/OP DAT") != std::string::npos);
            if (is_asset_error || g_last_error.empty()) {
                std::wstring msg =
                    L"\u672a\u627e\u5230\u300a\u4e1c\u65b9\u5e7b\u60f3\u4e61\u300b\u539f\u7248\u8d44\u6e90\u6587\u4ef6\uff01\n\n"
                    L"\u8bf7\u5c06\u4ee5\u4e0b\u4e24\u4e2a\u6587\u4ef6\u653e\u5165\u672c\u7a0b\u5e8f\u540c\u7ea7\u76ee\u5f55\u6216 GENSO \u6587\u4ef6\u5939\uff1a\n"
                    L"  \u2022 \u6771\u65b9\u5e7b\u60f3.\u90f7\n"
                    L"  \u2022 \u5e7b\u60f3\u90f7ED.DAT\n";
                if (!g_last_error.empty()) msg += L"\n" + utf8_to_wide(g_last_error.c_str());
                MessageBoxW(nullptr, msg.c_str(), L"th04-port - \u7f3a\u5c11\u6e38\u620f\u8d44\u6e90", MB_OK | MB_ICONWARNING);
            } else {
                const std::wstring werr = utf8_to_wide(g_last_error.c_str());
                MessageBoxW(nullptr, werr.c_str(), L"th04-port - \u521d\u59cb\u5316\u5931\u8d25", MB_OK | MB_ICONERROR);
            }
        }
#endif
        return 1;
    }
    if (g_smoke_mode && opt.smoke_audio) {
        th04_desktop::InitAudio();
    }
    if(!opt.replay_file.empty()){
        if(!th05_replay_open(opt.replay_file.u8string().c_str(),opt.replay_stage)){th05_shutdown();return 1;}
    } else if(!opt.replay_trace.empty()){
        if(!th04_replay_trace(opt.replay_trace.u8string().c_str(),opt.segment,opt.trace_playperf,opt.trace_turbo)){th05_shutdown();return 1;}
        if(!smoke_frames)smoke_frames=th04_trace_frame_count();
    } else if(opt.demo){
        if(!th04_launch_demo(opt.demo,opt.demo_rec.u8string().c_str())){th05_shutdown();return 1;}
        if(!smoke_frames)smoke_frames=4200;
    } else if (opt.launch_practice && opt.launch_stage >= 0) {
        if (!th04_launch_practice(opt.launch_stage, opt.launch_chara, opt.launch_shot, opt.launch_warp, std::max(0, opt.launch_section))) {
            std::cerr << "[th04-port] th04_launch_practice() failed.\n";
            return 1;
        }
    } else if (opt.launch_stage >= 0) {
        if (!th04_launch_stage(opt.launch_stage, opt.launch_chara, opt.launch_shot, opt.launch_warp)) {
            std::cerr << "[th04-port] th04_launch_stage() failed.\n";
            return 1;
        }
    }

    if(opt.live_mirror){const int result=run_live_mirror(frames);const bool closed=frames.close();th05_shutdown();return closed?result:1;}
    if(dump_frames)frames.begin_stage();

    if (smoke_frames > 0 && !opt.watch) {
        std::vector<uint8_t> rgba(640 * 480 * 4);
        std::vector<bool> captured(opt.captures.size(), false);
        bool capture_failed = false;
        std::string last_status;
        for (int f = 0; f < smoke_frames && th05_alive(); ++f) {
            for (const auto& k : opt.keys) {
                if (f == k.start_frame) th05_key(k.vk, 1);
                if (f == k.end_frame) th05_key(k.vk, 0);
            }
            bool want_capture = false;
            for (const auto& c : opt.captures) {
                if (c.frame == f) { want_capture = true; break; }
            }
            th05_tick((dump_frames || want_capture || opt.smoke_render_all) ? 1 : 0);
            if(dump_frames&&!frames.completed_stage_body(dump_segment)){th05_shutdown();return 1;}
            if (opt.smoke_trace) {
                char buf[256]{};
                th04_debug_status(buf, sizeof(buf));
                if (last_status != buf) {
                    std::cout << "[trace f=" << f << "] " << buf << "\n";
                    last_status = buf;
                }
            }
            if (!th05_alive()) {
                std::cerr << "[th04-port] th05_alive() became false at frame " << f << "\n";
                break;
            }
            if (want_capture) {
                th05_read_framebuffer(rgba.data());
                for (std::size_t ci = 0; ci < opt.captures.size(); ++ci) {
                    const auto& c = opt.captures[ci];
                    if (c.frame == f) {
                        if (write_rgba_png(c.path, rgba.data(), 640, 480)) {
                            captured[ci] = true;
                            std::cout << "[th04-port] Captured frame " << f << " -> " << c.path.u8string() << "\n";
                        } else {
                            capture_failed = true;
                            std::cerr << "[th04-port] Failed to write capture " << c.path.u8string() << "\n";
                        }
                    }
                }
            }
        }
        for (std::size_t ci = 0; ci < opt.captures.size(); ++ci) {
            if (!captured[ci]) {
                capture_failed = true;
                std::cerr << "[th04-port] Requested capture at frame " << opt.captures[ci].frame
                          << " was not executed (" << opt.captures[ci].path.u8string() << ")\n";
            }
        }
        const bool success=th05_alive()!=0 && !capture_failed;
        const bool complete=opt.replay_trace.empty()||th04_trace_complete();
        if(opt.demo||!opt.replay_trace.empty()){
            char status[512]{};th04_debug_status(status,sizeof(status));
            std::cout<<"[trace-end] "<<status<<" complete="<<complete<<"\n";
            if(!complete)std::cerr<<"[trace] Replay incomplete: simulation stopped/blocked before the recorded endpoint. No golden states were forced.\n";
        }
        const bool saved=opt.save_replay.empty()||th05_replay_save(opt.save_replay.u8string().c_str());
        const bool closed=frames.close();
        th05_shutdown();
        return !success||!saved||!closed?1:complete?0:2;
    }

    double last_ms = th04_desktop::NowMs();
    double accumulator_s = 0.0;
    bool running = true,paused=false,fast=false,user_exit=false;
    int watched=0;
    std::vector<bool> watch_captured(opt.captures.size(), false);
    bool watch_capture_failed = false;

    while (running && th05_alive()) {
        SDL_Event ev;
        while (SDL_PollEvent(&ev)) {
            if (ev.type == SDL_EVENT_QUIT) {
                running = false;user_exit=true;
            } else if (ev.type == SDL_EVENT_KEY_DOWN || ev.type == SDL_EVENT_KEY_UP) {
                const bool down = (ev.type == SDL_EVENT_KEY_DOWN);
                if (down && !ev.key.repeat && ev.key.scancode == SDL_SCANCODE_F11) {
                    th04_desktop::ToggleFullscreen();
                    continue;
                }
                if(opt.watch){
                    if(down&&ev.key.scancode==SDL_SCANCODE_ESCAPE){running=false;user_exit=true;}
                    if(down&&!ev.key.repeat&&ev.key.scancode==SDL_SCANCODE_SPACE)paused=!paused;
                    if(ev.key.scancode==SDL_SCANCODE_LCTRL)fast=down;
                    continue;
                }
                const SDL_Scancode sc = ev.key.scancode;
                if (sc >= 0 && sc < SDL_SCANCODE_COUNT) g_scancode_down[sc] = down;
                const int vk = sdl_scancode_to_vk(sc);
                if (vk != 0) {
                    th05_key(vk, is_vk_held(vk) ? 1 : 0);
                }
            } else if (!opt.watch && ev.type == SDL_EVENT_MOUSE_MOTION) {
                double gx = -1, gy = -1;
                if (map_window_point_to_game(ev.motion.x, ev.motion.y, gx, gy)) th05_mouse(gx, gy, -1);
                else th05_mouse(-1, -1, -1);
            } else if (!opt.watch && (ev.type == SDL_EVENT_MOUSE_BUTTON_DOWN || ev.type == SDL_EVENT_MOUSE_BUTTON_UP)) {
                if (ev.button.button == SDL_BUTTON_LEFT) {
                    double gx = -1, gy = -1;
                    const bool inside = map_window_point_to_game(ev.button.x, ev.button.y, gx, gy);
                    if (ev.type == SDL_EVENT_MOUSE_BUTTON_DOWN) {
                        if (inside) th05_mouse(gx, gy, 1);
                    } else {
                        th05_mouse(inside ? gx : -1, inside ? gy : -1, 0);
                    }
                }
            } else if (ev.type == SDL_EVENT_WINDOW_FOCUS_LOST) {
                std::fill_n(g_scancode_down, SDL_SCANCODE_COUNT, false);
                if(!opt.watch){th05_mouse(-1,-1,0);th05_focus(0);}else fast=false;
            } else if (ev.type == SDL_EVENT_WINDOW_FOCUS_GAINED) {
                if(!opt.watch)th05_focus(1);
            }
        }

        const double now_ms = th04_desktop::NowMs();
        double dt_s = (now_ms - last_ms) / 1000.0;
        last_ms = now_ms;
        if (dt_s > 0.07) dt_s = 0.07;
        if(!running)break;
        if(opt.watch&&paused){accumulator_s=0;SDL_Delay(1);continue;}
        accumulator_s += dt_s * ((opt.watch&&fast)?4.0:1.0);

        const double step_s = std::max(0.005, th05_frame_seconds()*(opt.watch?56.0/56.4:1.0));
        // A playable tick owns one swap and one subsequent sound commit.
        // Only the accelerated trace viewer may skip intermediate renders.
        const int max_steps = opt.watch && fast ? 4 : 1;
        if (max_steps == 1) accumulator_s = std::min(accumulator_s, 2 * step_s);
        int steps = 0;
        while (accumulator_s >= step_s && steps < max_steps && th05_alive()) {
            const bool is_last = (accumulator_s - step_s < step_s) || (steps + 1 == max_steps);
            if(opt.watch){
                for(const auto& k:opt.keys){if(watched==k.start_frame)th05_key(k.vk,1);if(watched==k.end_frame)th05_key(k.vk,0);}
                bool capture=false;for(const auto& c:opt.captures)if(c.frame==watched)capture=true;
                th05_tick((dump_frames||is_last||capture||watched+1>=smoke_frames)?1:0);
                if(dump_frames&&!frames.completed_stage_body(dump_segment)){th05_shutdown();return 1;}
                if(capture){
                    std::vector<uint8_t> rgba(640*480*4);
                    th05_read_framebuffer(rgba.data());
                    for(std::size_t ci=0;ci<opt.captures.size();++ci){
                        const auto& c=opt.captures[ci];
                        if(c.frame==watched){
                            if(write_rgba_png(c.path,rgba.data(),640,480)) watch_captured[ci]=true;
                            else { watch_capture_failed=true; std::cerr<<"[th04-port] Failed to write capture "<<c.path.u8string()<<"\n"; }
                        }
                    }
                }
                if(++watched>=smoke_frames){running=false;++steps;break;}
            }else {
                // Sample the free-running TRAM clock even after long pauses.
                // The simulation accumulator and replay inputs are independent.
                th5w::original::SampleDisplayTime(now_ms);
                th05_motion((accumulator_s-step_s)/step_s,0);
                th05_tick(1);
                if(dump_frames&&!frames.completed_stage_body(dump_segment)){th05_shutdown();return 1;}
            }
            accumulator_s -= step_s;
            ++steps;
        }
        if (steps > 0 || (!opt.watch && th05_motion(accumulator_s/step_s,1))) {
            th05_present();
            th04_desktop::SwapWindowBuffers();
            if (steps > 0) th05_post_present();
        }
        SDL_Delay(1);
    }

    if (opt.watch && !user_exit) {
        for (std::size_t ci = 0; ci < opt.captures.size(); ++ci) {
            if (!watch_captured[ci]) {
                watch_capture_failed = true;
                std::cerr << "[th04-port] Requested capture at frame " << opt.captures[ci].frame
                          << " was not executed (" << opt.captures[ci].path.u8string() << ")\n";
            }
        }
    }
    const bool saved=opt.save_replay.empty()||th05_replay_save(opt.save_replay.u8string().c_str());
    const bool complete=!opt.watch||user_exit||opt.replay_trace.empty()||th04_trace_complete();
    const bool success=th05_alive()!=0 && !watch_capture_failed;
    const bool closed=frames.close();
    th05_shutdown();
    return !saved||!success||!closed?1:complete?0:2;
}

} // namespace

#if defined(TH04_ROUND2_TEST)
int RunRound2Tests();
int main() {
    g_smoke_mode = true;
    if (sdl_scancode_to_vk(SDL_SCANCODE_KP_7)!=103 || sdl_scancode_to_vk(SDL_SCANCODE_KP_9)!=105 ||
        sdl_scancode_to_vk(SDL_SCANCODE_KP_1)!=97 || sdl_scancode_to_vk(SDL_SCANCODE_KP_3)!=99) return 1;
    return RunRound2Tests();
}
#elif defined(_WIN32)
int wmain(int argc, wchar_t* argv[]) {
    SetConsoleOutputCP(CP_UTF8);
    RunOptions opt;
    {
        wchar_t exe_buf[MAX_PATH]{};
        const DWORD exe_len = GetModuleFileNameW(nullptr, exe_buf, MAX_PATH);
        const std::filesystem::path exe_dir = (exe_len > 0 && exe_len < MAX_PATH)
            ? std::filesystem::path(exe_buf).parent_path()
            : std::filesystem::current_path();
        const auto has_dat = [](const std::filesystem::path& dir) {
            std::error_code ec;
            return !dir.empty() && (
                std::filesystem::exists(dir / L"\u5e7b\u60f3\u90f7ED.DAT", ec) ||
                std::filesystem::exists(dir / L"\u6771\u65b9\u5e7b\u60f3.\u90f7", ec)
            );
        };
        const std::filesystem::path candidates[] = {
            exe_dir,
            exe_dir / L"GENSO",
            exe_dir / L"assets",
            std::filesystem::current_path(),
            std::filesystem::current_path() / L"GENSO",
        };
        opt.asset_dir = exe_dir;
        for (const auto& dir : candidates) {
            if (has_dat(dir)) {
                opt.asset_dir = dir;
                break;
            }
        }
    }
    auto parse_int = [](const std::wstring& s, int& out) -> bool {
        if (s.empty()) return false;
        try {
            std::size_t used = 0;
            const long long v = std::stoll(s, &used, 10);
            if (used != s.size() || v < INT_MIN || v > INT_MAX) return false;
            out = static_cast<int>(v);
            return true;
        } catch (...) {
            return false;
        }
    };
    auto need_value = [&](int& idx, const char* flag, std::wstring& out) -> bool {
        if (idx + 1 >= argc || !argv[idx + 1][0]) {
            std::cerr << "[th04-port] " << flag << " requires a value\n";
            return false;
        }
        out = argv[++idx];
        return true;
    };
    auto need_int = [&](int& idx, const char* flag, int& out) -> bool {
        std::wstring val;
        if (!need_value(idx, flag, val)) return false;
        if (!parse_int(val, out)) {
            std::cerr << "[th04-port] Invalid integer for " << flag << "\n";
            return false;
        }
        return true;
    };
    for (int i = 1; i < argc; ++i) {
        std::wstring a = argv[i];
        std::wstring val;
        if (a == L"--assets") {
            if (!need_value(i, "--assets", val)) return 1;
            opt.asset_dir = std::filesystem::path(val);
            opt.explicit_asset_dir = true;
        } else if (a == L"--live-mirror") {
            opt.live_mirror=true;
        } else if (a == L"--watch") {
            opt.watch=true;
        } else if (a == L"--mute") {
            opt.mute=true;
        } else if (a == L"--seed") {
            if (!need_value(i, "--seed", val)) return 1;
            try {
                std::size_t used=0;
                const auto seed=std::stoull(val,&used,10);
                if(used!=val.size()||seed>0xffffffffull)throw std::runtime_error("Invalid seed");
                opt.seed=static_cast<uint32_t>(seed);opt.seed_known=true;
            }catch(const std::exception&){std::cerr<<"Invalid --seed uint32\n";return 1;}
        } else if (a == L"--win-rect") {
            if (!need_value(i, "--win-rect", val)) return 1;
            wchar_t tail=0;
            if(swscanf(val.c_str(),L"%d,%d,%d,%d%c",&opt.win_rect[0],&opt.win_rect[1],&opt.win_rect[2],&opt.win_rect[3],&tail)!=4||opt.win_rect[2]<=0||opt.win_rect[3]<=0){std::cerr<<"Invalid --win-rect X,Y,W,H\n";return 1;}
        } else if (a == L"--smoke-frames") {
            if (!need_int(i, "--smoke-frames", opt.smoke_frames) || opt.smoke_frames < 0) { std::cerr << "Invalid --smoke-frames\n"; return 1; }
        } else if (a == L"--render-all") {
            opt.smoke_render_all = true;
        } else if (a == L"--with-audio") {
            opt.smoke_audio = true;
        } else if (a == L"--dump-frames") {
            if (!need_value(i, "--dump-frames", val)) return 1;
            opt.dump_frames=std::filesystem::path(val);
        } else if (a == L"--dump-trace") {
            if (!need_value(i, "--dump-trace", val)) return 1;
            opt.dump_trace=std::filesystem::path(val);
        } else if (a == L"--replay-trace") {
            if (!need_value(i, "--replay-trace", val)) return 1;
            opt.replay_trace=std::filesystem::path(val);
        } else if (a == L"--segment") {
            if (!need_int(i, "--segment", opt.segment)) return 1;
        } else if (a == L"--replay-file") {
            if (!need_value(i, "--replay-file", val)) return 1;
            opt.replay_file=std::filesystem::path(val);
        } else if (a == L"--replay-stage") {
            if (!need_int(i, "--replay-stage", opt.replay_stage)) return 1;
        } else if (a == L"--save-replay") {
            if (!need_value(i, "--save-replay", val)) return 1;
            opt.save_replay=std::filesystem::path(val);
        } else if (a == L"--demo-rec") {
            if (!need_value(i, "--demo-rec", val)) return 1;
            opt.demo_rec=std::filesystem::path(val);
        } else if (a == L"--demo") {
            if (!need_int(i, "--demo", opt.demo)) return 1;
        } else if (a == L"--trace-playperf") {
            if (!need_int(i, "--trace-playperf", opt.trace_playperf)) return 1;
        } else if (a == L"--trace-turbo") {
            if (!need_int(i, "--trace-turbo", opt.trace_turbo)) return 1;
        } else if (a == L"--trace") {
            opt.smoke_trace = true;
        } else if (a == L"--stage") {
            if (!need_int(i, "--stage", opt.launch_stage)) return 1;
        } else if (a == L"--chara") {
            if (!need_int(i, "--chara", opt.launch_chara)) return 1;
        } else if (a == L"--shot") {
            if (!need_int(i, "--shot", opt.launch_shot)) return 1;
        } else if (a == L"--warp") {
            if (!need_int(i, "--warp", opt.launch_warp)) return 1;
        } else if (a == L"--practice") {
            opt.launch_practice = true;
        } else if (a == L"--section") {
            if (!need_int(i, "--section", opt.launch_section)) return 1;
        } else if (a == L"--capture") {
            if (!need_value(i, "--capture", val)) return 1;
            const auto colon = val.find(L':');
            CaptureSpec c;
            if (colon == std::wstring::npos || colon == 0 || colon + 1 >= val.size() ||
                !parse_int(val.substr(0, colon), c.frame) || c.frame < 0) {
                std::cerr << "[th04-port] Invalid --capture FRAME:PATH\n";
                return 1;
            }
            c.path = std::filesystem::path(val.substr(colon + 1));
            opt.captures.push_back(std::move(c));
        } else if (a == L"--key") {
            if (!need_value(i, "--key", val)) return 1;
            const auto dash = val.find(L'-');
            const auto colon = val.find(L':');
            KeySpec k;
            if (dash == std::wstring::npos || colon == std::wstring::npos || dash >= colon ||
                !parse_int(val.substr(0, dash), k.start_frame) ||
                !parse_int(val.substr(dash + 1, colon - dash - 1), k.end_frame) ||
                !parse_int(val.substr(colon + 1), k.vk) ||
                k.start_frame < 0 || k.end_frame < k.start_frame) {
                std::cerr << "[th04-port] Invalid --key START-END:VK\n";
                return 1;
            }
            opt.keys.push_back(k);
        } else if (!a.empty() && a[0] != L'-') {
            opt.asset_dir = std::filesystem::path(a);
            opt.explicit_asset_dir = true;
        } else {
            std::cerr << "[th04-port] Unknown argument\n";
            return 1;
        }
    }
    return run_desktop(opt);
}
#else
int main(int argc, char* argv[]) {
    RunOptions opt;
    opt.asset_dir = ".";
    for(int i=1;i<argc;++i){
        const std::string a=argv[i];
        if(a=="--dump-frames"){
            if(i+1>=argc||!argv[i+1][0]){std::cerr<<"--dump-frames requires a path\n";return 1;}
            opt.dump_frames=std::filesystem::path(argv[++i]);
        }else if(a=="--assets"&&i+1<argc)opt.asset_dir=argv[++i];
        else if(a=="--smoke-frames"&&i+1<argc)opt.smoke_frames=std::stoi(argv[++i]);
        else if(a=="--demo"&&i+1<argc)opt.demo=std::stoi(argv[++i]);
        else if(a=="--demo-rec"&&i+1<argc)opt.demo_rec=argv[++i];
        else if(a=="--replay-trace"&&i+1<argc)opt.replay_trace=argv[++i];
        else if(a=="--segment"&&i+1<argc)opt.segment=std::stoi(argv[++i]);
        else if(a=="--watch")opt.watch=true;
        else if(a=="--live-mirror")opt.live_mirror=true;
        else if(a=="--mute")opt.mute=true;
        else if(a=="--render-all")opt.smoke_render_all=true;
        else if(!a.empty()&&a[0]!='-')opt.asset_dir=a;
    }
    return run_desktop(opt);
}
#endif
