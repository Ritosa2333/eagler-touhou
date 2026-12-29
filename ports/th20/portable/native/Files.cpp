#include "Host.hpp"
#include "../../web/cpp/platform/Fonts.hpp"
#include <algorithm>

namespace {
// The core uses the same virtual roots as the browser. The native launcher
// supplies a private save directory and a separate read-only resource tree.
constexpr std::string_view jp = "/savesth20/jp/", chs = "/savesth20/chs/";
bool local(std::string_view value) {
    if (value.find_first_of("\\:") != value.npos) return false;
    while (!value.empty()) {
        const auto end = value.find('/');
        const auto part = value.substr(0, end);
        if (part.empty() || part == "." || part == "..") return false;
        if (end == value.npos) break;
        value.remove_prefix(end + 1);
    }
    return true;
}

u32 store(w2c_env* host, SDL_IOStream* file, u32 music = 0) {
    if (!file && !music) return 0;
    do { ++host->nextFile; } while (!host->nextFile || host->files.contains(host->nextFile));
    host->files.emplace(host->nextFile, w2c_env::File{file, music});
    return host->nextFile;
}
}

std::string w2c_env::path(std::string_view name, bool writing) const {
    if (!name.starts_with('/') || !local(name.substr(1))) return {};
    if (name.starts_with(jp) || name.starts_with(chs)) {
        name.remove_prefix(name.starts_with(jp) ? jp.size() : chs.size());
        return launch.save + std::string(name);
    }
    if (writing) return {};
    if (name == "/game/th20.dat") return launch.archive;
    if (name.starts_with("/game/")) return launch.content + std::string(name.substr(6));
    if (name.starts_with("/bgm-ogg/") || name == "/eagler-startup.rgba")
        return launch.Resource(name.substr(1));
    return {};
}

void w2c_env_th20_make_parents(w2c_env* h, u32 pointer) {
    const auto file = h->path(h->text(pointer), true);
    // SDL_GetPrefPath uses backslashes on Windows. Explicit --save paths and
    // the core's replay/ and snapshot/ directory requests use forward slashes.
    const auto separator = file.find_last_of("/\\");
    if (separator == file.npos) throw std::runtime_error("Invalid TH20 save directory");
    SDL_PathInfo info{};
    if (separator + 1 < file.size() && SDL_GetPathInfo(file.c_str(), &info) && info.type == SDL_PATHTYPE_DIRECTORY)
        throw std::runtime_error("TH20 save file path is a directory: " + file);
    const auto directory = file.substr(0, separator);
    if (!SDL_CreateDirectory(directory.c_str())) throw std::runtime_error(SDL_GetError());
}

u32 w2c_env_th20_directory_entry(w2c_env* h, u32 path, u32 index, u32 out, u32 capacity) {
    if (index == 0) {
        h->directory.clear();
        const auto directory = h->path(h->text(path));
        if (directory.empty()) return 0;
        SDL_EnumerateDirectory(directory.c_str(), [](void* user, const char* base, const char* leaf) {
            SDL_PathInfo info{};
            if (local(leaf) && SDL_GetPathInfo((std::string(base) + leaf).c_str(), &info) &&
                info.type == SDL_PATHTYPE_FILE)
                static_cast<w2c_env*>(user)->directory.emplace_back(leaf);
            return SDL_ENUM_CONTINUE;
        }, h);
    }
    if (index >= h->directory.size()) return 0;
    const auto& name = h->directory[index];
    if (name.size() >= capacity) throw std::runtime_error("TH20 filename too long");
    std::memcpy(h->at(out, capacity), name.c_str(), name.size() + 1);
    return 1;
}

