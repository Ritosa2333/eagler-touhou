// SPDX-License-Identifier: CC0-1.0
// Adapted from saekaze/th12-switch, portable/sdl/Archive (see the TH12 port's
// source and license records). TH12 and TH128 use the same THA1 parameters.
#pragma once
#include <cstdint>
#include <utility>
#include <vector>
#include <cstdio>
#include <mutex>
#include <string>
#include <unordered_map>

namespace eagler::io::tha1 {
using u8 = std::uint8_t;
using u32 = std::uint32_t;

struct CryptParams {u8 key,step;u32 block,limit;};
// Source and destination must not overlap. Limits are in original whole blocks.
void resource_decrypt(const u8* source,u8* destination,u32 size,CryptParams params) noexcept;
void resource_encrypt(const u8* source,u8* destination,u32 size,CryptParams params) noexcept;
bool lzss_decode(const u8* input,u32 size,u8* output,u32 capacity,u32& written) noexcept;
std::vector<u8> lzss_literals(const std::vector<u8>& input);

// The host chooses native path encoding. Only hosts supporting loose files
// provide the three directory callbacks. The archive owns the opened FILE.
struct Files {
    std::FILE* (*open_file)(const std::string&, const char*);
    bool (*exists)(const std::string&) = nullptr;
    std::vector<std::string> (*list_files)(const std::string&) = nullptr;
    bool (*read_file)(const std::string&, std::vector<u8>&, std::uint64_t) = nullptr;
};

class Archive {
public:
    explicit Archive(Files files) : files_(files) {}
    struct Entry {std::string name;u32 offset=0,size=0,packed=0;};
    ~Archive();
    bool open(const std::string& path);
    void close();
    bool opened()const{return file!=nullptr||!directory.empty();}
    // Names are matched without case, like the original's lookup.
    const Entry* find(const std::string& name)const;
    // Safe to call from a loader thread while the game thread reads too.
    bool read(const std::string& name,std::vector<u8>& output);
    std::vector<Entry> entries;
    std::string error;
    // Builds a THA1 archive for the host tests (entries stored, or literal-only LZSS).
    static std::vector<u8> build_for_tests(const std::vector<std::pair<std::string,std::vector<u8>>>& files,bool compress=false);
private:
    const Files files_;
    std::string directory;
    std::FILE* file = nullptr;
    std::unordered_map<std::string, std::size_t> index;
    std::mutex mutex; // the file position and `error`
};
}
