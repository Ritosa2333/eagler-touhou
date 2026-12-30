#pragma once

#include <SDL3/SDL_filesystem.h>
#include <SDL3/SDL_iostream.h>
#include <algorithm>
#include <array>
#include <cstdio>
#include <string>
#include <string_view>

namespace eagler::replay {

// Multiplayer recordings have a separate namespace from the original game's
// files. Opening the save menu must not run a solo decoder on these files.
struct SdlRecording {
    std::string directory, prefix;
    std::array<std::string,99> slots{};
    enum class Result { Saved, Full, Failed };

    bool Scan() {
        slots = {};
        return SDL_EnumerateDirectory(directory.c_str(), [](void* data, const char*, const char* name) {
            auto& self = *static_cast<SdlRecording*>(data);
            const auto n = self.prefix.size();
            const std::string_view file(name);
            if (file.size() >= n + 6 && !SDL_strncasecmp(name,self.prefix.c_str(),n) &&
                name[n] >= '0' && name[n] <= '9' && name[n+1] >= '0' && name[n+1] <= '9') {
                const unsigned number = (name[n] - '0') * 10 + (name[n+1] - '0');
                if (number && (!SDL_strcasecmp(name+n+2,".rpy") ||
                    (self.slots[number-1].empty() && !SDL_strcasecmp(name+n+2,".rpyx"))))
                    self.slots[number-1] = name;
            }
            return SDL_ENUM_CONTINUE;
        },this);
    }

    bool Full() {
        return Scan() && std::none_of(slots.begin(),slots.end(),[](const auto& file){ return file.empty(); });
    }

    std::string Name(int slot) const {
        char suffix[16];
        std::snprintf(suffix,sizeof suffix,"%02d.rpy",slot+1);
        return prefix + suffix;
    }

    // A selected path belongs to this run. Later syncs update the same file.
    // Only an explicit selection in the name editor may replace another run.
    Result Save(std::string& selected, int slot, const void* bytes, std::size_t length) {
        if (slot < -1 || slot >= 25 || !bytes || !length) return Result::Failed;
        if (slot >= 0 || !selected.empty()) {
            const auto path = slot >= 0 ? directory + "/" + Name(slot) : selected;
            return Write(selected,path,false,bytes,length);
        }
        if (!Scan()) return Result::Failed;
        for (int index = 0; index < int(slots.size()); ++index) {
            if (!slots[index].empty()) continue;
            const auto result = Write(selected,directory + "/" + Name(index),true,bytes,length);
            if (result != Result::Full) return result;
        }
        return Result::Full;
    }

private:
    static Result Write(std::string& selected, const std::string& path, bool fresh,
                        const void* bytes, std::size_t length) {
        // Reserve this slot while writing. Another instance may have started
        // or finished its own recording since the directory was enumerated.
        const auto temp = path + ".tmp";
        auto* file = SDL_IOFromFile(temp.c_str(),"wbx");
        if (!file) return fresh && (SDL_GetPathInfo(temp.c_str(),nullptr) ||
            SDL_GetPathInfo(path.c_str(),nullptr)) ? Result::Full : Result::Failed;
        if (fresh && SDL_GetPathInfo(path.c_str(),nullptr)) {
            const bool closed = SDL_CloseIO(file);
            return SDL_RemovePath(temp.c_str()) && closed ? Result::Full : Result::Failed;
        }
        // A short write can also surface at close. Publish only after both
        // have succeeded, leaving the last complete snapshot intact.
        const bool written = SDL_WriteIO(file,bytes,length) == length;
        const bool closed = SDL_CloseIO(file);
        if (!written || !closed || !SDL_RenamePath(temp.c_str(),path.c_str())) {
            SDL_RemovePath(temp.c_str());
            return Result::Failed;
        }
        selected = path;
        return Result::Saved;
    }
};

} // namespace eagler::replay
