#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <SDL3/SDL.h>
#include <GL/gl.h>
#include "desktop_host.hpp"
#include "audio_driver.hpp"
#include "pmd_synth.hpp"
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <string>

extern "C" {
int th05_initialize();
int th05_tick(int);
void th05_present();
double th05_frame_seconds();
int th05_motion(double,int);
int th05_alive();
void th05_key(int,int);
void th05_focus(int);
void th05_shutdown();
int th05_pointer(int,int,double,double,int);
void th05_pointer_cancel();
int th05_wheel(int);
void th05_practice_configure(int);
void th05_language_configure(const char*,const char*,int);
}

namespace {
SDL_Window* window;
th05::AudioDriver audio;
th05::PmdSynth synth;
float musicGain=1, effectGain=1, trackGain=1;
bool active=true;
struct Effect {
    std::vector<int16_t> samples;
    size_t offset=0;
};
std::array<Effect,16> effects;

void initAudio() {
    SDL_AudioSpec target{SDL_AUDIO_S16,2,44100};
    for(int id=1;id<=15;id++) {
        char name[32];
        snprintf(name,sizeof(name),"se/s%02d.wav",id);
        SDL_AudioSpec source;
        Uint8 *wav,*pcm;
        Uint32 size;
        int bytes;
        if(!SDL_LoadWAV(name,&source,&wav,&size)) continue;
        if(SDL_ConvertAudioSamples(&source,wav,size,&target,&pcm,&bytes)){
            auto& fx=effects[id];
            auto samples=reinterpret_cast<int16_t*>(pcm);
            fx.samples.assign(samples,samples+bytes/2);
            fx.offset=fx.samples.size();
            SDL_free(pcm);
        }
        SDL_free(wav);
    }
    audio.init([](int16_t* output,size_t frames){
        if(!active){std::fill_n(output,frames*2,0);return;}
        synth.render_stereo_i16(output,frames);
        for(auto& fx:effects){
            auto n=std::min(frames*2,fx.samples.size()-fx.offset);
            for(size_t i=0;i<n;i++)
                output[i]=std::clamp(output[i]+int(effectGain*fx.samples[fx.offset++]),-32768,32767);
        }
    });
}

std::wstring decode_to_wide(const void* ptr, int size, int codepage) {
    if (!ptr || size <= 0) return {};
    if (codepage == 12000) return {static_cast<const wchar_t*>(ptr),size_t(size)};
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
}

namespace desktop {
double NowMs() noexcept {return SDL_GetTicksNS()/1e6;}
void* GetGLProcAddress(const char* name) noexcept {return reinterpret_cast<void*>(SDL_GL_GetProcAddress(name));}
void ReportError(const char* msg) noexcept {
    SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR,"uth05",msg,window);
}
void ToggleFullscreen(){SDL_SetWindowFullscreen(window,!(SDL_GetWindowFlags(window)&SDL_WINDOW_FULLSCREEN));}

void Viewport(int& x,int& y,int& w,int& h){
    int width,height;
    SDL_GetWindowSizeInPixels(window,&width,&height);
    int scale=std::min(width/8,height/5);
    w=8*scale; h=5*scale;
    x=(width-w)/2; y=(height-h)/2;
}

bool LoadMusic(const unsigned char* data,int size){
    th05::PmdSynth song;
    std::string error;
    if(!song.load_pmd(data,size,&error)){SDL_Log("%s",error.c_str());return false;}
    std::lock_guard lock(audio.mutex());
    synth.adopt_bgm(song);
    synth.set_bgm_volume(musicGain*trackGain);
    synth.set_paused(true);
    return true;
}
void MusicAction(int action,double value){
    std::lock_guard lock(audio.mutex());
    switch(action){
    case 0:synth.stop_bgm();break;
    case 1:case 3:synth.set_paused(false);break;
    case 2:synth.set_paused(true);break;
    case 5:trackGain=float(value);synth.set_bgm_volume(musicGain*trackGain);break;
    }
}
void SetLevels(int music,int sound){
    std::lock_guard lock(audio.mutex());
    musicGain=music/100.f;effectGain=sound/100.f;
    synth.set_bgm_volume(musicGain*trackGain);
}
int Measure(){std::lock_guard lock(audio.mutex());return synth.measure();}
std::array<int,8> Notes(){std::lock_guard lock(audio.mutex());return synth.piano();}
void Focus(bool focused){std::lock_guard lock(audio.mutex());active=focused;}
void Sound(int id){
    if(id>0 && id<int(effects.size())){
        std::lock_guard lock(audio.mutex());
        effects[id].offset=0;
    }
}
}

