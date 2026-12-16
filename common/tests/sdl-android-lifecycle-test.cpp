#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#include <SDL3/SDL.h>
#include <cassert>
#include <vector>

static void send(SDL_EventType type) {
    SDL_Event event{};
    event.type = type;
    assert(SDL_PushEvent(&event));
}

int main() {
    assert(SDL_Init(SDL_INIT_EVENTS));
    eagler::presentation::SdlAndroidLifecycle lifecycle;
    std::vector<bool> changes;
    const auto apply = [&](bool paused) { changes.push_back(paused); };
    for (int round = 0; round < 2; ++round) {
        changes.clear();
        assert(lifecycle.Start());
        assert(lifecycle.Start());
        assert(lifecycle.Pump(apply) && !lifecycle.IsPaused() && changes.empty());
        send(SDL_EVENT_WILL_ENTER_BACKGROUND);
        assert(changes.empty());
        assert(lifecycle.Pump(apply) && lifecycle.IsPaused());
        assert(lifecycle.Pump(apply) && changes.size() == 1 && changes.front());
        send(SDL_EVENT_DID_ENTER_FOREGROUND);
        assert(lifecycle.Pump(apply) && !lifecycle.IsPaused());
        assert(changes.size() == 2 && !changes.back());
        lifecycle.Stop();
        send(SDL_EVENT_WILL_ENTER_BACKGROUND);
        assert(lifecycle.Pump(apply) && changes.size() == 2);
    }
    assert(lifecycle.Start());
    send(SDL_EVENT_WILL_ENTER_BACKGROUND);
    assert(lifecycle.Pump(apply) && lifecycle.IsPaused());
    lifecycle.Stop();
    assert(lifecycle.Start());
    assert(lifecycle.Pump(apply) && !lifecycle.IsPaused());
    send(SDL_EVENT_RENDER_DEVICE_RESET);
    assert(!lifecycle.Pump(apply));
    lifecycle.Stop();
    assert(lifecycle.Start());
    assert(lifecycle.Pump(apply));
    lifecycle.Stop();
    SDL_Quit();
}