u32 w2c_env_SDL_IOFromFile(w2c_env* h, u32 path, u32 openMode) {
    const std::string_view mode = h->text(openMode);
    if (mode != "rb" && mode != "wb") return 0;
    const auto file = h->path(h->text(path), mode == "wb");
    return file.empty() ? 0 : store(h, SDL_IOFromFile(file.c_str(), mode.data()));
}
u32 w2c_env_th20_open_music(w2c_env* h, u32 decoder) {
    return store(h, nullptr, decoder);
}
u64 w2c_env_SDL_GetIOSize(w2c_env* h, u32 handle) {
    const auto file = h->files.at(handle);
    return file.music ? w2c_th20_th20_music_size(&h->game, file.music) : SDL_GetIOSize(file.stream);
}
u64 w2c_env_SDL_SeekIO(w2c_env* h, u32 handle, u64 offset, u32 whence) {
    const auto file = h->files.at(handle);
    return file.music ? w2c_th20_th20_music_seek(&h->game, file.music, offset, whence) :
        SDL_SeekIO(file.stream, static_cast<Sint64>(offset), static_cast<SDL_IOWhence>(whence));
}
u32 w2c_env_SDL_ReadIO(w2c_env* h, u32 handle, u32 out, u32 count) {
    if (!count) return 0;
    const auto file = h->files.at(handle);
    return file.music ? w2c_th20_th20_music_read(&h->game, file.music, out, count) :
        static_cast<u32>(SDL_ReadIO(file.stream, h->at(out, count), count));
}
u32 w2c_env_SDL_WriteIO(w2c_env* h, u32 handle, u32 data, u32 count) {
    const auto file = h->files.at(handle);
    if (!count || file.music) return 0;
    return static_cast<u32>(SDL_WriteIO(file.stream, h->at(data, count), count));
}
u32 w2c_env_SDL_CloseIO(w2c_env* h, u32 handle) {
    const auto entry = h->files.extract(handle);
    if (entry.empty()) return false;
    if (!entry.mapped().music) return SDL_CloseIO(entry.mapped().stream);
    w2c_th20_th20_music_close(&h->game, entry.mapped().music);
    return true;
}
void w2c_env::closeFiles() {
    // Destroy decoders first: a decoder may own a second SDL file handle.
    while (!files.empty()) {
        const auto music = std::find_if(files.begin(), files.end(), [](const auto& item) {
            return item.second.music != 0;
        });
        w2c_env_SDL_CloseIO(this, (music == files.end() ? files.begin() : music)->first);
    }
}
u32 w2c_env_SDL_LoadFile(w2c_env* h, u32 path, u32 length) {
    const auto file = h->path(h->text(path));
    if (file.empty()) return 0;
    size_t size = 0;
    std::unique_ptr<void, decltype(&SDL_free)> buffer(SDL_LoadFile(file.c_str(), &size), SDL_free);
    if (!buffer || size >= UINT32_MAX) return 0;
    const auto offset = h->allocate(static_cast<u32>(size + 1));
    std::memcpy(h->at(offset, size + 1), buffer.get(), size + 1);
    if (length) *h->at<u32>(length) = static_cast<u32>(size);
    return offset;
}
void w2c_env_SDL_free(w2c_env* h, u32 offset) {
    if (offset) w2c_th20_free(&h->game, offset);
}

namespace fonts = th20::web::fonts;
u32 w2c_env_th20_font_initialize(w2c_env* h) {
    return fonts::initialize_native(h->launch.content.c_str());
}
void w2c_env_th20_font_measure(w2c_env* h, u32 text, u32 height, u32 family, u32 cx, u32 cy) {
    fonts::measure(text ? h->text(text) : nullptr, height, family, *h->at<int>(cx), *h->at<int>(cy));
}
void w2c_env_th20_font_draw(w2c_env* h, u32 data, u32 pitch, u32 rows, u32 x, u32 y, u32 text,
                            u32 height, u32 family, u32 color, u32 spacing) {
    fonts::draw(h->at(data, u64(pitch) * rows), pitch, rows, x, y,
                text ? h->text(text) : nullptr, height, family, color, spacing);
}
