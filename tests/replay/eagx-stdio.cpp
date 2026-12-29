// The core tests link against the ports' SDL3 headers without a platform runtime.
// A build linked with SDL3 instead omits this file and uses the same test.
#include <SDL3/SDL_iostream.h>
#include <cctype>
#include <cstdio>

struct SDL_IOStream
{
    std::FILE *file;
};

SDL_IOStream *SDLCALL SDL_IOFromFile(const char *path, const char *mode)
{
    auto *file = std::fopen(path, mode);
    return file ? new SDL_IOStream{file} : nullptr;
}

bool SDLCALL SDL_CloseIO(SDL_IOStream *stream)
{
    const bool closed = std::fclose(stream->file) == 0;
    delete stream;
    return closed;
}

Sint64 SDLCALL SDL_SeekIO(SDL_IOStream *stream, Sint64 offset, SDL_IOWhence whence)
{
    const int origin = whence == SDL_IO_SEEK_SET ? SEEK_SET : whence == SDL_IO_SEEK_CUR ? SEEK_CUR : SEEK_END;
    return std::fseek(stream->file, static_cast<long>(offset), origin) == 0 ? std::ftell(stream->file) : -1;
}

Sint64 SDLCALL SDL_GetIOSize(SDL_IOStream *stream)
{
    const long start = std::ftell(stream->file);
    const auto size = SDL_SeekIO(stream, 0, SDL_IO_SEEK_END);
    return SDL_SeekIO(stream, start, SDL_IO_SEEK_SET) < 0 ? -1 : size;
}

size_t SDLCALL SDL_ReadIO(SDL_IOStream *stream, void *out, size_t size)
{
    return std::fread(out, 1, size, stream->file);
}

size_t SDLCALL SDL_WriteIO(SDL_IOStream *stream, const void *in, size_t size)
{
    return std::fwrite(in, 1, size, stream->file);
}

#ifndef SDL_strcasecmp
int SDLCALL SDL_strcasecmp(const char *a, const char *b)
{
    while (*a && std::tolower(static_cast<unsigned char>(*a)) == std::tolower(static_cast<unsigned char>(*b)))
    {
        ++a;
        ++b;
    }
    return std::tolower(static_cast<unsigned char>(*a)) - std::tolower(static_cast<unsigned char>(*b));
}
#endif