void raster_cells(const void* ptr,int size,int codepage,intptr_t out,int width,bool chinese,bool ui,int fontSize){
    auto out_rgba=reinterpret_cast<unsigned char*>(out);
    if (!out_rgba || width <= 0) return;
    std::memset(out_rgba, 0, static_cast<std::size_t>(width) * 16U * 4U);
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
    // Keep the same half-width face for mixed game strings and single UI cells.
    // Ume Gothic is installed privately for this process, not in Windows.
    const auto makeFont=[&](const wchar_t* name){
        return CreateFontW(-fontSize,0,0,0,FW_NORMAL,FALSE,FALSE,FALSE,DEFAULT_CHARSET,
            OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,NONANTIALIASED_QUALITY,FIXED_PITCH,name);
    };
    HFONT gothic=makeFont(L"Ume Gothic");
    HFONT song=makeFont(L"SimSun");
    HGDIOBJ old_font=SelectObject(hdc,gothic);
    std::memset(bits, 0, static_cast<std::size_t>(width) * 16U * 4U);
    SetBkMode(hdc, TRANSPARENT);
    SetTextColor(hdc, RGB(255, 255, 255));

    int pen_x=0;
    for(wchar_t ch:wtext){
        if(pen_x>=width)break;
        const bool narrow=ch<128 || (ch>=0xff61 && ch<=0xff9f);
        const int advance=narrow?fontSize/2:fontSize;
        const bool useSong=chinese && !narrow;
        SelectObject(hdc,useSong?song:gothic);
        WORD glyph;
        GetGlyphIndicesW(hdc,&ch,1,&glyph,GGI_MARK_NONEXISTING_GLYPHS);
        if(glyph==0xffff)SelectObject(hdc,useSong?gothic:song);
        RECT cell{pen_x,0,pen_x+advance,16};
        ExtTextOutW(hdc,pen_x,(16-fontSize)/2,ETO_CLIPPED,&cell,&ch,1,nullptr);
        pen_x+=advance;
    }
    GdiFlush(); // TextOut may batch writes to the DIB.

    const auto* src = static_cast<const unsigned char*>(bits);
    for (int y = 0; y < 16; ++y) {
        const int dst_y = ui ? y : 15 - y;
        for (int x = 0; x < width; ++x) {
            const std::size_t si = (static_cast<std::size_t>(y) * static_cast<std::size_t>(width) + static_cast<std::size_t>(x)) * 4U;
            const std::size_t di = (static_cast<std::size_t>(dst_y) * static_cast<std::size_t>(width) + static_cast<std::size_t>(x)) * 4U;
            const unsigned char v = src[si + 1];
            // Stroke expansion in portable/Text.cpp changes only alpha.
            out_rgba[di]=out_rgba[di+1]=out_rgba[di+2]=255;
            out_rgba[di+3]=v>=96?255:0;
        }
    }

    SelectObject(hdc, old_font);
    SelectObject(hdc, old_bmp);
    DeleteObject(gothic);
    DeleteObject(song);
    DeleteObject(bmp);
    DeleteDC(hdc);
}

