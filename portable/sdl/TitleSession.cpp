#include "TitleSession.hpp"
#include "MainSettings.hpp"
#include "TitleRenderer.hpp"
#include "StageSession.hpp"

#include <eagler/io/Tha1Archive.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/SdlJoystick.hpp>
#include <eagler/input/LauncherTouch.hpp>
#include <eagler/presentation/SdlSwapInterval.hpp>
#include <eagler/presentation/SdlGameViewport.hpp>
#include <eagler/presentation/SdlLinkedGles.hpp>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <filesystem>
#include <stdexcept>
#include <vector>

extern "C" {
void th128_reset();
const char *th128_error();
int th128_load_anm(int, const std::uint8_t *, unsigned);
int th128_boot_title(unsigned);
int th128_bind(int, int, unsigned);
int th128_tick();
const char *th128_title_menu_state();
int th128_title_main_input(unsigned, unsigned, unsigned);
int th128_title_main_action_ack(unsigned, int);
int th128_title_help_load(const void *, unsigned);
int th128_title_settings_restore(int, int, int, const int *, unsigned);
int th128_title_music_catalog(const std::uint8_t *, unsigned, unsigned);
int th128_title_music_prepare(unsigned);
int th128_title_sound_begin_window();
const char *th128_title_sound_window_state();
int th128_title_sound_ack_window(unsigned, unsigned, unsigned, unsigned, unsigned);
}

namespace th128::sdl {
namespace {
using Json = nlohmann::json;
using Bytes = std::vector<std::uint8_t>;
std::FILE *openArchive(const std::string &path, const char *) {
#ifdef _WIN32
    return _wfopen(std::filesystem::path(std::u8string(path.begin(), path.end())).c_str(), L"rb");
#else
    return std::fopen(path.c_str(), "rb");
#endif
}
void require(bool ok, const char *operation) {
    if (!ok)
        throw std::runtime_error(std::string(operation) + ": " + th128_error());
}
struct Display {
    SDL_Window *window = nullptr;
    SDL_GLContext context = nullptr;
    void open(bool noVsync) {
#ifdef _WIN32
        if (!eagler::presentation::SelectLinkedGlesDriver())
            throw std::runtime_error(SDL_GetError());
#endif
        if (!SDL_Init(SDL_INIT_VIDEO | SDL_INIT_EVENTS))
            throw std::runtime_error(SDL_GetError());
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_ES);
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3);
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 0);
        SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER, 1);
        window = SDL_CreateWindow("Touhou 12.8", 640, 480,
                                  eagler::presentation::SdlGameWindowFlags | SDL_WINDOW_RESIZABLE);
        if (!window || !(context = SDL_GL_CreateContext(window)))
            throw std::runtime_error(SDL_GetError());
        eagler::presentation::ConfigureSwapSynchronization(noVsync);
        SDL_InitSubSystem(SDL_INIT_GAMEPAD);
    }
    ~Display() {
        eagler::touch::Shutdown();
        eagler::input::CloseGamepads();
        if (context)
            SDL_GL_DestroyContext(context);
        if (window)
            SDL_DestroyWindow(window);
        SDL_Quit();
    }
};
} // namespace

struct TitleSession::Impl {
    Display display;
    TitleRenderer renderer;
    StageSession stage;
    MainSettings settings;
    std::string content, save;
    int difficulty = 0;
    eagler::io::tha1::Archive archive{{openArchive}};
    int loading = 24, drawCount = 0, page = 0, selection = 0;
    bool ready = false, prepared = false;
    Bytes musicCatalog;
    Bytes read(const std::string &name) {
        Bytes data;
        if (!archive.read(name, data))
            throw std::runtime_error(archive.error);
        return data;
    }
    void load(int bank, const char *name) {
        const auto bytes = read(name);
        require(th128_load_anm(bank, bytes.data(), unsigned(bytes.size())), name);
        renderer.upload(bank, bytes);
    }
    void prepare() {
        const auto seen = settings.load(save);
        require(th128_title_settings_restore(settings.bgm, settings.se, settings.rapid,
                                             settings.mapping.data(), settings.mapping.size()), "title settings");
        require(th128_title_music_catalog(musicCatalog.data(), unsigned(musicCatalog.size()), 1),
                "musiccmt.txt");
        require(th128_title_music_prepare(seen), "music catalog");
        prepared = true;
    }
    void draw(bool startup) {
        drawCount = th128_draw_count();
        require(!*th128_error() && drawCount >= 0, "draw records");
        std::span<const runtime::DrawRecord> records(th128_draw_ptr(), std::size_t(drawCount));
        if (startup) {
            std::vector<runtime::DrawRecord> loadingRows(records.begin(), records.end());
            for (auto &record : loadingRows)
                if (record.bank == 11) {
                    record.x += 480;
                    record.y += 392;
                }
            renderer.present(display.window, loadingRows);
        } else
            renderer.present(display.window, records);
    }
};

