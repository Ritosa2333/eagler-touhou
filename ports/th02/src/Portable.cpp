#include "Portable.hpp"
#include "Output.hpp"
#include "frame_pacing.hpp"
#include <algorithm>
#include <mutex>
#include <stdexcept>
#include <string>
#include <utility>
#ifdef _WIN32
#define NOMINMAX
#include <windows.h>
#endif

namespace {
namespace pc98 = eagler::pc98;
namespace portable = soew::portable;

portable::Output* active = nullptr;
std::mutex picker;
std::string chosenReplay;

int CellWidth(wchar_t ch) {
    return ch < 128 || (ch >= 0xff61 && ch <= 0xff9f) ? 8 : 16;
}

void SDLCALL PickReplay(void*, const char* const* files, int) {
    if (files && files[0]) {
        std::lock_guard lock(picker);
        chosenReplay = files[0];
    }
}
}

namespace soew::portable {
#ifdef _WIN32
// Use the host API outside the emulated window declarations.
void* LockReplays(const std::filesystem::path& path) {
    const auto handle = CreateFileW(path.c_str(),GENERIC_WRITE | DELETE,0,nullptr,CREATE_NEW,
        FILE_ATTRIBUTE_TEMPORARY | FILE_FLAG_DELETE_ON_CLOSE | FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
    if (handle == INVALID_HANDLE_VALUE)
        throw std::filesystem::filesystem_error("Cannot lock SoEW replay directory",path,
            std::error_code(static_cast<int>(GetLastError()),std::system_category()));
    return handle;
}
void UnlockReplays(void* handle) { CloseHandle(handle); }
#endif
Output::Output(const std::string& directory) : pixels(640*400) {
    if (!font.Open(directory)) throw std::runtime_error("Cannot load PC-98 fonts in " + directory);
    active = this;
}
Output::~Output() {
    soew_host_close();
    active = nullptr;
}

void Output::ImportReplay() {
    std::string name;
    {
        std::lock_guard lock(picker);
        name = std::exchange(chosenReplay, {});
    }
    if (!name.empty()) {
        replay = pc98::Utf8Path(name);
        soew_full_import_replay();
    }
}

void Output::Mix(pc98::Audio& output, bool roomPaused) {
    if (paused || roomPaused) return;
    phase += 48000 * pc98_refresh_den;
    const unsigned length = 2 * (phase / pc98_refresh_num);
    phase %= pc98_refresh_num;
    mixed.assign(length, 0);
    for (auto& channel : channels) {
        unsigned offset = 0;
        while (!channel.empty() && offset < length) {
            auto& head = channel.front();
            const unsigned take = std::min(head.count, length-offset);
            for (unsigned i = 0; i < take; ++i) {
                const int sum = mixed[offset] + head.samples[i];
                mixed[offset++] = std::int16_t(std::clamp(sum, -32768, 32767));
            }
            head.samples += take;
            head.count -= take;
            if (!head.count) {
                soew_host_audio_done(head.header);
                channel.pop_front();
            }
        }
    }
    output = {mixed.data(), int(length * sizeof(std::int16_t)), 1};
}
}

void host_audio_write(unsigned channel, void* header, const void* bytes, unsigned length) {
    active->channels.at(channel).push_back({header, static_cast<const std::int16_t*>(bytes), length/2});
}
void host_audio_pause(int paused) { active->paused = paused != 0; }
void host_audio_reset(unsigned channel) {
    if (!active) return;
    auto& queued = active->channels.at(channel);
    for (auto& buffer : queued) soew_host_audio_done(buffer.header);
    queued.clear();
    if (!channel) active->paused = false;
}
void host_present(const std::uint32_t* pixels, int width, int height) {
    if (width != 640 || height != 400) throw std::runtime_error("Unexpected TH02 framebuffer size");
    std::copy_n(pixels, 640 * 400, active->pixels.begin());
}
void host_title(const wchar_t* value) {
    if (auto* window = SDL_GetKeyboardFocus()) {
        auto* utf8 = SDL_iconv_wchar_utf8(value);
        if (utf8) SDL_SetWindowTitle(window, utf8);
        SDL_free(utf8);
    }
}
void host_exit() { active->running = false; }
void host_fullscreen(int yes) {
    if (auto* window = SDL_GetKeyboardFocus())
        SDL_SetWindowFullscreen(window, yes != 0);
}
void host_replay() {
    static const SDL_DialogFileFilter filter{"Replay", "rep"};
    SDL_ShowOpenFileDialog(PickReplay, nullptr, SDL_GetKeyboardFocus(), &filter, 1, nullptr, false);
}
double soew_web_touch_motion() { return active->motion ? active->motion() : 0; }
int soew_web_dialogue_fast_forward() { return active->fastForward; }

int host_decode(const char* text, int size, wchar_t* out, int capacity) {
    int length = 0;
    for (int i=0; i<size; ++i) {
        unsigned code = static_cast<unsigned char>(text[i]);
        if ((code >= 0x81 && code <= 0x9f) || (code >= 0xe0 && code <= 0xfc)) {
            if (++i >= size) return 0;
            code = (code << 8) | static_cast<unsigned char>(text[i]);
        }
        const auto unicode = active->font.Unicode(std::uint16_t(code));
        if ((!unicode && code) || unicode == 0xfffd) return 0;
        if (out) {
            if (length >= capacity) return 0;
            out[length] = wchar_t(unicode);
        }
        ++length;
    }
    return length;
}

int host_has_cell(wchar_t code, int) {
    std::uint8_t cell[32]{};
    return active->font.Draw(code, true, cell);
}

void host_text(std::uint32_t* pixels, int width, int height, int x, int y,
               int left, int top, int right, int bottom, const wchar_t* text, int length,
               const wchar_t*, int size, int bold, unsigned color, unsigned flags,
               int opaque, unsigned background) {
    if (length < 0) length = int(std::char_traits<wchar_t>::length(text));
    if (size <= 0 || !length) return;
    const auto advance = [&](wchar_t code) { return (CellWidth(code) * size + 8) / 16; };
    if (flags & 2) {
        x = right;
        for (int i=0; i<length; ++i) x -= advance(text[i]);
    }
    if (flags & 8) y = bottom - size;
    left = std::max(left, 0);
    top = std::max(top, 0);
    right = std::min(right, width);
    bottom = std::min(bottom, height);
    for (int i=0; i<length && x<right; ++i) {
        std::uint8_t cell[32]{};
        active->font.Draw(text[i], true, cell);
        const int next = x + advance(text[i]);
        for (int row=std::max(top,y); row<std::min(bottom,y+size); ++row) {
            const int v = (row-y)*16/size;
            for (int col=std::max(left,x); col<std::min(right,next); ++col) {
                const int u = (col-x)*CellWidth(text[i])/(next-x);
                auto& pixel = pixels[row*width+col];
                const auto ink = [&](int pos) { return cell[16*(pos/8)+v] & (128 >> (pos%8)); };
                if (ink(u) || (bold && u>0 && ink(u-1))) pixel=color;
                else if (opaque) pixel=background;
            }
        }
        x = next;
    }
}
void host_paint_cells(std::uint32_t* pixels, int width, int height, const wchar_t* text,
                      unsigned length, int x, int y, unsigned color, int) {
    host_text(pixels,width,height,x,y,0,0,width,height,text,int(length),nullptr,16,0,color,0,0,0);
}
