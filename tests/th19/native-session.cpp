#include "NativeHost.hpp"
#include "Renderer.hpp"

#include <cstdio>
#include <cstring>
#include <stdexcept>

using u32 = std::uint32_t;
using i32 = std::int32_t;
extern "C" {
void th19_record_begin();
std::uintptr_t th19_record_data();
u32 th19_record_size();
std::uintptr_t th19_replay_buffer(u32);
u32 th19_replay_load(u32);
u32 th19_replay_step(u32);
u32 th19_network_begin(u32, i32, i32, i32);
u32 th19_network_set_rules(i32, i32, i32, i32, i32, i32, i32, i32, i32);
u32 th19_network_step(u32, u32, u32, float, float, float, float, u32, u32, u32);
std::uintptr_t th19_network_info();
u32 th19_network_hash();
u32 th19_checkpoint_save();
u32 th19_checkpoint_load(u32);
void th19_checkpoint_release(u32);
u32 th19_room_title();
}

static void require(bool ok, const char *message) {
    if (!ok)
        throw std::runtime_error(message);
}

int main(int argc, char **argv) try {
    th19::native::Session session;
    require(session.open(argc, argv, 123456), "cannot open supplied DATA");
    require(th19::native::host_path("/save/../th19.dat").empty(), "save escaped its root");
    require(th19::native::host_path("/music/th19_01.ogg").empty(), "disabled music retained its source");
    require(th19::native::host_path("/title.anm").empty(), "loose asset shadowed DATA");
    th19_record_begin();
    for (unsigned i = 0; i < 6; ++i)
        th19::native::step();
    require(sdl_stats()->presentations == 6 && sdl_stats()->calls > 0, "no ordinary presentation");
    require(glGetError() == GL_NO_ERROR, "GLES error presenting ordinary scene");
    const auto bytes = th19_record_size();
    require(bytes == 80, "neutral input was not run-length encoded");
    auto *const dst = reinterpret_cast<void *>(th19_replay_buffer(bytes));
    require(dst != nullptr, "native replay buffer missing");
    std::memcpy(dst, reinterpret_cast<const void *>(th19_record_data()), bytes);
    require(!th19_replay_load(bytes - 1) && th19_replay_load(bytes), "invalid input frame handling");
    for (unsigned i = 0; i < 6; ++i)
        require(th19_replay_step(i == 5), "replay stopped early");
    require(!th19_replay_step(1) && sdl_stats()->presentations == 7, "replayed a hidden or extra frame");

    require(!th19_network_set_rules(0, 1, 1, 4, 3, 1, 1, 0, 0), "mismatched seat stock accepted");
    require(th19_network_set_rules(0, 1, 1, 4, 4, 1, 1, 0, 0), "rules rejected");
    require(th19_network_begin(123456, 1, 0, 1), "cannot start match");
    require(!th19_network_begin(987654, 1, 1, 0), "overwrote active match");
    const auto tick = [](unsigned frame, bool draw = false) {
        return th19_network_step(frame, 1 | 64, 1 | 128, 0, 0, 0, 0, 0, 0, draw);
    };
    require(!tick(1), "skipped frame accepted");
    for (unsigned frame = 0; frame < 120; ++frame)
        require(tick(frame, frame == 119) == 1, "versus frame rejected");
    const auto *state = reinterpret_cast<const i32 *>(th19_network_info());
    require(state && state[0] == 1 && state[1] == 120 && state[6] == 0 && state[7] == 1,
            "versus cursor or seats differ");
    require(!tick(119) && sdl_stats()->presentations == 8, "late or hidden presentation");
    require(glGetError() == GL_NO_ERROR, "GLES error presenting match");
    const auto checkpoint = th19_checkpoint_save();
    require(checkpoint != 0, "checkpoint unavailable");
    for (unsigned frame = 120; frame < 125; ++frame)
        require(tick(frame) == 1, "prediction rejected");
    const auto after = th19_network_hash();
    require(th19_checkpoint_load(checkpoint), "restore rejected");
    th19_checkpoint_release(checkpoint);
    require(!th19_checkpoint_load(checkpoint), "stale checkpoint accepted");
    for (unsigned frame = 120; frame < 125; ++frame)
        require(tick(frame) == 1, "resimulation rejected");
    require(th19_network_hash() == after, "resimulation diverged");
    require(th19_room_title() && th19_network_begin(456, 1, 1, 0) && tick(0, true) == 1,
            "new match failed");
    std::printf("TH19: %u presents, %u draws, %u input bytes, restored frame 125\n",
                sdl_stats()->presentations, sdl_stats()->calls, bytes);
    return 0;
} catch (const std::exception &e) {
    std::fprintf(stderr, "%s\n", e.what());
    return 1;
}
