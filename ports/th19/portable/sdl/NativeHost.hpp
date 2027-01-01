#pragma once

#include <cstdint>
#include <string>

union SDL_Event;

namespace th19::native {
struct FrameSource {
    virtual ~FrameSource() = default;
    virtual bool handleEvent(const SDL_Event &) = 0;
    virtual bool advance(bool focused) = 0;
    virtual void close() = 0;
};
int run(int argc, char **argv, FrameSource *source = nullptr);
// A game process owns its SDL device, loaded archive and audio output.
struct Session {
    Session() = default;
    Session(const Session &) = delete;
    Session &operator=(const Session &) = delete;
    ~Session();
    bool open(int argc, char **argv, std::uint32_t seed);
};
// Virtual names are the same as those mounted by the browser shell. Only
// save files, the selected archive, music and fonts can reach the host FS.
std::string host_path(const char *name);
const bool *physical_keys();
void step();
void suspend(bool paused);
void volumes(int music, int effects, bool fire);
void load_volumes();
} // namespace th19::native

extern "C" {
std::uint32_t th19_game_open(std::uint32_t seed);
std::uint32_t th19_exit_requested();
void th19_game_close();
void th19_core_shutdown();
const char *th19_error();
void th19_keys_clear();
void th19_music_enabled(std::uint32_t enabled);
void th19_touch(std::uint32_t type, std::uint32_t id, float x, float y);
void th19_touch_cancel();
void th19_touch_options(std::uint32_t enabled, std::uint32_t mode, float sensitivity,
                        std::uint32_t two_finger, std::uint32_t double_tap);
void th19_touch_controls(std::uint32_t fire, std::uint32_t focus, std::uint32_t bomb, std::uint32_t escape,
                         float x, float y);
}
