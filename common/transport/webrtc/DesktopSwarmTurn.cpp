#include "DesktopSwarmTurn.hpp"

#include <nlohmann/json.hpp>
#include <SDL3/SDL_filesystem.h>
#include <SDL3/SDL_iostream.h>
#include <SDL3/SDL_process.h>

#include <algorithm>
#include <charconv>
#include <chrono>
#include <string_view>
#include <thread>

namespace Netplay
{
struct DesktopSwarmTurn::Process
{
    SDL_Process *value = nullptr;
    // Closing stdin releases the helper's allocation. SDL owns both streams.
    ~Process() { SDL_DestroyProcess(value); }
};

DesktopSwarmTurn::DesktopSwarmTurn() = default;
DesktopSwarmTurn::~DesktopSwarmTurn() = default;

std::string DesktopSwarmTurn::Start(const nlohmann::json &grant, const std::atomic_bool* cancelled)
{
    if (cancelled && cancelled->load(std::memory_order_relaxed)) return {};
    const auto message = grant.dump() + '\n';
    if (message.size() > 2048) return {};
    const auto base = SDL_GetBasePath();
    if (!base) return {};
    std::string helper = std::string(base) + "eagler-swarm-turn";
#ifdef SDL_PLATFORM_WINDOWS
    helper += ".exe";
#endif

    auto process = std::make_unique<Process>();
    const char *args[] = {helper.c_str(), "--desktop", nullptr};
    const auto props = SDL_CreateProperties();
    if (!props) return {};
    const bool configured = SDL_SetPointerProperty(props, SDL_PROP_PROCESS_CREATE_ARGS_POINTER, args)
        && SDL_SetNumberProperty(props, SDL_PROP_PROCESS_CREATE_STDIN_NUMBER, SDL_PROCESS_STDIO_APP)
        && SDL_SetNumberProperty(props, SDL_PROP_PROCESS_CREATE_STDOUT_NUMBER, SDL_PROCESS_STDIO_APP)
        && SDL_SetBooleanProperty(props, SDL_PROP_PROCESS_CREATE_STDERR_TO_STDOUT_BOOLEAN, true)
        // The helper exits on stdin EOF. Detached POSIX children are reaped by
        // the OS after the room releases its pipes, without blocking shutdown.
        && SDL_SetBooleanProperty(props, SDL_PROP_PROCESS_CREATE_BACKGROUND_BOOLEAN, true);
    if (configured) process->value = SDL_CreateProcessWithProperties(props);
    SDL_DestroyProperties(props);
    if (!process->value) return {};
    const auto input = SDL_GetProcessInput(process->value);
    const auto output = SDL_GetProcessOutput(process->value);
    if (!input || !output || SDL_WriteIO(input, message.data(), message.size()) != message.size()) return {};

    using Clock = std::chrono::steady_clock;
    const auto deadline = Clock::now() + std::chrono::seconds(2);
    std::string ready;
    constexpr std::string_view prefix = "Swarm TURN listening on 127.0.0.1:";
    while (Clock::now() < deadline && ready.size() < 256) {
        if (cancelled && cancelled->load(std::memory_order_relaxed)) return {};
        char buffer[128];
        const auto size = SDL_ReadIO(output, buffer, (std::min)(sizeof(buffer), 256 - ready.size()));
        if (!size) {
            if (SDL_GetIOStatus(output) != SDL_IO_STATUS_NOT_READY) return {};
            std::this_thread::sleep_for(std::chrono::milliseconds(10));
            continue;
        }
        ready.append(buffer, size);
        const auto end = ready.find_first_of("\r\n");
        if (end == std::string::npos) continue;
        if (ready.compare(0, prefix.size(), prefix) != 0 || end <= prefix.size()) return {};
        unsigned port = 0;
        const auto parsed = std::from_chars(ready.data() + prefix.size(), ready.data() + end, port);
        if (parsed.ec != std::errc() || parsed.ptr != ready.data() + end || port < 1 || port > 65535) return {};
        process_ = std::move(process);
        return "turn:127.0.0.1:" + std::to_string(port) + "?transport=udp";
    }
    return {};
}
}
