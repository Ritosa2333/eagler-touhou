#include "ports/th15-mp/web/cpp/sdl/RuntimePaths.hpp"
#include "ports/th17-mp/web/cpp/sdl/RuntimePaths.hpp"
#include <SDL3_ttf/SDL_ttf.h>
#include <cassert>

static void check(std::string& assets, std::string& unifont, std::string (*asset)(std::string_view)) {
    assets = "content";
    assert(asset("unifont.otf") == "content/unifont.otf");

    // A direct room has no chat attachment to supply the launcher's font.
    unifont = ROOM_FONTS "/unifont.otf";
    assert(asset("unifont.otf") == "content/unifont.otf");
    assert(TTF_Init());
    assert(asset("unifont.otf") == unifont);
    assert(asset("fonts/unifont.otf") == "content/fonts/unifont.otf");

    // Reopening with an unusable override must leave the bundled HUD usable.
    assets = ROOM_FONTS;
    for (const auto* bad : {"missing.otf", ".", "empty-font.otf", __FILE__}) {
        unifont = bad;
        assert(asset("unifont.otf") == ROOM_FONTS "/unifont.otf");
    }
    assets = "other-content";
    unifont = ROOM_FONTS "/unifont.otf";
    assert(asset("unifont.otf") == unifont);
    TTF_Quit();
}

int main() {
    namespace p15 = th15::sdl::paths;
    check(p15::assets, p15::unifont, p15::asset);
    namespace p17 = th17::sdl::paths;
    check(p17::assets, p17::unifont, p17::asset);
}