TitleSession::TitleSession(const Options &options) : impl(std::make_unique<Impl>()) {
    auto &host = *impl;
    host.content = options.content;
    host.save = options.save;
    if (!host.archive.open(options.archive))
        throw std::runtime_error(host.archive.error);
    host.display.open(options.noVsync);
    host.renderer.initialize();
    if (!eagler::touch::Configure(options.touch.c_str()))
        throw std::runtime_error("Cannot configure touch");
    require(th128_draw_stride() == sizeof(runtime::DrawRecord), "draw ABI");
    host.load(11, "ascii.anm");
    host.load(26, "sig.anm");
    host.load(24, "title.anm");
    host.load(25, "title_v.anm");
    host.load(6, "text.anm");
    host.load(46, "help.anm");
    host.musicCatalog = host.read("musiccmt.txt");
    th128_reset();
    require(th128_bind(26, 0, 0x683) && th128_bind(11, 22, 0x684), "startup animation");
}
TitleSession::~TitleSession() = default;
int TitleSession::page() const { return impl->page; }
int TitleSession::selection() const { return impl->selection; }
int TitleSession::drawCount() const { return impl->drawCount; }
bool TitleSession::ready() const { return impl->ready; }

unsigned TitleSession::samplePad(SDL_Joystick *joystick, int configured, unsigned &buttons) const {
    const bool stage = impl->stage.active(), keyConfig = !stage && page() == 4;
    buttons = 0;
    if (!keyConfig && configured >= 0) {
        // Keep the launcher's semantic buttons separate from the raw KeyConfig page.
        constexpr unsigned menu[] = {1, 2, 0, 256, 16, 32, 64, 128, 0, 1, 0, 0};
        constexpr unsigned game[] = {1, 2, 8, 256, 16, 32, 64, 128, 0, 1, 512, 0};
        unsigned held = 0;
        for (int i = 0; i < 12; ++i)
            if (configured & (1 << i))
                held |= stage ? game[i] : menu[i];
        return held;
    }
    std::array<std::int16_t, 5> mapping{0, 1, 2, 4, 9};
    if (!stage)
        std::copy(impl->settings.mapping.begin(), impl->settings.mapping.end(), mapping.begin());
    constexpr eagler::input::JoystickLayout<5> menu{{1, 2, 0x80000, 0, 256}, 64, 128, 16, 32};
    constexpr eagler::input::JoystickLayout<5> game{{1, 2, 512, 8, 256}, 64, 128, 16, 32};
    const auto held = eagler::input::SampleJoystick(joystick, mapping, stage ? game : menu, buttons);
    buttons &= 0x7fffffffu;
    return keyConfig ? held & 0xf0 : held;
}

void TitleSession::startStage() {
    auto &host = *impl;
    host.stage.start(host.archive, host.renderer, host.content, host.selection, host.difficulty);
}

TitleSession::Action TitleSession::tick(unsigned held, unsigned pressed, unsigned buttons) {
    auto &host = *impl;
    if (host.stage.active()) {
        if (!(pressed & 256)) {
            try {
                host.drawCount = host.stage.tick(host.renderer, held);
                return Action::Continue;
            } catch (...) {
                host.stage.close();
                throw;
            }
        }
        host.stage.close();
        held = pressed = buttons = 0;
    }
    if (host.loading) {
        require(th128_tick(), "startup tick");
        host.draw(true);
        if (!--host.loading) {
            require(th128_boot_title(0x1234), "title boot");
            const auto help = host.read("help.anm");
            require(th128_title_help_load(help.data(), unsigned(help.size())), "title help");
        }
        return Action::Continue;
    }
    if (host.ready)
        require(th128_title_main_input(held, pressed, buttons), "title input");
    require(th128_tick(), "title tick");
    const auto state = Json::parse(th128_title_menu_state());
    host.page = state.at("page");
    host.selection = state.at("selection");
    if (host.page == 1)
        host.difficulty = host.selection;
    host.ready = state.at("ready") == 1 && state.at("transitioning") == 0;
    if (host.ready && !host.prepared)
        host.prepare();
    else if (host.prepared)
        host.settings.sync(state);
    if (const auto serial = th128_title_sound_begin_window()) {
        const auto sound = Json::parse(th128_title_sound_window_state());
        require(th128_title_sound_ack_window(serial, sound.at("count"), sound.at("baseLow"),
                                             sound.at("baseHigh"), sound.at("epoch")) >= 0,
                "title sound receipt");
    }
    host.draw(false);
    const int action = state.at("mainAction");
    if (!action)
        return Action::Continue;
    require(th128_title_main_action_ack(state.at("mainActionSerial"), action), "title action");
    return action == 2 ? Action::Quit : Action::Play;
}
} // namespace th128::sdl
