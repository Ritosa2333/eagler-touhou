#pragma once

#include <eagler/audio/LauncherVolume.hpp>
#include <SDL3/SDL.h>

namespace eagler::audio {
// The launcher starts the process in its private save directory. Publish
// only committed changes, including a change back to the starting value.
class LauncherMusic {
    std::optional<int> initial_ = LauncherVolume::Percent("EAGLER_BGM_VOLUME");
    std::optional<int> scope_ = LauncherVolume::Percent("EAGLER_BGM_GLOBAL");
    std::optional<int> last_ = initial_;

public:
    std::optional<int> Initial() const { return initial_; }

    void Commit(int value) {
        if (!initial_ || !scope_ || *scope_ > 1 || value == last_) return;
        char data[96];
        const int length = SDL_snprintf(data,sizeof(data),
            "{\"global\":%d,\"initial\":%d,\"bgmVolume\":%d}",*scope_,*initial_,value);
        constexpr auto path = ".eagler-bgm.json";
        constexpr auto temp = ".eagler-bgm.json.tmp";
        auto* file = SDL_IOFromFile(temp,"wb");
        const bool written = file && SDL_WriteIO(file,data,length) == size_t(length);
        if (!file || !SDL_CloseIO(file) || !written || !SDL_RenamePath(temp,path)) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Saving music preference: %s",SDL_GetError());
            return;
        }
        last_ = value;
    }
};
}
