#pragma once
#include "../web/cpp/platform/FileSystem.hpp"
#include <openssl/evp.h>
#include <algorithm>
#include <array>
#include <memory>
#include <optional>

namespace th10::desktop {
using ArchiveDigest=std::array<unsigned char,32>;

// Only the game thread owns the DATA stream. Check it between ticks, outside
// resource reads, and always restore its cursor before returning to the game.
inline std::optional<ArchiveDigest> room_archive_digest(browser::FileSystem& files){
    auto& io=files.archives;
    auto* stream=files.resources.stream;
    if(!stream||files.depth)return std::nullopt;
    const auto saved=io.position(stream);
    if(saved>INT32_MAX)return std::nullopt;
    std::unique_ptr<EVP_MD_CTX,decltype(&EVP_MD_CTX_free)> sha(EVP_MD_CTX_new(),EVP_MD_CTX_free);
    if(!sha||EVP_DigestInit_ex(sha.get(),EVP_sha256(),nullptr)!=1)return std::nullopt;
    const auto size=io.stream_length(stream);
    bool ok=size&&size<=INT32_MAX&&io.seek(stream,0);
    std::array<u8,64*1024> buffer;
    for(u32 left=size;ok&&left;){
        const auto count=std::min<u32>(left,buffer.size());
        ok=io.read(stream,buffer.data(),count)==count&&EVP_DigestUpdate(sha.get(),buffer.data(),count)==1;
        left-=count;
    }
    ok=ok&&io.stream_length(stream)==size;
    if(!io.seek(stream,saved)||io.position(stream)!=saved||!ok)return std::nullopt;
    ArchiveDigest digest;
    unsigned length=0;
    if(EVP_DigestFinal_ex(sha.get(),digest.data(),&length)!=1||length!=digest.size())return std::nullopt;
    return digest;
}
}
