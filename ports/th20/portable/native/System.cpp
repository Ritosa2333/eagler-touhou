#include "Host.hpp"
#include <chrono>
#include <cstdio>
#include <random>

// The runtime has no virtual filesystem or inherited descriptors. SDL owns
// game files. libc uses WASI only for its standard streams and clock.
using System = w2c_wasi__snapshot__preview1;
namespace {
constexpr u32 badDescriptor = 8, invalid = 28, ioError = 29, notSeekable = 70;
}

u32 w2c_wasi__snapshot__preview1_clock_time_get(System* sys, u32 clock, u64, u32 output) {
    u64 nanos;
    if (clock == 1) nanos = SDL_GetTicksNS();
    else if (clock == 0) {
        using namespace std::chrono;
        nanos = duration_cast<nanoseconds>(system_clock::now().time_since_epoch()).count();
    } else return invalid;
    std::memcpy(sys->host->at(output, sizeof(nanos)), &nanos, sizeof(nanos));
    return 0;
}
u32 w2c_wasi__snapshot__preview1_fd_write(System* sys, u32 fd, u32 vectors, u32 count, u32 result) {
    if (fd != 1 && fd != 2) return badDescriptor;
    auto* out = fd == 1 ? stdout : stderr;
    auto* host = sys->host;
    auto& size = *host->at<u32>(result);
    size = 0;
    if (!count) return 0;
    const auto* parts = host->at<u32>(vectors, u64(count) * 2);
    for (u32 i = 0; i < count; ++i) {
        const auto bytes = parts[2*i + 1];
        if (!bytes) continue;
        size += static_cast<u32>(std::fwrite(host->at(parts[2*i], bytes), 1, bytes, out));
        if (std::ferror(out)) return ioError;
    }
    return 0;
}
u32 w2c_wasi__snapshot__preview1_fd_read(System* sys, u32 fd, u32, u32, u32 result) {
    if (fd != 0) return badDescriptor;
    *sys->host->at<u32>(result) = 0; // No stdin in an SDL session.
    return 0;
}
u32 w2c_wasi__snapshot__preview1_fd_close(System*, u32 fd) {
    return fd <= 2 ? 0 : badDescriptor;
}
u32 w2c_wasi__snapshot__preview1_fd_seek(System*, u32 fd, u64, u32, u32) {
    return fd <= 2 ? notSeekable : badDescriptor;
}
u32 w2c_wasi__snapshot__preview1_environ_sizes_get(System* sys, u32 count, u32 size) {
    *sys->host->at<u32>(count) = 0;
    *sys->host->at<u32>(size) = 0;
    return 0;
}
u32 w2c_wasi__snapshot__preview1_environ_get(System*, u32, u32) {
    return 0; // No host environment variables are passed into game code.
}
u32 w2c_wasi__snapshot__preview1_random_get(System* sys, u32 out, u32 length) {
    std::random_device random;
    if (!length) return 0;
    auto* dst = sys->host->at(out, length);
    while (length) {
        const auto bits = random();
        const auto n = std::min<size_t>(length, sizeof(bits));
        std::memcpy(dst, &bits, n);
        dst += n;
        length -= n;
    }
    return 0;
}
void w2c_env_emscripten_notify_memory_growth(w2c_env* host, u32 index) {
    if (index || !w2c_th20_memory(&host->game)->data)
        throw std::runtime_error("Invalid TH20 memory growth");
}
