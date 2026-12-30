#pragma once

#include <SDL3/SDL_filesystem.h>
#include <SDL3_ttf/SDL_ttf.h>
#include <string>

namespace eagler::overlay {

// Direct rooms use the same --unifont as launcher rooms. The game's Gothic
// face may still work when that override is missing or cannot be loaded.
class RoomFont {
public:
    std::string Resolve(const std::string& requested, const std::string& bundled) {
        if (requested != requested_ || bundled != bundled_) {
            // The CLI also resolves the default path before the font device starts.
            if (!TTF_WasInit()) return bundled;
            requested_ = requested;
            bundled_ = bundled;
            useOverride_ = !requested.empty() && requested != bundled && Loadable(requested);
        }
        return useOverride_ ? requested_ : bundled_;
    }

private:
    static bool Loadable(const std::string& path) {
        SDL_PathInfo info;
        if (!SDL_GetPathInfo(path.c_str(), &info) || info.type != SDL_PATHTYPE_FILE || !info.size) return false;
        auto* font = TTF_OpenFont(path.c_str(), 18);
        if (!font) return false;
        TTF_CloseFont(font);
        return true;
    }

    std::string requested_, bundled_;
    bool useOverride_ = false;
};

}