namespace {
int keyCode(SDL_Scancode sc){
    if(sc>=SDL_SCANCODE_A && sc<=SDL_SCANCODE_Z)return 'A'+sc-SDL_SCANCODE_A;
    if(sc>=SDL_SCANCODE_F1 && sc<=SDL_SCANCODE_F12)return VK_F1+sc-SDL_SCANCODE_F1;
    if(sc>=SDL_SCANCODE_1 && sc<=SDL_SCANCODE_9)return '1'+sc-SDL_SCANCODE_1;
    switch(sc){
    case SDL_SCANCODE_0:return '0';
    case SDL_SCANCODE_LEFT:return VK_LEFT;
    case SDL_SCANCODE_RIGHT:return VK_RIGHT;
    case SDL_SCANCODE_UP:return VK_UP;
    case SDL_SCANCODE_DOWN:return VK_DOWN;
    case SDL_SCANCODE_LSHIFT:return VK_LSHIFT;
    case SDL_SCANCODE_RSHIFT:return VK_RSHIFT;
    case SDL_SCANCODE_LCTRL:return VK_LCONTROL;
    case SDL_SCANCODE_RCTRL:return VK_RCONTROL;
    case SDL_SCANCODE_ESCAPE:return VK_ESCAPE;
    case SDL_SCANCODE_BACKSPACE:return VK_BACK;
    case SDL_SCANCODE_TAB:return VK_TAB;
    case SDL_SCANCODE_SPACE:return VK_SPACE;
    case SDL_SCANCODE_DELETE:return VK_DELETE;
    case SDL_SCANCODE_RETURN:case SDL_SCANCODE_KP_ENTER:return VK_RETURN;
    default:return 0;
    }
}
void pointer(int type,float px,float py){
    int x,y,w,h,ww,wh,pw,ph;
    desktop::Viewport(x,y,w,h);
    SDL_GetWindowSize(window,&ww,&wh);
    SDL_GetWindowSizeInPixels(window,&pw,&ph);
    if(w && h)th05_pointer(type,0,(px*pw/ww-x)*640/w,(py*ph/wh-(ph-h-y))*480/h,1);
}

void play(){
    double last=desktop::NowMs(),elapsed=th05_frame_seconds();
    bool focused=true;
    while(th05_alive()){
        SDL_Event e;
        while(SDL_PollEvent(&e)){
            switch(e.type){
            case SDL_EVENT_QUIT:case SDL_EVENT_WINDOW_CLOSE_REQUESTED:return;
            case SDL_EVENT_WINDOW_FOCUS_LOST:
            case SDL_EVENT_WINDOW_FOCUS_GAINED:
                focused=e.type==SDL_EVENT_WINDOW_FOCUS_GAINED;
                th05_pointer_cancel();
                th05_focus(focused);
                last=desktop::NowMs();
                break;
            case SDL_EVENT_KEY_DOWN:case SDL_EVENT_KEY_UP:
                if(e.key.repeat)break;
                if(e.key.scancode==SDL_SCANCODE_RETURN && (e.key.mod&SDL_KMOD_ALT)){
                    if(e.key.down)desktop::ToggleFullscreen();
                }else if(int vk=keyCode(e.key.scancode))th05_key(vk,e.key.down);
                break;
            case SDL_EVENT_MOUSE_MOTION:pointer(1,e.motion.x,e.motion.y);break;
            case SDL_EVENT_MOUSE_BUTTON_DOWN:case SDL_EVENT_MOUSE_BUTTON_UP:
                if(e.button.button==SDL_BUTTON_LEFT)pointer(e.button.down?0:2,e.button.x,e.button.y);
                break;
            case SDL_EVENT_MOUSE_WHEEL:th05_wheel(int(e.wheel.y));break;
            }
        }
        if(!focused){SDL_Delay(16);continue;}
        double now=desktop::NowMs();
        elapsed+=std::min(.1,(now-last)/1000.);
        last=now;
        double step=th05_frame_seconds();
        bool drawn=false;
        while(elapsed>=step){
            elapsed-=step;
            drawn=elapsed<step;
            th05_motion(elapsed/step,0);
            if(!th05_tick(drawn))return;
            step=th05_frame_seconds();
        }
        if(drawn || th05_motion(elapsed/step,1)){
            th05_present();
            SDL_GL_SwapWindow(window);
        }else SDL_Delay(1);
    }
}
}

int main(){
    std::filesystem::current_path(std::filesystem::u8path(SDL_GetBasePath()));
    std::filesystem::create_directory("save");
    if(!SDL_Init(SDL_INIT_VIDEO))return 1;
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION,2);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION,1);
    SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER,1);
    window=SDL_CreateWindow("Touhou 05 - Mystic Square",960,600,SDL_WINDOW_OPENGL|SDL_WINDOW_RESIZABLE|SDL_WINDOW_HIGH_PIXEL_DENSITY);
    if(!window)return 1;
    SDL_GLContext gl=SDL_GL_CreateContext(window);
    if(!gl)return 1;
    SDL_GL_SetSwapInterval(1);
    const auto fontPath=std::filesystem::absolute("ume-tgo4.ttf");
    if(!AddFontResourceExW(fontPath.c_str(),FR_PRIVATE,nullptr)){
        desktop::ReportError("ume-tgo4.ttf");
        return 1;
    }
    initAudio();
    th05_language_configure("zh-CN","zh-CN",0);
    th05_practice_configure(1);
    if(!th05_initialize())return 1;
    play();
    th05_shutdown();
    RemoveFontResourceExW(fontPath.c_str(),FR_PRIVATE,nullptr);
    audio.shutdown();
    SDL_GL_DestroyContext(gl);
    SDL_DestroyWindow(window);
    SDL_Quit();
    return 0;
}
