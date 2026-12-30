#pragma once

#include <SDL3/SDL_filesystem.h>
#include <SDL3/SDL_iostream.h>
#include <eagler/netplay/InputReplay.hpp>
#include <algorithm>
#include <array>
#include <cstdio>
#include <string>
#include <string_view>
#include <utility>

namespace eagler::replay {

// Multiplayer recordings have a separate namespace from the original game's
// files. Opening the save menu must not run a solo decoder on these files.
struct SdlRecording {
    std::string directory, prefix;
    std::array<std::string,99> slots{};
    enum class Result { Saved, Full, Failed, Changed, Busy };
    enum class Choice { Empty, Occupied, Changed, Failed };

    // One local name editor, one observed file. An empty selection also
    // needs a snapshot: another instance may fill the slot while we type.
    class Selection {
        friend struct SdlRecording;
        int slot = -1;
        bool approved = false;
        std::string key, file, contents;
    };

    class Target {
        friend struct SdlRecording;
        Selection last;
    public:
        void clear() { last = {}; }
    };

    bool Scan() {
        slots = {};
        return SDL_EnumerateDirectory(directory.c_str(), [](void* data, const char*, const char* name) {
            auto& self = *static_cast<SdlRecording*>(data);
            const auto n = self.prefix.size();
            const std::string_view file(name);
            if (file.size() >= n + 6 && !SDL_strncasecmp(name,self.prefix.c_str(),n) &&
                name[n] >= '0' && name[n] <= '9' && name[n+1] >= '0' && name[n+1] <= '9') {
                const unsigned number = (name[n] - '0') * 10 + (name[n+1] - '0');
                if (number && (!SDL_strcasecmp(name+n+2,".rpy") || !SDL_strcasecmp(name+n+2,".rpyx"))) {
                    // Prefer .rpy, then lowercase, irrespective of directory
                    // iteration order. Keep the exact spelling for replacement.
                    auto& chosen = self.slots[number-1];
                    if (chosen.empty() || file.size() < chosen.size() ||
                        (file.size() == chosen.size() && file > std::string_view(chosen)))
                        chosen = name;
                }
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

    Choice Begin(int slot, Selection& selection) {
        selection = {};
        if (slot < 0 || slot >= 25 || !Scan()) return Choice::Failed;
        const auto& file = slots[slot];
        if (!file.empty() && !Read(file,selection.contents)) return Choice::Failed;
        selection.slot = slot;
        selection.key = directory + "/" + Name(slot);
        selection.file = file;
        selection.approved = file.empty();
        return file.empty() ? Choice::Empty : Choice::Occupied;
    }

    Choice Confirm(Selection& selection) {
        const auto status = selection.file.empty() ? Choice::Failed : Check(selection);
        if (status == Choice::Occupied) selection.approved = true;
        else selection = {};
        return status;
    }

    Result Save(Target& selected, int slot, const void* bytes, std::size_t length, Selection& selection) {
        const auto approved = std::exchange(selection, Selection{});
        if (!approved.approved || approved.slot != slot || !bytes || !length ||
            approved.key != directory + "/" + Name(slot)) return Result::Failed;
        return Write(selected,approved,bytes,length);
    }

    // A later automatic flush may only replace our own last snapshot.
    // If another program reused that slot, look for a new empty slot.
    Result Save(Target& selected, int slot, const void* bytes, std::size_t length) {
        if (slot != -1 || !bytes || !length) return Result::Failed;
        if (selected.last.slot >= 0) {
            const auto result = Write(selected,selected.last,bytes,length);
            if (result != Result::Changed) return result;
            selected.clear();
        }
        if (!Scan()) return Result::Failed;
        auto unavailable = Result::Full;
        for (int index = 0; index < int(slots.size()); ++index) {
            if (!slots[index].empty()) continue;
            Selection empty;
            empty.slot = index;
            empty.key = directory + "/" + Name(index);
            const auto result = Write(selected,empty,bytes,length);
            // A reservation is not a published replay. Try the rest of the
            // catalog before asking the player to retry, and never clear it.
            if (result == Result::Busy) unavailable = Result::Busy;
            else if (result != Result::Changed) return result;
        }
        return unavailable;
    }

private:
    bool Read(const std::string& file, std::string& contents) const {
        const auto path = directory + "/" + file;
        SDL_PathInfo info{};
        if (!SDL_GetPathInfo(path.c_str(),&info) || info.type != SDL_PATHTYPE_FILE ||
            info.size > Netplay::InputReplay::MaxBytes) return false;
        auto* stream = SDL_IOFromFile(path.c_str(),"rb");
        if (!stream) return false;
        contents.resize(static_cast<std::size_t>(info.size));
        const bool read = (contents.empty() || SDL_ReadIO(stream,contents.data(),contents.size()) == contents.size())
            && SDL_GetIOSize(stream) == static_cast<Sint64>(info.size);
        return SDL_CloseIO(stream) && read;
    }

    Choice Check(const Selection& expected) {
        if (expected.slot < 0 || expected.key != directory + "/" + Name(expected.slot) || !Scan())
            return Choice::Failed;
        if (slots[expected.slot] != expected.file) return Choice::Changed;
        if (expected.file.empty()) return Choice::Empty;
        std::string contents;
        if (!Read(expected.file,contents)) return Choice::Failed;
        return contents == expected.contents ? Choice::Occupied : Choice::Changed;
    }

    Result Write(Target& selected, const Selection& expected, const void* bytes, std::size_t length) {
        if (length > Netplay::InputReplay::MaxBytes ||
            expected.key != directory + "/" + Name(expected.slot)) return Result::Failed;
        const auto name = expected.file.empty() ? Name(expected.slot) : expected.file;
        const auto path = directory + "/" + name;
        // Reserve this slot while writing. Another instance may have started
        // or finished its own recording since the directory was enumerated.
        const auto temp = path + ".tmp";
        auto* file = SDL_IOFromFile(temp.c_str(),"wbx");
        if (!file) {
            if (SDL_GetPathInfo(temp.c_str(),nullptr)) return Result::Busy;
            if (expected.file.empty() && SDL_GetPathInfo(path.c_str(),nullptr)) return Result::Changed;
            return Result::Failed;
        }
        // A short write can also surface at close. Publish only after both
        // have succeeded, leaving the last complete snapshot intact.
        const bool written = SDL_WriteIO(file,bytes,length) == length;
        const bool closed = SDL_CloseIO(file);
        // Keep the reservation during this last comparison and the rename.
        const auto status = written && closed ? Check(expected) : Choice::Failed;
        if (status == Choice::Changed || status == Choice::Failed ||
            !SDL_RenamePath(temp.c_str(),path.c_str())) {
            if (!SDL_RemovePath(temp.c_str())) return Result::Failed;
            return status == Choice::Changed ? Result::Changed : Result::Failed;
        }
        selected.last.slot = expected.slot;
        selected.last.key = expected.key;
        selected.last.file = name;
        selected.last.contents.assign(static_cast<const char*>(bytes),length);
        return Result::Saved;
    }
};

} // namespace eagler::replay
