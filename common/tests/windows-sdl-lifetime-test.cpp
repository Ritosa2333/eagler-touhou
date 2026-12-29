// Exercise the Windows device notification owner without opening a game window.
#include <SDL3/SDL.h>
#include <windows.h>
#include <processsnapshot.h>

#include <cstdio>
#include <cstdlib>

namespace {
void check(DWORD error) {
    if (error == ERROR_SUCCESS) return;
    std::fprintf(stderr, "Windows handle snapshot failed (%lu)\n", error);
    std::exit(2);
}

int eventCount() {
    const auto process = GetCurrentProcess();
    HPSS snapshot{};
    HPSSWALK marker{};
    check(PssCaptureSnapshot(process, PSS_CAPTURE_HANDLES | PSS_CAPTURE_HANDLE_TYPE_SPECIFIC_INFORMATION,
                             0, &snapshot));
    check(PssWalkMarkerCreate(nullptr, &marker));
    int events = 0;
    PSS_HANDLE_ENTRY entry{};
    for (;;) {
        const auto result = PssWalkSnapshot(snapshot, PSS_WALK_HANDLES, marker, &entry, sizeof(entry));
        if (result == ERROR_NO_MORE_ITEMS) break;
        check(result);
        if ((entry.Flags & PSS_HANDLE_HAVE_TYPE) && entry.ObjectType == PSS_OBJECT_TYPE_EVENT) ++events;
    }
    check(PssWalkMarkerFree(marker));
    check(PssFreeSnapshot(process, snapshot));
    return events;
}
}

int main() {
    constexpr int warmup = 4, cycles = 12;
    int first = 0, previous = 0, increases = 0;
    for (int cycle = 1; cycle <= warmup + cycles; ++cycle) {
        if (!SDL_InitSubSystem(SDL_INIT_GAMEPAD)) {
            std::fprintf(stderr, "SDL gamepad initialization failed: %s\n", SDL_GetError());
            return 2;
        }
        SDL_Quit();
        if (SDL_WasInit(0)) return 2;
        if (cycle < warmup) continue;
        const int events = eventCount();
        std::printf("cycle %d | %d events\n", cycle, events);
        if (cycle == warmup) first = events;
        else if (events > previous) ++increases;
        previous = events;
    }
    // Allow occasional background activity. An unreleased hotplug event adds
    // one handle on each init/quit pair, even when worker threads have exited.
    if (first == 0) return 2;
    if (increases >= cycles - 1 && previous - first >= cycles - 2) {
        std::fputs("SDL device notification events accumulate after shutdown\n", stderr);
        return 1;
    }
    return 0;
}
